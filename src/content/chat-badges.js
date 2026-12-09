/*
 * Chat list badges for broadcast chats and groups where you are an admin. The
 * chat metadata comes from the deep layer; rows are matched by display name.
 */
(function () {
  "use strict";

  const WAE = (globalThis.WAE = globalThis.WAE || {});
  const BADGE = "wae-chat-badge";

  let settingsRef = null;

  function normalize(value) {
    return String(value || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "");
  }

  function enabled() {
    const a = (settingsRef && settingsRef.appearance) || {};
    return !!(a.showBroadcastBadge || a.showAdminBadge);
  }

  function ensureStyle() {
    WAE.injectStyle(
      "wae-chat-badges-style",
      `
.${BADGE} {
  display: inline-block;
  margin-left: 5px;
  padding: 0 5px;
  border-radius: 4px;
  font-size: 9px;
  font-weight: 700;
  line-height: 14px;
  vertical-align: middle;
  background: #2a3942;
  color: #e9edef;
}
.${BADGE}.admin { background: #00a884; color: #06110d; }
`
    );
  }

  function nameSpan(row) {
    return row.querySelector("span[title]");
  }

  function matchChat(name) {
    const needle = normalize(name);
    if (needle.length < 2) return null;
    const chats = (WAE.chatMeta && WAE.chatMeta.chats) || [];
    return (
      chats.find((chat) => {
        const candidate = normalize(chat.name);
        return (
          candidate === needle ||
          candidate.includes(needle) ||
          needle.includes(candidate)
        );
      }) || null
    );
  }

  function applyRow(row) {
    const a = (settingsRef && settingsRef.appearance) || {};
    const span = nameSpan(row);
    const name = span ? span.getAttribute("title") : "";
    const id = WAE.chatIdOf ? WAE.chatIdOf(row) : null;
    const chats = (WAE.chatMeta && WAE.chatMeta.chats) || [];
    const chat =
      (id && chats.find((item) => item.id === id)) ||
      (name ? matchChat(name) : null);
    let text = "";
    let kind = "";
    if (chat && a.showBroadcastBadge && chat.isBroadcast) {
      text = "Broadcast";
      kind = "broadcast";
    } else if (chat && a.showAdminBadge && chat.isAdmin) {
      text = "Admin";
      kind = "admin";
    }

    let badge = row.querySelector("." + BADGE);
    if (!text) {
      if (badge) badge.remove();
      return;
    }
    if (!badge) {
      badge = document.createElement("span");
      badge.className = BADGE;
      if (span && span.parentElement) {
        span.parentElement.insertBefore(badge, span.nextSibling);
      } else {
        row.appendChild(badge);
      }
    }
    badge.textContent = text;
    badge.classList.toggle("admin", kind === "admin");
  }

  function apply() {
    if (!settingsRef) return;
    if (!enabled()) {
      for (const badge of WAE.qsa("." + BADGE)) badge.remove();
      return;
    }
    for (const row of WAE.qsa('[data-testid="cell-frame-container"]')) {
      try {
        applyRow(row);
      } catch (_) {
        // Rows can vanish while being updated.
      }
    }
  }

  WAE.registerFeature({
    name: "ChatBadges",
    init(settings) {
      settingsRef = settings;
      ensureStyle();
      apply();
      if (WAE.loadChatMeta) WAE.loadChatMeta(true).then(apply);
    },
    update(settings) {
      settingsRef = settings;
      ensureStyle();
      apply();
      if (WAE.loadChatMeta) WAE.loadChatMeta(true).then(apply);
    },
    tick() {
      apply();
      if (enabled() && WAE.loadChatMeta) WAE.loadChatMeta(false).then(apply);
    }
  });
})();
