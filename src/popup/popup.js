/*
 * Popup controller. Auto-saves each toggle so the WhatsApp Web tab updates live.
 */
(function () {
  "use strict";

  const WAE = globalThis.WAE;
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => Array.from(document.querySelectorAll(selector));

  let settings = null;

  function getPath(object, path) {
    return path.split(".").reduce((value, key) => (value ? value[key] : undefined), object);
  }

  function setPath(object, path, value) {
    const keys = path.split(".");
    let node = object;
    for (let i = 0; i < keys.length - 1; i += 1) {
      if (!node[keys[i]] || typeof node[keys[i]] !== "object") node[keys[i]] = {};
      node = node[keys[i]];
    }
    node[keys[keys.length - 1]] = value;
  }

  function populate() {
    for (const input of $$("[data-path]")) {
      input.checked = !!getPath(settings, input.dataset.path);
    }
  }

  async function saveField(input) {
    settings = WAE.clone(settings);
    setPath(settings, input.dataset.path, input.checked);
    await WAE.storage.setSettings(settings);
  }

  async function activeTab() {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    return tabs && tabs[0];
  }

  async function refreshStatus() {
    const el = $("#status");
    const tab = await activeTab();
    if (!tab || !tab.id) {
      el.textContent = "No active tab";
      return;
    }
    try {
      const status = await chrome.tabs.sendMessage(tab.id, { type: "wae:status" });
      if (status && status.bridge && status.bridge.ready) {
        el.textContent = "Bridge ready, " + (status.bridge.modules || 0) + " modules";
        el.classList.add("ready");
      } else if (status && status.ok) {
        el.textContent = "Connected, bridge loading";
      } else {
        el.textContent = "Open WhatsApp Web to activate";
      }
    } catch (_) {
      el.textContent = "Open WhatsApp Web to activate";
    }
  }

  async function boot() {
    const build = $("#build");
    if (build) build.textContent = "v" + WAE.VERSION;
    settings = await WAE.storage.getSettings();
    populate();

    for (const input of $$("[data-path]")) {
      input.addEventListener("change", () => saveField(input));
    }

    $("#lock").addEventListener("click", async () => {
      const tab = await activeTab();
      if (!tab || !tab.id) return;
      try {
        await chrome.tabs.sendMessage(tab.id, { type: "wae:toggle-lock" });
        window.close();
      } catch (_) {
        // The tab is not WhatsApp Web.
      }
    });

    $("#recovered").addEventListener("click", async () => {
      const tab = await activeTab();
      if (!tab || !tab.id) return;
      try {
        await chrome.tabs.sendMessage(tab.id, { type: "wae:open-recovered" });
      } catch (_) {
        // The tab is not WhatsApp Web.
      }
      window.close();
    });

    $("#open-wa").addEventListener("click", () => {
      chrome.tabs.create({ url: "https://web.whatsapp.com/" });
      window.close();
    });

    $("#settings").addEventListener("click", () => {
      chrome.runtime.openOptionsPage();
      window.close();
    });

    refreshStatus();
  }

  boot();
})();
