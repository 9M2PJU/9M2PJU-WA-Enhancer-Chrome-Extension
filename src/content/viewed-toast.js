/*
 * Toast when a message you sent is read. wa-js emits chat.msg_ack_change with
 * ack 3 (READ) or 4 (PLAYED). Throttled per chat to avoid a burst of toasts.
 */
(function () {
  "use strict";

  const WAE = (globalThis.WAE = globalThis.WAE || {});
  let settingsRef = null;
  const last = new Map();

  function enabled() {
    return !!(settingsRef && settingsRef.tools && settingsRef.tools.toastViewedMessage);
  }

  function handle(payload) {
    if (!enabled() || !payload) return;
    if (Number(payload.ack) < 3) return;
    const key = String(payload.chat || payload.sender || "");
    const now = Date.now();
    if (last.has(key) && now - last.get(key) < 3000) return;
    last.set(key, now);
    if (last.size > 200) {
      const oldest = last.keys().next().value;
      if (oldest) last.delete(oldest);
    }
    WAE.toast(
      payload.senderName
        ? "Message read by " + payload.senderName
        : "Your message was read"
    );
  }

  WAE.viewedToast = { handle };

  WAE.registerFeature({
    name: "ViewedToast",
    init(settings) {
      settingsRef = settings;
    },
    update(settings) {
      settingsRef = settings;
    },
    tick() {}
  });
})();
