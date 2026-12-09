/*
 * Shared chat metadata cache. Presence, badges and filters all read from here
 * instead of asking the deep layer separately.
 */
(function () {
  "use strict";

  const WAE = (globalThis.WAE = globalThis.WAE || {});
  WAE.chatMeta = WAE.chatMeta || { chats: [], at: 0, loading: null };

  WAE.loadChatMeta = function loadChatMeta(force) {
    const now = Date.now();
    if (!force && WAE.chatMeta.at && now - WAE.chatMeta.at < 30000) {
      return Promise.resolve(WAE.chatMeta.chats);
    }
    if (WAE.chatMeta.loading) return WAE.chatMeta.loading;
    WAE.chatMeta.loading = WAE.askPage("deep-chat-meta", null, 5000)
      .then((result) => {
        if (result && result.ok && Array.isArray(result.chats)) {
          WAE.chatMeta.chats = result.chats;
          WAE.chatMeta.at = Date.now();
        }
        return WAE.chatMeta.chats;
      })
      .catch(() => WAE.chatMeta.chats)
      .finally(() => {
        WAE.chatMeta.loading = null;
      });
    return WAE.chatMeta.loading;
  };

  WAE.registerFeature({
    name: "ChatMeta",
    init() {
      WAE.loadChatMeta(true);
    },
    update() {
      WAE.loadChatMeta(true);
    },
    tick() {
      WAE.loadChatMeta(false);
    }
  });
})();
