/*
 * Shared constants for the content script, options page, popup and service worker.
 * Loaded as a classic script, so everything hangs off the global WAE namespace.
 *
 * WaEnhancer Web is a port of the WaEnhancer Android module. It is unofficial and is
 * not affiliated with WhatsApp or Meta.
 */
(function () {
  "use strict";

  const WAE = (globalThis.WAE = globalThis.WAE || {});

  WAE.NAME = "WaEnhancer Web";
  WAE.VERSION = "0.17.1";
  WAE.BUILD = "2026-12-08 20:09 UTC";
  WAE.STORAGE_KEY = "wae.settings";
  WAE.CSS_KEY = "wae.customCss";
  WAE.LOCK_KEY = "wae.lock";
  WAE.DIAG_KEY = "wae.diagnostics";
  WAE.REVOKED_KEY = "wae.revoked";
  WAE.REVOKED_LIMIT = 500;
  WAE.EDITS_KEY = "wae.edits";
  WAE.EDITS_LIMIT = 500;
  WAE.CONTACT_PRIVACY_KEY = "wae.contactPrivacy";
  WAE.HOST = "web.whatsapp.com";

  /*
   * Selectors are best effort. WhatsApp Web changes its DOM and test ids often.
   * The label based fallbacks in hide-elements.js exist because of that.
   * Keep every selector in one place so a future break can be fixed quickly.
   */
  WAE.SELECTORS = {
    app: ["#app"],
    chatPanel: ["#main"],
    nav: [
      "#side",
      "nav",
      "[role='navigation']",
      "[role='tablist']",
      "[aria-label='Navigation' i]",
      "[data-testid='navbar']",
      "[data-testid='tablist']",
      "[data-testid='navbar-primary-section']",
      "[data-testid='navbar-footer-section']"
    ],
    channels: [
      "[aria-label='Channels']",
      "[aria-label*='Channel' i]",
      "[data-testid*='channel' i]",
      "[title*='Channel' i]"
    ],
    status: [
      "[aria-label='Status']",
      "[aria-label*='Status' i]",
      "[data-testid*='status' i]",
      "[title*='Status' i]"
    ],
    archived: [
      "[aria-label*='Archived' i]",
      "[data-testid*='archived' i]",
      "[title*='Archived' i]"
    ],
    messageMeta: ["[data-pre-plain-text]"],
    composer: ["footer", "[contenteditable='true']"]
  };

  WAE.DEFAULTS = {
    version: 1,
    appearance: {
      enabled: true,
      primary: "#00a884",
      secondary: "#005c4b",
      background: "#0b141a",
      bubbleOut: "#005c4b",
      bubbleIn: "#202c33",
      wallpaper: "",
      dpi: 100,
      customCss: "",
      hideChannels: false,
      hideStatus: false,
      hideArchived: false,
      hideCommunities: false,
      themeMode: "keep",
      chatFilter: "all",
      removeSeeMore: false,
      hideMetaAi: false,
      hideForwarded: false,
      hideChannelRecommendations: false,
      hideProfileStatusRing: false,
      showNameHome: false,
      showBioHome: false,
      showBroadcastBadge: false,
      showAdminBadge: false,
      onlineDot: false,
      onlineText: false,
      onlineToast: false,
      floatingButton: true
    },
    timestamps: {
      enabled: false,
      format24h: true,
      seconds: false,
      extraText: ""
    },
    privacy: {
      blur: false,
      blurAmount: 12,
      lock: false,
      ghostMode: false,
      hideReadReceipts: false,
      readReceiptOnReply: false,
      hideStatusView: false,
      hideTyping: false,
      hideDelivered: false,
      hideOnceSeen: false,
      hideAudioSeen: false,
      freezeLastSeen: false,
      alwaysOnline: false,
      antiDisappearing: false
    },
    tools: {
      copySelected: true,
      translateSelected: true,
      translateTarget: "en",
      antiRevoke: false,
      antiRevokeStatus: false,
      autoDownloadViewOnce: false,
      removeForwardLimit: false,
      removePinLimit: false,
      confirmSticker: false,
      toastViewedMessage: false,
      toastViewedStatus: false,
      audioSpeed: 1,
      stampCopied: false,
      doubleClickReact: false,
      doubleClickEmoji: "❤️",
      editHistory: true,
      mediaDownload: true,
      mediaStoreLimitMB: 200,
      clearMediaOnStart: false
    },
    advanced: {
      bridge: true,
      waJs: true,
      debug: false
    }
  };

  WAE.LANGUAGES = [
    ["en", "English"],
    ["ms", "Malay"],
    ["id", "Indonesian"],
    ["ar", "Arabic"],
    ["de", "German"],
    ["es", "Spanish"],
    ["fr", "French"],
    ["hi", "Hindi"],
    ["it", "Italian"],
    ["pt", "Portuguese"],
    ["ru", "Russian"],
    ["tr", "Turkish"],
    ["ur", "Urdu"],
    ["zh-CN", "Chinese (Simplified)"]
  ];

  WAE.clone = function clone(value) {
    if (typeof structuredClone === "function") return structuredClone(value);
    return JSON.parse(JSON.stringify(value));
  };

  WAE.isPlainObject = function isPlainObject(value) {
    return !!value && typeof value === "object" && !Array.isArray(value);
  };

  /*
   * Merge stored settings over defaults. Arrays and primitives replace, nested
   * objects merge, so adding a new default key never breaks an old profile.
   */
  WAE.deepMerge = function deepMerge(base, override) {
    const out = WAE.clone(base);
    if (!WAE.isPlainObject(override)) return out;
    for (const [key, value] of Object.entries(override)) {
      if (WAE.isPlainObject(value) && WAE.isPlainObject(out[key])) {
        out[key] = WAE.deepMerge(out[key], value);
      } else {
        out[key] = value;
      }
    }
    return out;
  };

  WAE.defaultSettings = function defaultSettings() {
    return WAE.clone(WAE.DEFAULTS);
  };
})();
