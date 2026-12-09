/*
 * Options page controller. Plain DOM, no framework, no build step.
 */
(function () {
  "use strict";

  const WAE = globalThis.WAE;
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => Array.from(document.querySelectorAll(selector));

  let settings = null;
  const dirtyPaths = new Set();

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

  function fieldValue(input) {
    if (input.type === "checkbox") return input.checked;
    if (input.type === "range" || input.type === "number") return Number(input.value);
    return input.value;
  }

  function populate(next) {
    settings = next;
    dirtyPaths.clear();
    $("#version").textContent =
      "Version " + WAE.VERSION + " · " + WAE.BUILD + " - feature port for WhatsApp Web";
    for (const input of $$("[data-path]")) {
      const value = getPath(settings, input.dataset.path);
      if (input.type === "checkbox") input.checked = !!value;
      else input.value = value === undefined || value === null ? "" : value;
    }
    $("#dpi-out").textContent = getPath(settings, "appearance.dpi") + "%";
    $("#blur-out").textContent = getPath(settings, "privacy.blurAmount") + "px";
    setSaved(true);
    refreshPinState();
  }

  async function collect() {
    // Merge only the fields the user actually changed. This prevents a stale
    // options page from overwriting a toggle made from the popup or panel.
    const latest = await WAE.storage.getSettings();
    const next = WAE.clone(latest);
    for (const input of $$("[data-path]")) {
      if (!dirtyPaths.has(input.dataset.path)) continue;
      setPath(next, input.dataset.path, fieldValue(input));
    }
    return next;
  }

  function setSaved(saved) {
    const el = $("#save-state");
    el.textContent = saved ? "All changes saved" : "Unsaved changes";
    el.classList.toggle("dirty", !saved);
  }

  async function save() {
    settings = await collect();
    await WAE.storage.setSettings(settings);
    dirtyPaths.clear();
    setSaved(true);
    flash("Saved");
  }

  function flash(message) {
    const el = $("#save-state");
    el.textContent = message;
    el.classList.remove("dirty");
    setTimeout(() => setSaved(true), 1400);
  }

  function bindNav() {
    for (const button of $$(".nav")) {
      button.addEventListener("click", () => {
        for (const other of $$(".nav")) other.classList.toggle("active", other === button);
        const target = button.dataset.target;
        for (const panel of $$(".panel")) {
          panel.classList.toggle("active", panel.dataset.section === target);
        }
        if (target === "diagnostics") refreshDiagnostics();
        if (target === "tools") {
          loadRevoked();
          loadEdits();
          loadStoredMedia();
        }
        if (target === "privacy") loadContacts();
      });
    }
  }

  function bindFields() {
    for (const input of $$("[data-path]")) {
      const handler = () => {
        dirtyPaths.add(input.dataset.path);
        setSaved(false);
        if (input.dataset.path === "appearance.dpi") {
          $("#dpi-out").textContent = input.value + "%";
        }
        if (input.dataset.path === "privacy.blurAmount") {
          $("#blur-out").textContent = input.value + "px";
        }
      };
      input.addEventListener("input", handler);
      input.addEventListener("change", handler);
    }
  }

  function bindLanguages() {
    const select = $("#translate-target");
    for (const [code, label] of WAE.LANGUAGES) {
      const option = document.createElement("option");
      option.value = code;
      option.textContent = label;
      select.appendChild(option);
    }
  }

  async function refreshPinState() {
    const record = await WAE.storage.getLock();
    const el = $("#pin-state");
    if (record && record.hash) {
      const when = record.at ? new Date(record.at).toLocaleString() : "unknown time";
      el.textContent = "PIN is set (" + when + ").";
    } else {
      el.textContent = "No PIN set. The lock overlay cannot be unlocked until you set one.";
    }
  }

  function bindPin() {
    $("#pin-save").addEventListener("click", async () => {
      const input = $("#pin-input");
      const pin = input.value.trim();
      if (pin.length < 4) {
        flash("PIN must be at least 4 characters");
        return;
      }
      const salt = WAE.randomHex(16);
      const hash = await WAE.sha256Hex(salt + ":" + pin);
      await WAE.storage.setLock({ salt, hash, at: Date.now() });
      input.value = "";
      await refreshPinState();
      flash("PIN saved");
    });

    $("#pin-clear").addEventListener("click", async () => {
      if (!confirm("Clear the lock PIN? The lock overlay will not be usable until you set a new one.")) {
        return;
      }
      await WAE.storage.clearLock();
      await refreshPinState();
      flash("PIN cleared");
    });
  }

  function bindProfile() {
    $("#export").addEventListener("click", async () => {
      const data = await WAE.storage.getSettings();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "waenhancer-settings.json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    });

    $("#import-btn").addEventListener("click", () => $("#import-file").click());

    $("#import-file").addEventListener("change", async (event) => {
      const file = event.target.files && event.target.files[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        const merged = WAE.deepMerge(WAE.DEFAULTS, parsed);
        await WAE.storage.setSettings(merged);
        populate(merged);
        flash("Imported");
      } catch (err) {
        alert("Could not import: " + err.message);
      } finally {
        event.target.value = "";
      }
    });

    $("#reset").addEventListener("click", async () => {
      if (!confirm("Reset every setting to defaults? The PIN is kept.")) return;
      const next = await WAE.storage.resetSettings();
      populate(next);
      flash("Reset");
    });
  }

  async function loadRevoked() {
    const host = $("#revoked-list");
    if (!host) return;
    const data = await chrome.storage.local.get(WAE.REVOKED_KEY);
    const list = Array.isArray(data[WAE.REVOKED_KEY]) ? data[WAE.REVOKED_KEY] : [];
    host.textContent = "";
    if (!list.length) {
      const empty = document.createElement("p");
      empty.className = "help";
      empty.textContent = "No recovered messages yet.";
      host.appendChild(empty);
      return;
    }
    for (const item of list.slice(0, 100)) {
      const row = document.createElement("div");
      row.className = "item";
      const meta = document.createElement("div");
      meta.className = "meta";
      const who = document.createElement("span");
      who.textContent = item.author || item.chat || "unknown";
      const when = document.createElement("span");
      when.textContent = new Date(item.at || Date.now()).toLocaleString();
      meta.appendChild(who);
      meta.appendChild(when);
      const body = document.createElement("div");
      body.className = "body";
      body.textContent = item.body || "(media or empty)";
      row.appendChild(meta);
      row.appendChild(body);
      host.appendChild(row);
    }
  }

  async function getContactMap() {
    const data = await chrome.storage.local.get(WAE.CONTACT_PRIVACY_KEY);
    return data[WAE.CONTACT_PRIVACY_KEY] || {};
  }

  async function saveContactMap(map) {
    await chrome.storage.local.set({ [WAE.CONTACT_PRIVACY_KEY]: map });
  }

  async function loadContacts() {
    const host = $("#contact-list");
    if (!host) return;
    const map = await getContactMap();
    host.textContent = "";
    const entries = Object.entries(map).sort((a, b) => a[0].localeCompare(b[0]));
    if (!entries.length) {
      const empty = document.createElement("p");
      empty.className = "help";
      empty.textContent = "No per-contact overrides yet.";
      host.appendChild(empty);
      return;
    }

    const flags = [
      ["hideSeen", "Blue ticks"],
      ["hideTyping", "Typing"],
      ["hideRecording", "Recording"],
      ["hideStatusView", "Status view"]
    ];

    for (const [jid, values] of entries) {
      const row = document.createElement("div");
      row.className = "item contact-row";
      const head = document.createElement("div");
      head.className = "contact-head";
      const label = document.createElement("span");
      label.className = "contact-jid";
      label.textContent = jid;
      const remove = document.createElement("button");
      remove.className = "danger contact-remove";
      remove.textContent = "Remove";
      remove.addEventListener("click", async () => {
        const current = await getContactMap();
        delete current[jid];
        await saveContactMap(current);
      });
      head.appendChild(label);
      head.appendChild(remove);

      const wrap = document.createElement("div");
      wrap.className = "contact-flags";
      for (const [flag, text] of flags) {
        const lab = document.createElement("label");
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.checked = !!(values && values[flag]);
        checkbox.addEventListener("change", async () => {
          const current = await getContactMap();
          current[jid] = current[jid] || {};
          current[jid][flag] = checkbox.checked;
          await saveContactMap(current);
        });
        lab.appendChild(checkbox);
        lab.appendChild(document.createTextNode(text));
        wrap.appendChild(lab);
      }

      row.appendChild(head);
      row.appendChild(wrap);
      host.appendChild(row);
    }
  }

  function bindContacts() {
    const add = $("#contact-add");
    const input = $("#contact-input");
    if (!add || !input) return;

    const addContact = async () => {
      const jid = WAE.normalizeJid(input.value);
      if (!jid) {
        flash("Enter a phone number or JID");
        return;
      }
      const map = await getContactMap();
      map[jid] = map[jid] || {};
      await saveContactMap(map);
      input.value = "";
      flash("Added " + jid);
      await loadContacts();
    };

    add.addEventListener("click", addContact);
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        addContact();
      }
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && changes[WAE.CONTACT_PRIVACY_KEY]) loadContacts();
    });
  }

  async function loadEdits() {
    const host = $("#edits-list");
    if (!host) return;
    const data = await chrome.storage.local.get(WAE.EDITS_KEY);
    const list = Array.isArray(data[WAE.EDITS_KEY]) ? data[WAE.EDITS_KEY] : [];
    host.textContent = "";
    if (!list.length) {
      const empty = document.createElement("p");
      empty.className = "help";
      empty.textContent = "No edits recorded yet.";
      host.appendChild(empty);
      return;
    }
    for (const item of list.slice(0, 100)) {
      const row = document.createElement("div");
      row.className = "item";
      const meta = document.createElement("div");
      meta.className = "meta";
      const who = document.createElement("span");
      who.textContent = item.author || item.chat || "unknown";
      const when = document.createElement("span");
      when.textContent = new Date(item.at || Date.now()).toLocaleString();
      meta.appendChild(who);
      meta.appendChild(when);
      const body = document.createElement("div");
      body.className = "body";
      const before = document.createElement("div");
      before.textContent = "Previously: " + (item.oldBody || "(not captured)");
      const after = document.createElement("div");
      after.textContent = "Now: " + (item.newBody || "");
      body.appendChild(before);
      body.appendChild(after);
      row.appendChild(meta);
      row.appendChild(body);
      host.appendChild(row);
    }
  }

  function bindEdits() {
    $("#edits-refresh").addEventListener("click", loadEdits);
    $("#edits-clear").addEventListener("click", async () => {
      if (!confirm("Clear all edited message history?")) return;
      await chrome.storage.local.remove(WAE.EDITS_KEY);
      await loadEdits();
      flash("Cleared");
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && changes[WAE.EDITS_KEY]) loadEdits();
    });
  }

  function bindRevoked() {
    $("#revoked-refresh").addEventListener("click", loadRevoked);
    $("#revoked-clear").addEventListener("click", async () => {
      if (!confirm("Clear all recovered messages?")) return;
      await chrome.storage.local.remove(WAE.REVOKED_KEY);
      await loadRevoked();
      flash("Cleared");
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && changes[WAE.REVOKED_KEY]) loadRevoked();
    });
  }

  function renderHealth(live) {
    const host = $("#diag-health");
    if (!host) return;
    host.textContent = "";
    const checks =
      live && live.health && Array.isArray(live.health.checks)
        ? live.health.checks
        : [];
    if (!checks.length) {
      const empty = document.createElement("p");
      empty.className = "help";
      empty.textContent = "No selector health data yet.";
      host.appendChild(empty);
      return;
    }
    for (const check of checks) {
      const row = document.createElement("div");
      row.className = "item";
      const label = document.createElement("strong");
      label.textContent = check.name;
      const detail = document.createElement("span");
      detail.className = "help";
      const state = check.ok ? "ok" : check.optional ? "not open" : "missing";
      detail.textContent =
        " " + state + " (" + check.count + ") " + check.selector;
      row.appendChild(label);
      row.appendChild(detail);
      host.appendChild(row);
    }
  }

  async function refreshDiagnostics() {
    const state = $("#diag-state");
    const out = $("#diag-out");
    state.textContent = "Collecting...";

    const tabs = await chrome.tabs.query({});
    const whatsapp = tabs.find(
      (item) => item.url && item.url.indexOf("https://web.whatsapp.com") === 0
    );
    const active = tabs.find((item) => item.active);
    const tab = whatsapp || active;
    let live = null;

    if (tab && tab.id) {
      try {
        live = await chrome.tabs.sendMessage(tab.id, { type: "wae:status" });
      } catch (_) {
        live = null;
      }
    }

    const stored = await WAE.storage.getDiagnostics();
    renderHealth(live);
    state.textContent = live
      ? "Live report from " + (tab.url || "WhatsApp Web") + "."
      : whatsapp
        ? "WhatsApp tab found but it did not answer. Reload the extension and the tab."
        : "No WhatsApp Web tab found. Open https://web.whatsapp.com/ and Refresh.";
    out.textContent = JSON.stringify(
      {
        version: WAE.VERSION,
        build: WAE.BUILD,
        tab: tab ? { url: tab.url, title: tab.title } : null,
        live,
        stored
      },
      null,
      2
    );
  }

  function bindDiagnostics() {
    $("#refresh-diag").addEventListener("click", refreshDiagnostics);
    $("#copy-diag").addEventListener("click", async () => {
      const text = ($("#diag-out").textContent || "").trim();
      if (!text) {
        flash("Refresh the report first");
        return;
      }
      try {
        await navigator.clipboard.writeText(text);
        flash("Report copied");
      } catch (_) {
        const area = document.createElement("textarea");
        area.value = text;
        area.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0;";
        document.body.appendChild(area);
        area.select();
        let ok = false;
        try {
          ok = document.execCommand("copy");
        } catch (_) {
          ok = false;
        }
        area.remove();
        flash(ok ? "Report copied" : "Copy failed");
      }
    });
    $("#open-wa").addEventListener("click", () => {
      chrome.tabs.create({ url: "https://web.whatsapp.com/" });
    });
  }

  async function whatsappTab() {
    const tabs = await chrome.tabs.query({});
    return tabs.find(
      (item) => item.url && item.url.indexOf("https://web.whatsapp.com") === 0
    );
  }

  async function mediaMessage(type, extra) {
    const tab = await whatsappTab();
    if (!tab || !tab.id) return null;
    try {
      return await chrome.tabs.sendMessage(tab.id, Object.assign({ type }, extra || {}));
    } catch (_) {
      return null;
    }
  }

  function formatBytes(size) {
    const value = Number(size) || 0;
    if (value < 1024) return value + " B";
    if (value < 1024 * 1024) return (value / 1024).toFixed(1) + " KB";
    return (value / (1024 * 1024)).toFixed(1) + " MB";
  }

  async function loadStoredMedia() {
    const host = $("#media-list");
    if (!host) return;
    const result = await mediaMessage("wae:media-list");
    const items =
      result && result.ok && Array.isArray(result.items) ? result.items : [];
    const total = items.reduce((sum, item) => sum + (Number(item.size) || 0), 0);
    const summary = $("#media-summary");
    if (summary) {
      summary.textContent =
        items.length + " copies, " + formatBytes(total) + ".";
    }
    host.textContent = "";
    if (!items.length) {
      const empty = document.createElement("p");
      empty.className = "help";
      empty.textContent = "No stored copies yet.";
      host.appendChild(empty);
      return;
    }
    items.sort((a, b) => (b.at || 0) - (a.at || 0));
    for (const item of items) {
      const row = document.createElement("div");
      row.className = "item";
      const head = document.createElement("div");
      head.className = "contact-head";
      const label = document.createElement("span");
      label.textContent = item.name || item.id;
      const meta = document.createElement("span");
      meta.className = "help";
      meta.textContent =
        formatBytes(item.size) +
        " · " +
        new Date(item.at || Date.now()).toLocaleString();
      head.appendChild(label);
      head.appendChild(meta);

      const actions = document.createElement("div");
      actions.className = "inline";
      const open = document.createElement("button");
      open.textContent = "Open";
      open.addEventListener("click", () => mediaMessage("wae:media-open", { id: item.id }));
      const remove = document.createElement("button");
      remove.className = "danger";
      remove.textContent = "Delete";
      remove.addEventListener("click", async () => {
        await mediaMessage("wae:media-delete", { id: item.id });
        await loadStoredMedia();
        flash("Deleted");
      });
      actions.appendChild(open);
      actions.appendChild(remove);

      row.appendChild(head);
      row.appendChild(actions);
      host.appendChild(row);
    }
  }

  function bindStoredMedia() {
    $("#media-refresh").addEventListener("click", loadStoredMedia);
    $("#media-clear").addEventListener("click", async () => {
      if (!confirm("Clear all stored view-once copies?")) return;
      await mediaMessage("wae:media-clear");
      await loadStoredMedia();
      flash("Cleared");
    });
  }

  async function boot() {
    bindNav();
    bindLanguages();
    bindFields();
    bindPin();
    bindProfile();
    bindDiagnostics();
    bindRevoked();
    bindEdits();
    bindContacts();
    bindStoredMedia();

    populate(await WAE.storage.getSettings());
    await loadRevoked();
    await loadEdits();
    await loadContacts();
    await loadStoredMedia();

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "sync" || !changes[WAE.STORAGE_KEY]) return;
      if (dirtyPaths.size > 0) return;
      populate(
        WAE.deepMerge(WAE.DEFAULTS, changes[WAE.STORAGE_KEY].newValue || {})
      );
    });

    $("#save").addEventListener("click", save);
    document.addEventListener("keydown", (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        save();
      }
    });
  }

  boot();
})();
