/*
 * Edited message history. wa-js emits chat.msg_edited with the new message, so
 * the previous text is cached from the rendered row before the edit lands.
 * The history is stored locally and shown under the edited bubble.
 */
(function () {
  "use strict";

  const WAE = (globalThis.WAE = globalThis.WAE || {});
  const TAG = "data-wae-edit-history";
  const CLASS = "wae-edit-history";

  const cache = new Map();
  const records = new Map();
  const lastEvent = new Map();
  let settingsRef = null;

  function keyOf(record) {
    return record && record.id ? String(record.id) : "";
  }

  function enabled() {
    return !!(settingsRef && settingsRef.tools && settingsRef.tools.editHistory);
  }

  function textOf(row) {
    const preferred = row.querySelector(
      "span.selectable-text, .copyable-text span, span[dir='auto']"
    );
    if (preferred) return (preferred.textContent || "").trim().slice(0, 4000);

    const spans = WAE.qsa("span", row).filter(
      (span) => !span.closest("." + CLASS)
    );
    spans.sort(
      (a, b) => (b.textContent || "").length - (a.textContent || "").length
    );
    return spans.length
      ? (spans[0].textContent || "").trim().slice(0, 4000)
      : "";
  }

  function snapshot() {
    for (const row of WAE.qsa("[data-id]")) {
      if (row.closest("#side")) continue;
      const id = row.getAttribute("data-id");
      if (!id) continue;
      const text = textOf(row);
      if (text) cache.set(id, text);
    }
  }

  function cssEscape(value) {
    if (window.CSS && typeof CSS.escape === "function") return CSS.escape(value);
    return String(value).replace(/["\\]/g, "\\$&");
  }

  function findRow(key) {
    let row = document.querySelector('[data-id="' + cssEscape(key) + '"]');
    if (row) return row;
    for (const el of WAE.qsa("[data-id]")) {
      const id = el.getAttribute("data-id") || "";
      if (id && (id === key || id.endsWith(key) || key.endsWith(id))) return el;
    }
    return null;
  }

  function applyRecord(record) {
    if (!enabled() || !record) return;
    const key = keyOf(record);
    if (!key || !record.oldBody) return;
    const row = findRow(key);
    if (!row) return;

    let block = row.querySelector("." + CLASS);
    if (block && block.getAttribute("data-version") === record.oldBody) return;
    if (!block) {
      block = document.createElement("div");
      block.className = CLASS;
      block.setAttribute(TAG, "1");
      row.appendChild(block);
    }
    block.setAttribute("data-version", record.oldBody);
    block.textContent = "";

    const label = document.createElement("span");
    label.className = "wae-edit-history-label";
    label.textContent = "Previously: ";
    const text = document.createElement("span");
    text.className = "wae-edit-history-text";
    text.textContent = record.oldBody;
    block.appendChild(label);
    block.appendChild(text);
    WAE.record("edit-history-view", "applied", key);
  }

  function applyAll() {
    if (!enabled()) return;
    for (const record of records.values()) {
      try {
        applyRecord(record);
      } catch (err) {
        WAE.warn("edit history apply failed", err);
      }
    }
  }

  async function loadStored() {
    try {
      const data = await chrome.storage.local.get(WAE.EDITS_KEY);
      const list = Array.isArray(data[WAE.EDITS_KEY]) ? data[WAE.EDITS_KEY] : [];
      for (const record of list.slice().reverse()) {
        const key = keyOf(record);
        if (key && !records.has(key)) records.set(key, record);
      }
      applyAll();
    } catch (_) {
      // The tick will retry after storage is available.
    }
  }

  async function storeRecord(record) {
    const key = keyOf(record);
    if (!key) return;
    records.set(key, record);
    try {
      const data = await chrome.storage.local.get(WAE.EDITS_KEY);
      const list = Array.isArray(data[WAE.EDITS_KEY]) ? data[WAE.EDITS_KEY] : [];
      list.unshift(record);
      if (list.length > WAE.EDITS_LIMIT) list.length = WAE.EDITS_LIMIT;
      await chrome.storage.local.set({ [WAE.EDITS_KEY]: list });
    } catch (err) {
      WAE.warn("could not store edit history", err);
    }
  }

  function onMessage(event) {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.source !== "wae-page") return;
    if (data.type !== "deep-event" || data.event !== "message-edited") return;

    const payload = data.payload || {};
    const key = String(payload.id || "");
    if (!key) return;

    // A second injected wa-js bundle registers its own MsgStore listener, so
    // one edit can arrive two or three times. Keep the first one for a few
    // seconds, otherwise the toast reappears with every duplicate.
    const body = payload.newBody || "";
    const seen = lastEvent.get(key);
    if (seen && seen.body === body && Date.now() - seen.at < 5000) return;
    lastEvent.set(key, { body, at: Date.now() });

    const cached = cache.get(key) || "";
    const prior = records.get(key);
    const oldBody =
      cached && cached !== payload.newBody
        ? cached
        : (prior && prior.newBody) || cached || "";
    if (oldBody && oldBody === payload.newBody) return;

    const record = {
      id: key,
      chat: payload.chat || "",
      author: payload.author || "",
      oldBody,
      newBody: payload.newBody || "",
      at: payload.at || Date.now(),
      timestamp: payload.timestamp || null
    };
    storeRecord(record);
    applyRecord(record);
    WAE.toast(
      oldBody
        ? 'Edited: was "' + oldBody.slice(0, 80) + '"'
        : "Message edited"
    );
  }

  WAE.editHistory = { snapshot, applyAll, records };

  WAE.registerFeature({
    name: "EditHistory",
    init(settings) {
      this.update(settings);
      WAE.injectStyle(
        "wae-edit-history-style",
        `
.wae-edit-history {
  margin-top: 4px;
  padding-top: 4px;
  border-top: 1px dashed rgba(255, 255, 255, 0.22);
  font-size: 11px;
  line-height: 1.45;
  color: #8696a0;
  font-style: italic;
  white-space: pre-wrap;
  word-break: break-word;
}
.wae-edit-history-label {
  font-weight: 700;
  font-style: normal;
  color: #00a884;
}
`
      );
      window.addEventListener("message", onMessage);
      loadStored();
      setTimeout(() => {
        snapshot();
        applyAll();
      }, 1000);
    },
    update(settings) {
      settingsRef = settings;
      if (!settings.tools || !settings.tools.editHistory) {
        for (const block of WAE.qsa("." + CLASS)) block.remove();
      } else {
        applyAll();
      }
    },
    tick() {
      snapshot();
      applyAll();
    }
  });
})();
