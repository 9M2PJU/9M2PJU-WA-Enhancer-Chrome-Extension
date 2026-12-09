/*
 * In-page recovered message viewer. Reads the anti-revoke store and shows it in
 * a shadow DOM modal so WhatsApp styles cannot leak in or out.
 */
(function () {
  "use strict";

  const WAE = (globalThis.WAE = globalThis.WAE || {});

  let host = null;
  let shadow = null;
  let refs = {};
  let records = [];
  let isOpen = false;

  function build() {
    if (host && host.isConnected) return;
    host = document.createElement("div");
    host.id = "wae-recovered-host";
    host.style.cssText =
      "position:fixed;inset:0;z-index:2147483645;display:none;font-family:system-ui,-apple-system,Segoe UI,sans-serif;";
    shadow = host.attachShadow({ mode: "open" });
    shadow.innerHTML = `
      <style>
        * { box-sizing: border-box; }
        .overlay {
          position: absolute; inset: 0; background: rgba(0, 0, 0, 0.55);
          display: flex; align-items: center; justify-content: center; padding: 24px;
        }
        .card {
          width: min(700px, 100%); max-height: 82vh; display: flex;
          flex-direction: column; background: #111b21; color: #e9edef;
          border: 1px solid #2a3942; border-radius: 14px; overflow: hidden;
          box-shadow: 0 20px 60px rgba(0, 0, 0, 0.55); font-size: 13px;
        }
        .head {
          display: flex; justify-content: space-between; gap: 12px;
          padding: 16px 18px; border-bottom: 1px solid #1f2c34;
        }
        h1 { margin: 0; font-size: 16px; font-weight: 650; }
        .sub { margin: 2px 0 0; font-size: 11.5px; color: #8696a0; }
        #close {
          background: transparent; border: 0; color: #8696a0; font-size: 22px;
          line-height: 1; cursor: pointer; padding: 0 4px;
        }
        .bar {
          display: flex; align-items: center; gap: 10px;
          padding: 10px 18px; border-bottom: 1px solid #1f2c34;
        }
        input[type="search"] {
          flex: 1; padding: 8px 10px; border-radius: 8px; border: 1px solid #2a3942;
          background: #0b141a; color: #e9edef; font: inherit; outline: none;
        }
        input[type="search"]:focus { border-color: #00a884; }
        .count { font-size: 11px; color: #8696a0; white-space: nowrap; }
        .list { overflow: auto; padding: 4px 18px; flex: 1; }
        .item { padding: 10px 0; border-bottom: 1px solid #1f2c34; }
        .item:last-child { border-bottom: 0; }
        .meta {
          display: flex; justify-content: space-between; gap: 10px;
          font-size: 11px; color: #8696a0;
        }
        .body {
          margin-top: 4px; white-space: pre-wrap; word-break: break-word;
          font-size: 13px; color: #e9edef;
        }
        .empty { color: #8696a0; font-size: 12px; padding: 18px 0; }
        .mini {
          margin-top: 6px; padding: 3px 8px; border-radius: 6px;
          border: 1px solid #2a3942; background: transparent; color: #8696a0;
          font: 11px system-ui, sans-serif; cursor: pointer;
        }
        .mini:hover { border-color: #00a884; color: #e9edef; }
        .actions {
          display: flex; gap: 8px; justify-content: flex-end;
          padding: 12px 18px; border-top: 1px solid #1f2c34;
        }
        .actions button {
          padding: 8px 12px; border-radius: 8px; border: 1px solid #2a3942;
          background: #0b141a; color: #d1d7db; font: 12px system-ui, sans-serif;
          cursor: pointer;
        }
        .actions button:hover { border-color: #00a884; color: #e9edef; }
        .actions .danger { color: #f15c6d; border-color: rgba(241, 92, 109, 0.4); }
      </style>
      <div class="overlay" id="overlay">
        <div class="card">
          <div class="head">
            <div>
              <h1>Recovered messages</h1>
              <p class="sub">Deleted text stored locally by WaEnhancer.</p>
            </div>
            <button id="close" title="Close">×</button>
          </div>
          <div class="bar">
            <input id="search" type="search" placeholder="Search author, chat or text" />
            <span id="count" class="count"></span>
          </div>
          <div id="list" class="list"></div>
          <div class="actions">
            <button id="export">Export JSON</button>
            <button id="clear" class="danger">Clear all</button>
            <button id="close2">Close</button>
          </div>
        </div>
      </div>
    `;

    (document.body || document.documentElement).appendChild(host);

    refs = {
      overlay: shadow.getElementById("overlay"),
      close: shadow.getElementById("close"),
      close2: shadow.getElementById("close2"),
      search: shadow.getElementById("search"),
      count: shadow.getElementById("count"),
      list: shadow.getElementById("list"),
      clear: shadow.getElementById("clear"),
      export: shadow.getElementById("export")
    };

    refs.close.addEventListener("click", closeViewer);
    refs.close2.addEventListener("click", closeViewer);
    refs.overlay.addEventListener("click", (event) => {
      if (event.target === refs.overlay) closeViewer();
    });
    refs.search.addEventListener("input", render);
    refs.clear.addEventListener("click", async () => {
      if (!confirm("Clear all recovered messages?")) return;
      await chrome.storage.local.remove(WAE.REVOKED_KEY);
      await load();
    });
    refs.export.addEventListener("click", exportJson);

    document.addEventListener(
      "keydown",
      (event) => {
        if (event.key === "Escape" && isOpen) {
          event.preventDefault();
          closeViewer();
        }
      },
      true
    );

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && changes[WAE.REVOKED_KEY] && isOpen) load();
    });
  }

  async function load() {
    const data = await chrome.storage.local.get(WAE.REVOKED_KEY);
    records = Array.isArray(data[WAE.REVOKED_KEY]) ? data[WAE.REVOKED_KEY] : [];
    render();
  }

  function render() {
    if (!refs.list) return;
    const query = (refs.search.value || "").trim().toLowerCase();
    const filtered = records.filter((record) => {
      if (!query) return true;
      return [record.author, record.chat, record.body].some((value) =>
        String(value || "").toLowerCase().includes(query)
      );
    });

    refs.list.textContent = "";
    refs.count.textContent = filtered.length + " / " + records.length;

    if (!filtered.length) {
      const empty = document.createElement("div");
      empty.className = "empty";
      empty.textContent = records.length
        ? "No messages match the search."
        : "No recovered messages yet.";
      refs.list.appendChild(empty);
      return;
    }

    for (const record of filtered) {
      const item = document.createElement("div");
      item.className = "item";

      const meta = document.createElement("div");
      meta.className = "meta";
      const who = document.createElement("span");
      who.textContent =
        (record.author || record.chat || "unknown") +
        (record.author && record.chat && record.author !== record.chat
          ? " · " + record.chat
          : "");
      const when = document.createElement("span");
      when.textContent = new Date(record.at || Date.now()).toLocaleString();
      meta.appendChild(who);
      meta.appendChild(when);

      const body = document.createElement("div");
      body.className = "body";
      body.textContent = record.body || "(media or empty)";

      const copy = document.createElement("button");
      copy.className = "mini";
      copy.textContent = "Copy";
      copy.addEventListener("click", () => WAE.copy.copyText(record.body || ""));

      item.appendChild(meta);
      item.appendChild(body);
      item.appendChild(copy);
      refs.list.appendChild(item);
    }
  }

  function exportJson() {
    const blob = new Blob([JSON.stringify(records, null, 2)], {
      type: "application/json"
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "waenhancer-recovered.json";
    anchor.style.display = "none";
    (document.body || document.documentElement).appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    WAE.toast("Exported " + records.length + " recovered message(s).");
  }

  function openViewer() {
    build();
    document.documentElement.appendChild(host);
    host.style.display = "block";
    isOpen = true;
    load();
    setTimeout(() => refs.search && refs.search.focus(), 60);
  }

  function closeViewer() {
    if (host) host.style.display = "none";
    isOpen = false;
  }

  WAE.recoveredViewer = {
    open: openViewer,
    close: closeViewer,
    toggle: () => (isOpen ? closeViewer() : openViewer())
  };

  WAE.registerFeature({
    name: "RecoveredViewer",
    init() {
      build();
    },
    update() {},
    tick() {}
  });
})();
