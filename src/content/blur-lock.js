/*
 * Blur and lock overlay. Both are local privacy features, no data leaves the
 * browser. The PIN is stored as a salted SHA-256 hash, never in clear text.
 */
(function () {
  "use strict";

  const WAE = (globalThis.WAE = globalThis.WAE || {});
  const HOST_ID = "wae-lock-host";
  const LOCKED_CLASS = "wae-locked";

  let locked = false;
  let autoLockApplied = false;
  let host = null;
  let shadow = null;
  let settingsRef = null;

  function ensureCss() {
    WAE.injectStyle(
      "wae-privacy-style",
      `
body.${LOCKED_CLASS} #app {
  filter: blur(40px) !important;
  pointer-events: none !important;
  user-select: none !important;
}
`
    );
  }

  function buildOverlay() {
    if (host && host.isConnected) return;
    host = document.createElement("div");
    host.id = HOST_ID;
    host.style.cssText =
      "position:fixed;inset:0;z-index:2147483646;display:none;background:rgba(11,20,26,.72);" +
      "backdrop-filter:blur(6px);font-family:system-ui,-apple-system,Segoe UI,sans-serif;";
    shadow = host.attachShadow({ mode: "open" });
    shadow.innerHTML = `
      <style>
        * { box-sizing: border-box; }
        .wrap {
          position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
          padding: 24px;
        }
        .card {
          width: min(360px, 100%); background: #111b21; color: #e9edef;
          border: 1px solid #2a3942; border-radius: 14px; padding: 24px;
          box-shadow: 0 20px 60px rgba(0,0,0,.55); text-align: center;
        }
        .mark {
          width: 52px; height: 52px; margin: 0 auto 14px; border-radius: 50%;
          display: flex; align-items: center; justify-content: center;
          background: #00a884; color: #06110d; font-weight: 800; font-size: 22px;
        }
        h1 { font-size: 18px; margin: 0 0 6px; font-weight: 650; }
        p { font-size: 13px; line-height: 1.5; color: #8696a0; margin: 0 0 16px; }
        input {
          width: 100%; padding: 11px 12px; border-radius: 9px; border: 1px solid #2a3942;
          background: #0b141a; color: #e9edef; font-size: 15px; outline: none;
          letter-spacing: .18em; text-align: center;
        }
        input:focus { border-color: #00a884; }
        button {
          width: 100%; margin-top: 10px; padding: 11px 12px; border-radius: 9px;
          border: 0; background: #00a884; color: #06110d; font-weight: 650;
          font-size: 14px; cursor: pointer;
        }
        button.secondary {
          background: transparent; color: #8696a0; border: 1px solid #2a3942;
          font-weight: 500;
        }
        .error { min-height: 18px; font-size: 12px; color: #f15c6d; margin-top: 8px; }
        .brand { margin-top: 14px; font-size: 11px; color: #5c6c76; }
      </style>
      <div class="wrap">
        <div class="card">
          <div class="mark">W</div>
          <h1>WhatsApp Web is locked</h1>
          <p>Enter your PIN to unlock. The blur stays until you do.</p>
          <input id="pin" type="password" inputmode="numeric" autocomplete="off" placeholder="PIN" />
          <button id="unlock">Unlock</button>
          <button id="settings" class="secondary">Set or reset PIN</button>
          <div class="error" id="error"></div>
          <div class="brand">WaEnhancer Web</div>
        </div>
      </div>
    `;

    (document.body || document.documentElement).appendChild(host);

    const pin = shadow.getElementById("pin");
    const error = shadow.getElementById("error");
    const unlock = shadow.getElementById("unlock");
    const openSettings = shadow.getElementById("settings");

    const submit = async () => {
      const value = pin.value.trim();
      if (!value) {
        error.textContent = "Enter your PIN.";
        return;
      }
      const record = await WAE.storage.getLock();
      if (!record || !record.hash) {
        error.textContent = "No PIN is set. Open settings to create one.";
        return;
      }
      const hash = await WAE.sha256Hex(record.salt + ":" + value);
      if (hash === record.hash) {
        pin.value = "";
        error.textContent = "";
        setLocked(false);
      } else {
        error.textContent = "Wrong PIN.";
        pin.select();
      }
    };

    unlock.addEventListener("click", submit);
    pin.addEventListener("keydown", (event) => {
      if (event.key === "Enter") submit();
    });
    openSettings.addEventListener("click", () => {
      chrome.runtime.sendMessage({ type: "wae:open-options" });
    });
  }

  function showOverlay() {
    buildOverlay();
    host.style.display = "block";
    const pin = shadow && shadow.getElementById("pin");
    if (pin) setTimeout(() => pin.focus(), 30);
  }

  function hideOverlay() {
    if (host) host.style.display = "none";
  }

  function applySettings(settings) {
    settingsRef = settings;
    ensureCss();
    const wantBlur = !!(settings.privacy && settings.privacy.blur) && !locked;
    document.body.classList.toggle("wae-blur", wantBlur);
    // Auto lock once per page load. Unlocking must survive later setting changes.
    if (settings.privacy && settings.privacy.lock && !autoLockApplied) {
      autoLockApplied = true;
      setLocked(true);
    }
  }

  function setLocked(value) {
    locked = !!value;
    if (!document.body) return;
    document.body.classList.toggle(LOCKED_CLASS, locked);
    if (locked) {
      document.body.classList.add("wae-blur");
      showOverlay();
    } else {
      hideOverlay();
      const wantBlur = !!(settingsRef && settingsRef.privacy && settingsRef.privacy.blur);
      document.body.classList.toggle("wae-blur", wantBlur);
    }
  }

  async function toggleBlur() {
    if (!settingsRef) return;
    const next = !document.body.classList.contains("wae-blur");
    document.body.classList.toggle("wae-blur", next);
    await WAE.storage.patchSettings({ privacy: { blur: next } });
  }

  function toggleLock() {
    setLocked(!locked);
  }

  WAE.privacy = {
    toggleBlur,
    toggleLock,
    setLocked,
    isLocked: () => locked
  };

  WAE.registerFeature({
    name: "Privacy",
    init(settings) {
      this.update(settings);
    },
    update(settings) {
      applySettings(settings);
    },
    tick() {
      // Nothing to observe, state is class driven.
    }
  });
})();
