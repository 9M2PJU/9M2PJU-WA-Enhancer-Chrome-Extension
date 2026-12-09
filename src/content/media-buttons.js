/*
 * Media row buttons. Scans visible message rows, asks the deep layer which ones
 * are view-once or video notes, and adds Save. When a view-once copy exists in
 * IndexedDB it also adds View again.
 */
(function () {
  "use strict";

  const WAE = (globalThis.WAE = globalThis.WAE || {});
  const PROBED = "data-wae-media-probed";
  const ACTIONS = "data-wae-media-actions";
  const KEY = "data-wae-media-key";

  let probing = false;
  let scheduled = false;
  let nextTry = 0;
  let wired = false;

  function enabled() {
    const s = WAE.state.settings;
    return !!(s && s.tools && s.tools.mediaDownload);
  }

  function ensureStyle() {
    WAE.injectStyle(
      "wae-media-buttons-style",
      `
[${ACTIONS}] {
  position: absolute;
  top: 6px;
  right: 6px;
  z-index: 9;
  display: flex;
  gap: 4px;
}
[${ACTIONS}] button {
  border: 0;
  border-radius: 6px;
  padding: 3px 8px;
  font: 600 11px/1.6 system-ui, sans-serif;
  cursor: pointer;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.4);
}
[${ACTIONS}] .wae-media-save {
  background: #00a884;
  color: #06110d;
}
[${ACTIONS}] button.wae-media-view {
  background: #1f2c34;
  color: #e9edef;
  border: 1px solid #2a3942;
}
[${ACTIONS}] button:hover { filter: brightness(1.08); }
`
    );
  }

  function makeButton(text, title, className) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    button.textContent = text;
    button.title = title;
    return button;
  }

  function addViewButton(row, key) {
    if (!row || !key || !WAE.mediaStore || !WAE.mediaStore.hasSync(key)) return;
    const host = row.querySelector("[" + ACTIONS + "]");
    if (!host || host.querySelector(".wae-media-view")) return;
    const button = makeButton("View again", "Open the stored copy", "wae-media-view");
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      WAE.viewOnceViewer.open(key);
    });
    host.appendChild(button);
  }

  function addActions(row, key, kind) {
    if (!row || !key) return;
    // Remove a standalone Save button from an older build.
    for (const old of row.querySelectorAll(".wae-media-save")) {
      if (!old.closest("[" + ACTIONS + "]")) old.remove();
    }
    if (window.getComputedStyle(row).position === "static") {
      row.style.position = "relative";
    }
    row.setAttribute(KEY, key);

    let host = row.querySelector("[" + ACTIONS + "]");
    if (!host) {
      host = document.createElement("div");
      host.setAttribute(ACTIONS, "1");
      host.className = "wae-media-actions";
      row.appendChild(host);
    }

    if (!host.querySelector(".wae-media-save")) {
      const save = makeButton("Save", "Download " + kind + " media", "wae-media-save");
      save.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        window.postMessage(
          { source: "wae-content", type: "deep-download", payload: { id: key } },
          "*"
        );
        WAE.toast("Downloading " + kind + " media...");
      });
      host.appendChild(save);
    }

    addViewButton(row, key);
  }

  function rowsForKey(key) {
    const needle = String(key);
    return WAE.qsa("[" + KEY + "]").filter(
      (row) => row.getAttribute(KEY) === needle
    );
  }

  function removeViewButton(key) {
    for (const row of rowsForKey(key)) {
      const button = row.querySelector(".wae-media-view");
      if (button) button.remove();
    }
  }

  function removeAllViewButtons() {
    for (const button of WAE.qsa(".wae-media-view")) button.remove();
  }

  function wireStore() {
    if (wired) return;
    wired = true;
    window.addEventListener("wae-media-changed", (event) => {
      const detail = event.detail || {};
      if (detail.type === "put") {
        for (const row of rowsForKey(detail.id)) {
          addViewButton(row, row.getAttribute(KEY));
        }
      } else if (detail.type === "delete") {
        removeViewButton(detail.id);
      } else if (detail.type === "clear") {
        removeAllViewButtons();
      }
    });
  }

  async function run() {
    if (probing || !enabled()) return;
    if (Date.now() < nextTry) return;

    if (WAE.mediaStore && typeof WAE.mediaStore.ready === "function") {
      await WAE.mediaStore.ready();
    }

    const rows = WAE.qsa("[data-id]").filter(
      (row) => !row.hasAttribute(PROBED) && !row.closest("#side")
    );
    if (!rows.length) return;

    probing = true;
    const batch = rows.slice(0, 30);
    const ids = batch
      .map((row) => row.getAttribute("data-id"))
      .filter(Boolean);

    let ok = false;
    try {
      if (ids.length) {
        const reply = await WAE.askPage("deep-probe", { ids }, 5000);
        ok = !!(reply && reply.ok);
        if (ok) {
          for (const result of reply.results || []) {
            if (!result || (!result.isViewOnce && !result.isVideoNote)) continue;
            const row = batch.find(
              (item) => item.getAttribute("data-id") === result.id
            );
            if (row) {
              addActions(
                row,
                result.key || result.id,
                result.isVideoNote ? "video note" : "view-once"
              );
            }
          }
        }
      }
    } catch (_) {
      ok = false;
    } finally {
      if (ok) {
        for (const row of batch) row.setAttribute(PROBED, "1");
      } else {
        // The deep layer may still be starting. Retry shortly without
        // hammering the page on every mutation.
        nextTry = Date.now() + 3000;
      }
      probing = false;
    }
  }

  WAE.registerFeature({
    name: "MediaButtons",
    init() {
      ensureStyle();
      wireStore();
      this.update();
      if (WAE.mediaStore && typeof WAE.mediaStore.ready === "function") {
        WAE.mediaStore.ready();
      }
      // Run once even if the page is otherwise static.
      setTimeout(run, 1200);
    },
    update(settings) {
      if (settings && settings.tools && settings.tools.mediaDownload === false) {
        for (const host of WAE.qsa("[" + ACTIONS + "]")) host.remove();
        for (const button of WAE.qsa(".wae-media-save")) button.remove();
        for (const row of WAE.qsa("[" + PROBED + "]")) row.removeAttribute(PROBED);
      }
    },
    tick() {
      if (scheduled) return;
      scheduled = true;
      setTimeout(() => {
        scheduled = false;
        run();
      }, 600);
    }
  });
})();
