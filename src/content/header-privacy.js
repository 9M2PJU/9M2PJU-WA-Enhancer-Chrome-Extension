/*
 * Per-contact privacy from the conversation header menu.
 */
(function () {
  "use strict";

  const WAE = (globalThis.WAE = globalThis.WAE || {});
  const HOST_ID = "wae-contact-privacy";
  const FLAGS = [
    ["hideSeen", "Hide blue ticks"],
    ["hideTyping", "Hide typing"],
    ["hideRecording", "Hide recording"],
    ["hideStatusView", "Hide status view"]
  ];

  let host = null;
  let shadow = null;
  let refs = {};
  let current = null;

  function build() {
    if (host && host.isConnected) return;
    host = document.createElement("div");
    host.id = HOST_ID;
    host.style.cssText =
      "position:fixed;inset:0;z-index:2147483647;display:none;font-family:system-ui,sans-serif;";
    shadow = host.attachShadow({ mode: "open" });
    shadow.innerHTML = `
      <style>
        * { box-sizing: border-box; }
        .overlay {
          position: absolute; inset: 0; background: rgba(0,0,0,.45);
          display: flex; align-items: center; justify-content: center; padding: 20px;
        }
        .card {
          width: min(360px, 100%); background: #111b21; color: #e9edef;
          border: 1px solid #2a3942; border-radius: 12px; padding: 16px;
          box-shadow: 0 18px 50px rgba(0,0,0,.6);
        }
        h1 { margin: 0 0 4px; font-size: 14px; font-weight: 650; }
        p { margin: 0 0 12px; font-size: 11.5px; color: #8696a0; }
        label {
          display: flex; align-items: center; justify-content: space-between;
          gap: 8px; padding: 7px 0; font-size: 12.5px; color: #d1d7db;
        }
        .buttons { display: flex; gap: 8px; margin-top: 12px; }
        button {
          flex: 1; padding: 9px 10px; border-radius: 8px; border: 1px solid #2a3942;
          background: #0b141a; color: #d1d7db; font: 12px system-ui, sans-serif; cursor: pointer;
        }
        button.primary { background: #00a884; border-color: #00a884; color: #06110d; font-weight: 650; }
        button.danger { color: #f15c6d; border-color: rgba(241,92,109,.4); }
      </style>
      <div class="overlay" id="overlay">
        <div class="card">
          <h1>Per-contact privacy</h1>
          <p id="who"></p>
          <div id="flags"></div>
          <div class="buttons">
            <button class="danger" id="remove">Remove</button>
            <button id="cancel">Cancel</button>
            <button class="primary" id="save">Save</button>
          </div>
        </div>
      </div>
    `;
    (document.body || document.documentElement).appendChild(host);
    refs = {
      overlay: shadow.getElementById("overlay"),
      who: shadow.getElementById("who"),
      flags: shadow.getElementById("flags"),
      remove: shadow.getElementById("remove"),
      cancel: shadow.getElementById("cancel"),
      save: shadow.getElementById("save")
    };
    refs.cancel.addEventListener("click", close);
    refs.overlay.addEventListener("click", (event) => {
      if (event.target === refs.overlay) close();
    });
    refs.remove.addEventListener("click", async () => {
      if (!current) return;
      const data = await chrome.storage.local.get(WAE.CONTACT_PRIVACY_KEY);
      const map = data[WAE.CONTACT_PRIVACY_KEY] || {};
      delete map[current.id];
      await chrome.storage.local.set({ [WAE.CONTACT_PRIVACY_KEY]: map });
      close();
      WAE.toast("Per-contact privacy removed");
    });
    refs.save.addEventListener("click", async () => {
      if (!current) return;
      const data = await chrome.storage.local.get(WAE.CONTACT_PRIVACY_KEY);
      const map = data[WAE.CONTACT_PRIVACY_KEY] || {};
      const entry = {};
      for (const input of refs.flags.querySelectorAll("input")) {
        if (input.checked) entry[input.dataset.flag] = true;
      }
      if (Object.keys(entry).length) map[current.id] = entry;
      else delete map[current.id];
      await chrome.storage.local.set({ [WAE.CONTACT_PRIVACY_KEY]: map });
      close();
      WAE.toast("Per-contact privacy saved");
    });
  }

  function close() {
    if (host) host.style.display = "none";
    current = null;
  }

  async function open() {
    const active = await WAE.askPage("deep-active-chat", null, 3000);
    if (!active || !active.ok || !active.id) {
      WAE.toast("Open a chat first");
      return;
    }
    build();
    current = { id: active.id, name: active.name || active.id };
    refs.who.textContent = current.name;
    refs.flags.textContent = "";
    const data = await chrome.storage.local.get(WAE.CONTACT_PRIVACY_KEY);
    const map = data[WAE.CONTACT_PRIVACY_KEY] || {};
    const entry = map[current.id] || {};
    for (const [flag, label] of FLAGS) {
      const row = document.createElement("label");
      const text = document.createElement("span");
      text.textContent = label;
      const input = document.createElement("input");
      input.type = "checkbox";
      input.dataset.flag = flag;
      input.checked = !!entry[flag];
      row.appendChild(text);
      row.appendChild(input);
      refs.flags.appendChild(row);
    }
    host.style.display = "block";
  }

  function isHeaderMenu(menu) {
    const list = Array.from(menu.querySelectorAll('[role="menuitem"]')).map((el) =>
      (el.getAttribute("aria-label") || el.textContent || "").trim()
    );
    return list.includes("Contact info") && list.includes("Mute notifications");
  }

  function closeNativeMenu() {
    for (const target of [document, document.body]) {
      target.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true })
      );
    }
  }

  function inject(menu) {
    if (menu.getAttribute("data-wae-header-menu") === "1") return;
    const contact = Array.from(menu.querySelectorAll('[role="menuitem"]')).find(
      (el) => (el.getAttribute("aria-label") || el.textContent || "").trim() === "Contact info"
    );
    if (!contact) return;
    menu.setAttribute("data-wae-header-menu", "1");
    const item = contact.cloneNode(true);
    item.setAttribute("aria-label", "WaEnhancer privacy");
    item.querySelectorAll("svg").forEach((svg) => svg.remove());
    const walker = document.createTreeWalker(item, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const node of nodes) {
      if ((node.textContent || "").trim()) node.textContent = "WaEnhancer privacy";
    }
    const mark = document.createElement("span");
    mark.textContent = "W";
    mark.style.cssText =
      "display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;border-radius:50%;background:#00a884;color:#06110d;font:700 11px system-ui;margin-right:8px;";
    const iconHost = item.querySelector("span") || item;
    iconHost.insertBefore(mark, iconHost.firstChild);
    item.addEventListener(
      "click",
      (event) => {
        event.preventDefault();
        event.stopPropagation();
        closeNativeMenu();
        open();
      },
      true
    );
    contact.parentElement.insertBefore(item, contact);
  }

  function scan() {
    for (const menu of document.querySelectorAll('[role="menu"]')) {
      if (isHeaderMenu(menu)) inject(menu);
    }
  }

  WAE.registerFeature({
    name: "HeaderPrivacy",
    init() {
      scan();
      const observer = new MutationObserver(() => scan());
      observer.observe(document.body, { childList: true, subtree: true });
    },
    update() {},
    tick() {
      scan();
    }
  });
})();
