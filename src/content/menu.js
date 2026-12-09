/*
 * Floating control panel, rendered in a shadow root so WhatsApp's styles never
 * leak in and ours never leak out. It is the quick access surface for the
 * features that also live on the options page.
 */
(function () {
  "use strict";

  const WAE = (globalThis.WAE = globalThis.WAE || {});
  const HOST_ID = "wae-fab-host";

  let host = null;
  let shadow = null;
  let refs = {};

  const ROWS = [
    { key: "blur", label: "Blur screen", action: "blur" },
    { key: "lock", label: "Lock now", action: "lock" },
    { key: "ghost", label: "Ghost mode", path: ["privacy", "ghostMode"] },
    { key: "readReceiptOnReply", label: "Receipt after reply", path: ["privacy", "readReceiptOnReply"] },
    { key: "antiRevoke", label: "Anti-revoke", path: ["tools", "antiRevoke"] },
    { key: "antiDisappearing", label: "Anti-disappearing", path: ["privacy", "antiDisappearing"] },
    { key: "hideChannels", label: "Hide Channels", path: ["appearance", "hideChannels"] },
    { key: "hideStatus", label: "Hide Status tab", path: ["appearance", "hideStatus"] },
    { key: "hideArchived", label: "Hide Archived", path: ["appearance", "hideArchived"] },
    { key: "timestamps", label: "Reformat timestamps", path: ["timestamps", "enabled"] }
  ];

  function getPath(object, path) {
    return path.reduce((value, key) => (value ? value[key] : undefined), object);
  }

  function build() {
    if (host && host.isConnected) return;
    host = document.createElement("div");
    host.id = HOST_ID;
    host.style.cssText =
      "position:fixed;right:20px;bottom:88px;z-index:2147483645;font-family:system-ui,sans-serif;";
    shadow = host.attachShadow({ mode: "open" });
    shadow.innerHTML = `
      <style>
        * { box-sizing: border-box; }
        .fab {
          width: 46px; height: 46px; border-radius: 50%; border: 0; cursor: pointer;
          background: #00a884; color: #06110d; font-weight: 800; font-size: 18px;
          box-shadow: 0 8px 24px rgba(0,0,0,.45); display: flex; align-items: center;
          justify-content: center; transition: transform .12s ease;
        }
        .fab:hover { transform: scale(1.05); }
        .panel {
          position: absolute; right: 0; bottom: 58px; width: 250px;
          background: #111b21; color: #e9edef; border: 1px solid #2a3942;
          border-radius: 12px; padding: 10px; box-shadow: 0 16px 48px rgba(0,0,0,.55);
          display: none;
        }
        .panel.open { display: block; }
        .head {
          display: flex; align-items: center; justify-content: space-between;
          padding: 2px 4px 8px; border-bottom: 1px solid #1f2c34; margin-bottom: 6px;
        }
        .title { font-size: 12px; font-weight: 700; letter-spacing: .04em; color: #e9edef; }
        .ver { font-size: 10px; color: #5c6c76; }
        .row {
          display: flex; align-items: center; justify-content: space-between;
          gap: 8px; padding: 7px 6px; border-radius: 7px; cursor: pointer;
          font-size: 12.5px; color: #d1d7db;
        }
        .row:hover { background: #1f2c34; }
        .row .state { font-size: 10px; color: #8696a0; }
        .row.checked .state { color: #00a884; }
        .sep { height: 1px; background: #1f2c34; margin: 6px 0; }
        .actions { display: flex; flex-wrap: wrap; gap: 6px; }
        .actions button, .foot button {
          flex: 1; border: 1px solid #2a3942; background: #0b141a; color: #d1d7db;
          border-radius: 7px; padding: 7px 6px; font-size: 11.5px; cursor: pointer;
        }
        .actions button:hover, .foot button:hover { border-color: #00a884; color: #e9edef; }
        .foot { margin-top: 8px; display: flex; flex-direction: column; gap: 6px; }
        .bridge {
          font-size: 10px; color: #5c6c76; padding: 2px 4px;
          white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
        }
        .bridge.ready { color: #00a884; }
      </style>
      <div class="panel" id="panel">
        <div class="head">
          <span class="title">WaEnhancer</span>
          <span class="ver">v${WAE.VERSION}</span>
        </div>
        <div id="rows"></div>
        <div class="sep"></div>
        <div class="actions">
          <button id="copy">Copy sel.</button>
          <button id="translate">Translate</button>
          <button id="markread">Mark read</button>
        </div>
        <div class="foot">
          <button id="recovered">Recovered messages</button>
          <button id="settings">Settings</button>
          <button id="reload">Reload WhatsApp</button>
          <div class="bridge" id="bridge">Bridge: loading</div>
        </div>
      </div>
      <button class="fab" id="fab" title="WaEnhancer">W</button>
    `;

    (document.body || document.documentElement).appendChild(host);

    const panel = shadow.getElementById("panel");
    const rows = shadow.getElementById("rows");

    for (const item of ROWS) {
      const row = document.createElement("div");
      row.className = "row";
      row.dataset.key = item.key;
      row.innerHTML = `<span>${item.label}</span><span class="state">off</span>`;
      row.addEventListener("click", () => onRow(item));
      rows.appendChild(row);
    }
    refs = {
      panel,
      rows,
      bridge: shadow.getElementById("bridge"),
      copy: shadow.getElementById("copy"),
      translate: shadow.getElementById("translate"),
      markread: shadow.getElementById("markread"),
      recovered: shadow.getElementById("recovered"),
      settings: shadow.getElementById("settings"),
      reload: shadow.getElementById("reload"),
      fab: shadow.getElementById("fab")
    };

    refs.fab.addEventListener("click", () => panel.classList.toggle("open"));
    refs.copy.addEventListener("click", () => WAE.copy.copySelection());
    refs.translate.addEventListener("click", () => WAE.translate.translateSelection());
    refs.markread.addEventListener("click", async () => {
      const result = await WAE.askPage("deep-mark-read", null, 3000);
      WAE.toast(result && result.ok ? "Chat marked read" : "Open a chat first");
    });
    refs.recovered.addEventListener("click", () => {
      refs.panel.classList.remove("open");
      WAE.recoveredViewer.open();
    });
    refs.settings.addEventListener("click", () => {
      chrome.runtime.sendMessage({ type: "wae:open-options" });
    });
    refs.reload.addEventListener("click", () => {
      location.reload();
    });

    document.addEventListener("click", (event) => {
      if (event.target !== host) panel.classList.remove("open");
    });
  }

  async function onRow(item) {
    if (item.action === "blur") {
      await WAE.privacy.toggleBlur();
      return;
    }
    if (item.action === "lock") {
      WAE.privacy.toggleLock();
      refresh(WAE.state.settings);
      return;
    }
    const current = getPath(WAE.state.settings, item.path);
    const patch = {};
    let node = patch;
    item.path.forEach((key, index) => {
      if (index === item.path.length - 1) node[key] = !current;
      else node = node[key] = {};
    });
    const next = await WAE.storage.patchSettings(patch);
    WAE.state.settings = next;
  }

  function refresh(settings) {
    if (!settings || !refs.rows) return;
    for (const item of ROWS) {
      const row = refs.rows.querySelector(`[data-key="${item.key}"]`);
      if (!row) continue;
      let on = false;
      if (item.action === "blur") {
        on = !!(settings.privacy && settings.privacy.blur);
      } else if (item.action === "lock") {
        on = WAE.privacy.isLocked();
      } else {
        on = !!getPath(settings, item.path);
      }
      row.classList.toggle("checked", on);
      const state = row.querySelector(".state");
      if (state) state.textContent = on ? "on" : "off";
    }
    const bridge = WAE.state.bridge || {};
    const deep = bridge.deep;
    if (deep && deep.complete) {
      refs.bridge.textContent = "Deep ready" + (deep.waVersion ? " " + deep.waVersion : "");
    } else if (bridge.ready) {
      refs.bridge.textContent = "Bridge ready, " + (bridge.modules || 0) + " modules";
    } else {
      refs.bridge.textContent = "Bridge: " + (bridge.error ? "error" : "loading");
    }
    refs.bridge.classList.toggle("ready", !!bridge.ready || !!(deep && deep.complete));
  }

  WAE.registerFeature({
    name: "Menu",
    init(settings) {
      build();
      this.update(settings);
    },
    update(settings) {
      if (!host) build();
      const show = !!(settings.appearance && settings.appearance.floatingButton);
      host.style.display = show ? "block" : "none";
      refresh(settings);
    },
    tick() {
      refresh(WAE.state.settings);
    }
  });
})();
