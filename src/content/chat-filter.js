/*
 * Client-side chat list filter. Chat metadata comes from the deep layer and rows
 * are matched by display name.
 */
(function () {
  "use strict";

  const WAE = (globalThis.WAE = globalThis.WAE || {});
  const HIDDEN = "wae-filtered-out";

  let settingsRef = null;

  function normalize(value) {
    return String(value || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "");
  }

  function filterMode() {
    const value =
      settingsRef && settingsRef.appearance && settingsRef.appearance.chatFilter;
    return value === "unread" || value === "groups" || value === "contacts"
      ? value
      : "all";
  }

  function ensureStyle() {
    WAE.injectStyle(
      "wae-chat-filter-style",
      `.${HIDDEN} { display: none !important; }`
    );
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

  function apply() {
    if (!settingsRef) return;
    const mode = filterMode();
    const rows = WAE.qsa('[data-testid="cell-frame-container"]');
    for (const row of rows) {
      if (mode === "all") {
        row.classList.remove(HIDDEN);
        continue;
      }
      const span = row.querySelector("span[title]");
      const name = span ? span.getAttribute("title") : "";
      const id = WAE.chatIdOf ? WAE.chatIdOf(row) : null;
      const chats = (WAE.chatMeta && WAE.chatMeta.chats) || [];
      const chat =
        (id && chats.find((item) => item.id === id)) ||
        (name ? matchChat(name) : null);
      let visible = true;
      if (chat) {
        if (mode === "unread") visible = Number(chat.unread) > 0;
        else if (mode === "groups") visible = !!chat.isGroup;
        else if (mode === "contacts") visible = !chat.isGroup && !chat.isBroadcast;
      }
      row.classList.toggle(HIDDEN, !visible);
    }
  }

  WAE.registerFeature({
    name: "ChatFilter",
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
      if (filterMode() !== "all" && WAE.loadChatMeta) {
        WAE.loadChatMeta(false).then(apply);
      }
    }
  });
})();
