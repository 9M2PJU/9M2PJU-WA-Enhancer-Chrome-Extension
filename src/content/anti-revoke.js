/*
 * Anti-revoke view. Puts the recovered text back into the chat bubble that
 * WhatsApp replaced with "This message was deleted", and marks it as recovered.
 *
 * The record comes from the deep layer (chat.msg_revoke plus getMessageById) and
 * is already stored by the content script. This module maps the record id to the
 * message row data-id and rewrites the placeholder text.
 */
(function () {
  "use strict";

  const WAE = (globalThis.WAE = globalThis.WAE || {});
  const TAG = "data-wae-recovered";
  const PLACEHOLDER =
    /(this message was deleted|you deleted this message|message was deleted|pesan ini telah dihapus|pesan ini telah dipadam|pesan telah dipadam|mesej ini telah dipadam|mesej telah dipadam|mensagem apagada|mensaje eliminado|ce message a été supprimé|diese nachricht wurde gelöscht|bu mesaj silindi|сообщение удалено|تم حذف هذه الرسالة|该消息已删除|このメッセージは削除されました|यह संदेश हटा दिया गया)/i;

  const records = new Map();
  let settingsRef = null;

  const MEDIA_LABEL = {
    image: "photo",
    video: "video",
    gif: "GIF",
    ptv: "video note",
    ptt: "voice note",
    audio: "audio",
    document: "document",
    sticker: "sticker"
  };

  function keysOf(record) {
    if (!record) return [];
    const keys = [];
    if (record.rowId) keys.push(String(record.rowId));
    if (record.id) keys.push(String(record.id));
    return Array.from(new Set(keys));
  }

  function idMatches(dataId, key) {
    if (!dataId || !key) return false;
    if (dataId === key) return true;
    if (dataId.endsWith(key) || key.endsWith(dataId)) return true;
    // Current Web builds wrap the message key: conv-msg-false_..._3EB0...
    const stripped = dataId.replace(/^conv-msg-/, "");
    return (
      stripped === key ||
      stripped.endsWith(key) ||
      key.endsWith(stripped)
    );
  }

  function bodyFor(record) {
    if (record.body) return record.body;
    const label = MEDIA_LABEL[record.msgType] || "";
    return label
      ? "(deleted " + label + " - media not stored)"
      : "(media or unsupported message recovered)";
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
      if (idMatches(id, key)) return el;
    }
    return null;
  }

  function findPlaceholder(row) {
    let best = null;
    for (const el of WAE.qsa("span,div", row)) {
      const text = (el.textContent || "").trim();
      if (!text || text.length > 90) continue;
      if (!PLACEHOLDER.test(text)) continue;
      if (!best || text.length < (best.textContent || "").trim().length) best = el;
    }
    return best;
  }

  function enabled() {
    return !!(settingsRef && settingsRef.tools && settingsRef.tools.antiRevoke);
  }

  function applyRow(row, record) {
    const body = bodyFor(record);

    // WhatsApp can rewrite the row without removing our attribute, so verify
    // the visible text before skipping it.
    if (row.getAttribute(TAG) === "1") {
      const current = row.querySelector(".wae-recovered-text");
      if (current && current.textContent === body) return;
      row.removeAttribute(TAG);
    }

    let target = findPlaceholder(row);
    if (!target) {
      // Some builds put data-id on an inner node and the placeholder on a
      // sibling inside the row wrapper.
      const container = row.closest('[role="row"]') || row.parentElement;
      if (container && container !== row) target = findPlaceholder(container);
    }
    if (!target || !target.parentElement) return;

    target.textContent = body;
    target.classList.add("wae-recovered-text");

    if (!target.parentElement.querySelector(".wae-recovered-badge")) {
      const badge = document.createElement("span");
      badge.className = "wae-recovered-badge";
      badge.textContent = "Recovered";
      target.parentElement.appendChild(badge);
    }
    row.setAttribute(TAG, "1");
    WAE.record("anti-revoke-view", "applied", record.id);
  }

  function applyRecord(key) {
    if (!enabled()) return;
    const record = records.get(key);
    if (!record) return;
    const row = findRow(key);
    if (row) applyRow(row, record);
  }

  /*
   * Iterate the rendered rows once instead of querying the DOM for every stored
   * record. Histories can hold 500 records while only a few rows are visible.
   */
  function applyAll() {
    if (!enabled()) return;
    const rows = WAE.qsa("[data-id]");
    for (const row of rows) {
      const id = row.getAttribute("data-id") || "";
      if (!id) continue;
      let record = records.get(id);
      if (!record) {
        for (const [key, value] of records) {
          if (idMatches(id, key)) {
            record = value;
            break;
          }
        }
      }
      if (!record) continue;
      try {
        applyRow(row, record);
      } catch (err) {
        WAE.warn("anti-revoke view failed", err);
      }
    }
  }

  async function loadStored() {
    try {
      const data = await chrome.storage.local.get(WAE.REVOKED_KEY);
      const list = Array.isArray(data[WAE.REVOKED_KEY]) ? data[WAE.REVOKED_KEY] : [];
      for (const record of list) {
        for (const key of keysOf(record)) records.set(key, record);
      }
      applyAll();
    } catch (_) {
      // Storage may be unavailable very early, the tick will retry.
    }
  }

  WAE.antiRevoke = {
    record(record) {
      const keys = keysOf(record);
      if (!keys.length) return;
      for (const key of keys) {
        records.set(key, record);
        applyRecord(key);
      }
      // WhatsApp may render the revoked row slightly after the event.
      for (const delay of [500, 1500, 3500]) {
        setTimeout(() => {
          for (const key of keys) applyRecord(key);
        }, delay);
      }
    },
    applyAll
  };

  WAE.registerFeature({
    name: "AntiRevokeView",
    init(settings) {
      this.update(settings);
      WAE.injectStyle(
        "wae-anti-revoke-style",
        `
.wae-recovered-text { font-style: italic; }
.wae-recovered-badge {
  display: inline-block;
  margin-left: 6px;
  padding: 0 5px;
  border-radius: 4px;
  background: #00a884;
  color: #06110d;
  font-size: 10px;
  font-weight: 700;
  line-height: 16px;
  vertical-align: middle;
}
`
      );
      loadStored();
    },
    update(settings) {
      settingsRef = settings;
      applyAll();
    },
    tick() {
      applyAll();
    }
  });
})();
