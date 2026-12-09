/*
 * Sticker send confirmation. A capture click on a sticker grid item is stopped
 * and a small modal asks for confirmation. Send re-dispatches the click with a
 * private flag so the second pass reaches WhatsApp.
 */
(function () {
  "use strict";

  const WAE = (globalThis.WAE = globalThis.WAE || {});
  const HOST_ID = "wae-sticker-host";
  const ITEM = '[data-testid="sticker-item"]';

  let settingsRef = null;
  let host = null;
  let shadow = null;
  let pending = null;
  let bypassUntil = 0;

  function enabled() {
    return !!(settingsRef && settingsRef.tools && settingsRef.tools.confirmSticker);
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
          width: min(320px, 100%); background: #111b21; color: #e9edef;
          border: 1px solid #2a3942; border-radius: 12px; padding: 18px;
          box-shadow: 0 18px 50px rgba(0,0,0,.6);
        }
        h1 { margin: 0 0 6px; font-size: 14px; font-weight: 650; }
        p { margin: 0 0 14px; font-size: 12px; color: #8696a0; }
        .buttons { display: flex; gap: 8px; justify-content: flex-end; }
        button {
          padding: 8px 12px; border-radius: 8px; border: 1px solid #2a3942;
          background: #0b141a; color: #d1d7db; font: 12px system-ui, sans-serif;
          cursor: pointer;
        }
        button.primary { background: #00a884; border-color: #00a884; color: #06110d; font-weight: 650; }
        button:hover { filter: brightness(1.08); }
      </style>
      <div class="overlay" id="overlay">
        <div class="card">
          <h1>Send this sticker?</h1>
          <p>WaEnhancer asks before sending a sticker.</p>
          <div class="buttons">
            <button id="cancel">Cancel</button>
            <button class="primary" id="send">Send</button>
          </div>
        </div>
      </div>
    `;

    (document.body || document.documentElement).appendChild(host);
    const overlay = shadow.getElementById("overlay");
    overlay.addEventListener("click", (event) => {
      if (event.target === overlay) close();
    });
    shadow.getElementById("cancel").addEventListener("click", close);
    shadow.getElementById("send").addEventListener("click", confirmSend);
    document.addEventListener(
      "keydown",
      (event) => {
        if (event.key === "Escape" && host.style.display === "block") {
          event.preventDefault();
          close();
        }
      },
      true
    );
  }

  function close() {
    pending = null;
    if (host) host.style.display = "none";
  }

  function confirmSend() {
    const item = pending;
    close();
    if (!item || !item.isConnected) return;
    bypassUntil = Date.now() + 1500;
    const event = new MouseEvent("click", {
      bubbles: true,
      cancelable: true,
      view: window
    });
    item.dispatchEvent(event);
    bypassUntil = 0;
  }

  function onClick(event) {
    if (!enabled()) return;
    if (Date.now() < bypassUntil) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    const item = target.closest(ITEM);
    if (!item) return;

    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();

    build();
    pending = item;
    host.style.display = "block";
  }

  WAE.registerFeature({
    name: "StickerConfirm",
    init(settings) {
      settingsRef = settings;
      document.addEventListener("click", onClick, true);
    },
    update(settings) {
      settingsRef = settings;
      if (!settings.tools || !settings.tools.confirmSticker) close();
    },
    tick() {}
  });
})();
