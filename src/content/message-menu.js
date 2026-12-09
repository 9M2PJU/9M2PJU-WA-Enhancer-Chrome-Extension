/*
 * Native message action menu entry. A WaEnhancer item is inserted before Reply
 * and opens a small action sheet for copy, media save and react.
 */
(function () {
  "use strict";

  const WAE = (globalThis.WAE = globalThis.WAE || {});
  const HOST_ID = "wae-msg-actions";

  let lastRow = null;
  let host = null;
  let shadow = null;
  let refs = {};

  function track(event) {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const row = target.closest("#main [data-id]");
    if (row) lastRow = row;
  }

  function labels(menu) {
    return Array.from(menu.querySelectorAll('[role="menuitem"]')).map((el) =>
      (el.getAttribute("aria-label") || el.textContent || "").trim()
    );
  }

  function isMessageMenu(menu) {
    const list = labels(menu);
    return list.includes("Reply") && (list.includes("Copy") || list.includes("Forward"));
  }

  function closeNativeMenu() {
    for (const target of [document, document.body]) {
      target.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true })
      );
    }
  }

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
          width: min(340px, 100%); background: #111b21; color: #e9edef;
          border: 1px solid #2a3942; border-radius: 12px; padding: 16px;
          box-shadow: 0 18px 50px rgba(0,0,0,.6);
        }
        h1 { margin: 0 0 4px; font-size: 14px; font-weight: 650; }
        p { margin: 0 0 12px; font-size: 11.5px; color: #8696a0; word-break: break-word; }
        button {
          display: block; width: 100%; margin-top: 6px; padding: 9px 10px;
          border-radius: 8px; border: 1px solid #2a3942; background: #0b141a;
          color: #d1d7db; font: 12px system-ui, sans-serif; text-align: left; cursor: pointer;
        }
        button:hover { border-color: #00a884; color: #e9edef; }
        button.close { text-align: center; color: #8696a0; }
      </style>
      <div class="overlay" id="overlay">
        <div class="card">
          <h1>WaEnhancer</h1>
          <p id="meta"></p>
          <button id="copy">Copy text</button>
          <button id="save">Save media</button>
          <button id="react">React ❤️</button>
          <button class="close" id="close">Close</button>
        </div>
      </div>
    `;
    (document.body || document.documentElement).appendChild(host);
    refs = {
      overlay: shadow.getElementById("overlay"),
      meta: shadow.getElementById("meta"),
      copy: shadow.getElementById("copy"),
      save: shadow.getElementById("save"),
      react: shadow.getElementById("react"),
      close: shadow.getElementById("close")
    };
    refs.close.addEventListener("click", close);
    refs.overlay.addEventListener("click", (event) => {
      if (event.target === refs.overlay) close();
    });
    refs.copy.addEventListener("click", async () => {
      const body = refs.copy.dataset.body || "";
      const ok = await WAE.copy.copyText(body);
      WAE.toast(ok ? "Copied message text" : "Could not copy");
      close();
    });
    refs.save.addEventListener("click", () => {
      const id = refs.save.dataset.id;
      if (id) {
        window.postMessage(
          { source: "wae-content", type: "deep-download", payload: { id } },
          "*"
        );
        WAE.toast("Downloading media...");
      }
      close();
    });
    refs.react.addEventListener("click", async () => {
      const id = refs.react.dataset.id;
      if (id) {
        const result = await WAE.askPage("deep-react", { id, emoji: "❤️" }, 3000);
        WAE.toast(result && result.ok ? "Reacted ❤️" : "Could not react");
      }
      close();
    });
  }

  function close() {
    if (host) host.style.display = "none";
  }

  async function openActions() {
    if (!lastRow) return;
    const id = lastRow.getAttribute("data-id");
    if (!id) return;
    const info = await WAE.askPage("deep-message-info", { id }, 3000);
    if (!info || !info.ok) {
      WAE.toast("Could not read this message");
      return;
    }
    build();
    refs.meta.textContent =
      (info.type || "message") + (info.body ? ": " + info.body.slice(0, 140) : "");
    refs.copy.dataset.body = info.body || "";
    refs.copy.style.display = info.body ? "block" : "none";
    refs.save.dataset.id = info.id || "";
    refs.save.style.display = info.isViewOnce || info.isVideoNote ? "block" : "none";
    refs.react.dataset.id = info.id || "";
    host.style.display = "block";
  }

  function inject(menu) {
    if (menu.getAttribute("data-wae-msg-menu") === "1") return;
    const reply = Array.from(menu.querySelectorAll('[role="menuitem"]')).find(
      (el) => (el.getAttribute("aria-label") || el.textContent || "").trim() === "Reply"
    );
    if (!reply) return;
    menu.setAttribute("data-wae-msg-menu", "1");
    const item = reply.cloneNode(true);
    item.setAttribute("aria-label", "WaEnhancer");
    item.querySelectorAll("svg").forEach((svg) => svg.remove());
    const walker = document.createTreeWalker(item, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const node of nodes) {
      if ((node.textContent || "").trim()) node.textContent = "WaEnhancer";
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
        openActions();
      },
      true
    );
    reply.parentElement.insertBefore(item, reply);
  }

  function scan() {
    for (const menu of document.querySelectorAll('[role="menu"]')) {
      if (isMessageMenu(menu)) inject(menu);
    }
  }

  document.addEventListener("contextmenu", track, true);
  document.addEventListener("mousedown", track, true);
  WAE.registerFeature({
    name: "MessageMenu",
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
