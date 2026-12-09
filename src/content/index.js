/*
 * Content script boot. Loads settings, initialises every feature, wires the
 * storage observer, the keyboard shortcuts, the runtime message bus and the
 * bridge diagnostics probe.
 */
(function () {
  "use strict";

  const WAE = (globalThis.WAE = globalThis.WAE || {});
  if (location.hostname !== WAE.HOST) return;

  let started = false;

  const saveDiagnostics = WAE.debounce(async () => {
    try {
      await WAE.storage.setDiagnostics({
        url: location.href,
        at: Date.now(),
        bridge: WAE.state.bridge,
        features: WAE.state.diagnostics.slice(-60)
      });
    } catch (_) {
      // Diagnostics are best effort.
    }
  }, 2500);

  function pushDeepSettings() {
    if (!WAE.state.settings) return;
    window.postMessage(
      { source: "wae-content", type: "deep-settings", payload: WAE.state.settings },
      "*"
    );
  }

  async function pushContactPrivacy() {
    try {
      const data = await chrome.storage.local.get(WAE.CONTACT_PRIVACY_KEY);
      window.postMessage(
        {
          source: "wae-content",
          type: "deep-contact-privacy",
          payload: data[WAE.CONTACT_PRIVACY_KEY] || {}
        },
        "*"
      );
    } catch (_) {
      // Storage is best effort here, the deep layer defaults to no overrides.
    }
  }

  async function storeRevoked(record) {
    try {
      const data = await chrome.storage.local.get(WAE.REVOKED_KEY);
      const list = Array.isArray(data[WAE.REVOKED_KEY]) ? data[WAE.REVOKED_KEY] : [];
      list.unshift(record);
      if (list.length > WAE.REVOKED_LIMIT) list.length = WAE.REVOKED_LIMIT;
      await chrome.storage.local.set({ [WAE.REVOKED_KEY]: list });
    } catch (err) {
      WAE.warn("could not store revoked message", err);
    }
  }

  function handleDeepEvent(data) {
    if (data.event === "presence") {
      if (WAE.presence) WAE.presence.handle(data.payload);
      return;
    }
    if (data.event === "ack") {
      if (WAE.viewedToast) WAE.viewedToast.handle(data.payload);
      return;
    }
    if (data.event === "status-view") {
      if (WAE.statusViewToast) WAE.statusViewToast.handle(data.payload);
      return;
    }
    if (data.event === "status-revoke") {
      const record = data.payload || {};
      storeRevoked(record);
      const who = record.author || "a contact";
      WAE.toast(
        record.body
          ? "Status deleted by " + who + ": " + record.body.slice(0, 140)
          : "Status deleted by " + who
      );
      WAE.record(
        "anti-revoke-status",
        "ok",
        record.body ? record.body.slice(0, 80) : "media or empty"
      );
      return;
    }
    if (data.event !== "anti-revoke") return;
    const record = data.payload || {};
    storeRevoked(record);
    if (WAE.antiRevoke) WAE.antiRevoke.record(record);
    const who = record.author || record.chat || "a contact";
    WAE.toast(
      record.body
        ? "Deleted from " + who + ": " + record.body.slice(0, 140)
        : "Message deleted by " + who
    );
    WAE.record("anti-revoke", "ok", record.body ? record.body.slice(0, 80) : "media or empty");
  }

  function wireDeep() {
    window.addEventListener("message", (event) => {
      if (event.source !== window) return;
      const data = event.data;
      if (!data || data.source !== "wae-page") return;
      if (data.type === "deep-hello") {
        pushDeepSettings();
        pushContactPrivacy();
      } else if (data.type === "deep-event") handleDeepEvent(data);
    });

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && changes[WAE.CONTACT_PRIVACY_KEY]) {
        pushContactPrivacy();
      }
    });
  }

  /*
   * The chat list only exists once the account is linked. Use it as the login
   * signal and ask the service worker to inject the deep layer then, because
   * wa-js is expensive on the QR screen.
   */
  function appLinked() {
    return !!(
      document.getElementById("pane-side") ||
      document.querySelector('[data-testid="chat-list"]') ||
      document.querySelector('[data-testid="cell-frame-container"]')
    );
  }

  function requestDeep() {
    if (WAE.state.deepRequested || WAE.state.deepReady) return;
    WAE.state.deepRequested = true;
    chrome.runtime.sendMessage({ type: "wae:deep-inject" }, (reply) => {
      WAE.state.deepRequested = false;
      if (chrome.runtime.lastError) {
        WAE.warn("deep inject failed", chrome.runtime.lastError.message);
        return;
      }
      if (!reply || !reply.ok) {
        WAE.warn("deep inject failed", reply && reply.error);
        return;
      }
      WAE.state.deepReady = true;
      WAE.record("deep", reply.skipped ? "already injected" : "injected");
      setTimeout(() => probeBridge(0), 1200);
    });
  }

  function watchLogin() {
    if (appLinked()) {
      setTimeout(requestDeep, 3000);
      return;
    }
    const timer = setInterval(() => {
      if (WAE.state.deepReady) {
        clearInterval(timer);
        return;
      }
      if (appLinked() && document.readyState === "complete") {
        clearInterval(timer);
        // Let the app finish booting before wa-js walks the module registry.
        setTimeout(requestDeep, 3000);
      }
    }, 3000);
    setTimeout(() => clearInterval(timer), 30 * 60 * 1000);
  }

  async function probeBridge(attempt) {    const [diag, deep] = await Promise.all([
      WAE.askPage("diag", null, 1000),
      WAE.askPage("deep-status", null, 1000)
    ]);

    if (diag || deep) {
      WAE.state.bridge = diag || {
        ready: false,
        modules: 0,
        error: "bridge timeout"
      };
      if (deep) WAE.state.bridge.deep = deep;
      if ((diag && diag.ready) || (deep && deep.complete)) {
        WAE.log("bridge/deep ready", WAE.state.bridge);
        saveDiagnostics();
        return;
      }
    }

    if (attempt < 40) {
      setTimeout(() => probeBridge(attempt + 1), 500);
    } else {
      WAE.state.bridge = {
        ready: false,
        modules: 0,
        error: "timeout",
        deep: deep || null
      };
      saveDiagnostics();
    }
  }

  function wireKeyboard() {
    document.addEventListener(
      "keydown",
      (event) => {
        if (event.ctrlKey || event.metaKey) return;
        const editable = WAE.isEditable(event.target);
        const key = (event.key || "").toLowerCase();

        if (event.altKey && key === "x") {
          event.preventDefault();
          WAE.privacy.toggleBlur();
          return;
        }
        if (event.altKey && key === "l") {
          event.preventDefault();
          WAE.privacy.toggleLock();
          return;
        }
        if (event.altKey && key === "r") {
          event.preventDefault();
          WAE.recoveredViewer.toggle();
          return;
        }
        if (event.altKey && key === "c") {
          if (!WAE.copy.selectionText()) return;
          event.preventDefault();
          WAE.copy.copySelection();
          return;
        }
        if (event.altKey && key === "t") {
          if (editable || !WAE.copy.selectionText()) return;
          event.preventDefault();
          WAE.translate.translateSelection();
        }
      },
      true
    );
  }

  function wireMessages() {
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      if (!message || typeof message.type !== "string") return false;

      const run = async () => {
        switch (message.type) {
          case "wae:ping":
            return { ok: true, version: WAE.VERSION };
          case "wae:status":
            return {
              ok: true,
              url: location.href,
              bridge: WAE.state.bridge,
              features: WAE.state.features.map((feature) => feature.name),
              health: WAE.health ? WAE.health.snapshot() : null,
              diagnostics: WAE.state.diagnostics.slice(-40)
            };
          case "wae:copy-selection":
            return { ok: await WAE.copy.copySelection() };
          case "wae:translate":
            return {
              ok: WAE.translate.translateText(message.text || WAE.copy.selectionText())
            };
          case "wae:toggle-blur":
            await WAE.privacy.toggleBlur();
            return { ok: true };
          case "wae:toggle-lock":
            WAE.privacy.toggleLock();
            return { ok: true, locked: WAE.privacy.isLocked() };
          case "wae:open-recovered":
            WAE.recoveredViewer.open();
            return { ok: true };
          case "wae:media-list":
            return {
              ok: true,
              items: WAE.mediaStore ? await WAE.mediaStore.list() : []
            };
          case "wae:media-delete":
            return {
              ok: WAE.mediaStore
                ? await WAE.mediaStore.remove(message.id)
                : false
            };
          case "wae:media-clear":
            return {
              ok: WAE.mediaStore ? await WAE.mediaStore.clear() : false
            };
          case "wae:media-open":
            if (WAE.viewOnceViewer) WAE.viewOnceViewer.open(message.id);
            return { ok: true };
          default:
            return { ok: false, error: "unknown message" };
        }
      };

      (async () => {
        try {
          sendResponse(await run());
        } catch (err) {
          sendResponse({ ok: false, error: String(err) });
        }
      })();

      // Keep the message channel open for the async response.
      return true;
    });
  }

  async function start() {
    if (started) return;
    started = true;

    const settings = await WAE.storage.getSettings();
    WAE.state.settings = settings;

    wireDeep();
    pushDeepSettings();
    pushContactPrivacy();

    for (const feature of WAE.state.features) {
      try {
        if (feature.init) feature.init(settings);
        WAE.record(feature.name, "initialised");
      } catch (err) {
        WAE.warn("feature failed", feature.name, err);
        WAE.record(feature.name, "error", String(err && err.message ? err.message : err));
      }
    }

    const tick = WAE.debounce(() => {
      setTimeout(async () => {
        for (const feature of WAE.state.features) {
          try {
            if (feature.tick) feature.tick();
          } catch (err) {
            WAE.warn("tick failed", feature.name, err);
          }
          if (globalThis.scheduler && typeof globalThis.scheduler.yield === "function") {
            await globalThis.scheduler.yield();
          }
        }
      }, 0);
    }, 300);

    WAE.observe(document.body || document.documentElement, (mutations) => {
      for (const mutation of mutations) {
        if (mutation.addedNodes && mutation.addedNodes.length) {
          tick();
          return;
        }
      }
    });

    // One scheduler for every feature. The mutation observer gives fast updates;
    // this interval guarantees ticks on pages that only change attributes.
    setInterval(() => {
      tick();
    }, 1000);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) tick();
    });

    WAE.storage.watchSettings((next) => {
      WAE.state.settings = next;
      pushDeepSettings();
      for (const feature of WAE.state.features) {
        try {
          if (feature.update) feature.update(next);
        } catch (err) {
          WAE.warn("update failed", feature.name, err);
        }
      }
      tick();
    });

    wireKeyboard();
    wireMessages();
    watchLogin();
    probeBridge(0);

    if (settings.advanced.debug) {
      console.info("[WaEnhancer] content ready", WAE.VERSION, settings);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
})();
