/*
 * Deep feature layer. Runs in the MAIN world after wa-js and applies the
 * privacy features that need WhatsApp Web internals:
 *
 *   hide read receipts   wrap WAWebSendReadReceiptJob (markChatRead)
 *   hide status view     patch StatusV3Model.sendReadStatus / handleReadStatus
 *   hide typing          patch ChatPresence.markComposing / markRecording
 *   freeze last seen     patch ChatPresence.sendPresenceAvailable / Unavailable
 *   always online        block unavailable and refresh available on a timer
 *   anti-revoke          listen for chat.msg_revoke and keep the original text
 *
 * Everything is a no-op until window.WPP exists, so the extension still works
 * when wa-js is disabled or WhatsApp Web changed its internals.
 */
(function () {
  "use strict";

  if (window.__WAE_DEEP) return;

  const state = {
    startedAt: Date.now(),
    ready: false,
    complete: false,
    waVersion: null,
    patches: {},
    errors: [],
    blocking: {},
    events: [],
    settings: null,
    originals: {},
    contactPrivacy: {},
    antiRevokeInstalled: false,
    editHistoryInstalled: false,
    readReceiptOnReplyInstalled: false,
    autoViewOnceInstalled: false,
    autoViewOnceSeen: new Set(),
    presenceInstalled: false,
    ackInstalled: false,
    deliveryGuardInstalled: false,
    originalMaxShare: null,
    originalPinLimit: null,
    originalPinPremium: null,
    receiptBypass: 0,
    attemptCounts: {},
    finalOptional: new Set()
  };

  const seenRevokes = new Set();
  const recentMessages = new Map();
  let alwaysOnlineTimer = null;
  let retryTimer = null;
  let optionalTimer = null;
  const OPTIONAL_PATCHES = [
    "markPlayed",
    "StatusV3Model.revokeMsgs",
    "StatusV3Model.handleReadStatus",
    "markStatusRead"
  ];

  function log(...args) {
    const debug = state.settings && state.settings.advanced && state.settings.advanced.debug;
    if (debug) console.debug("[WaEnhancer deep]", ...args);
  }

  function error(label, err) {
    state.errors.push({
      label,
      at: Date.now(),
      message: String(err && err.message ? err.message : err)
    });
    if (state.errors.length > 40) state.errors.shift();
    log("error", label, err);
  }

  function serial(value) {
    if (!value) return null;
    if (typeof value === "string") return value;
    if (value._serialized) return value._serialized;
    if (value.user) return value.user + (value.server ? "@" + value.server : "");
    try {
      return String(value);
    } catch (_) {
      return null;
    }
  }

  function cleanText(value) {
    return String(value || "")
      .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function keyOf(value) {
    if (!value) return "";
    if (typeof value === "string") return value;
    if (value._serialized) return value._serialized;
    if (value.id && value.remote) {
      return (
        (value.fromMe ? "true_" : "false_") +
        serial(value.remote) +
        "_" +
        value.id
      );
    }
    if (value.id) return String(value.id);
    return serial(value) || "";
  }

  function computeBlocking(settings) {
    const p = (settings && settings.privacy) || {};
    const tools = (settings && settings.tools) || {};
    const enabled = !settings || !settings.advanced || settings.advanced.waJs !== false;
    const ghost = !!p.ghostMode;
    const freeze = !!p.freezeLastSeen;
    const hideTicks = ghost || !!p.hideReadReceipts || !!p.readReceiptOnReply;
    return {
      enabled,
      readReceipts: enabled && hideTicks,
      readReceiptOnReply: enabled && !!p.readReceiptOnReply,
      statusView: enabled && (ghost || !!p.hideStatusView),
      typing: enabled && (ghost || !!p.hideTyping),
      hideOnceSeen: enabled && (ghost || !!p.hideOnceSeen),
      hideAudioSeen: enabled && (ghost || !!p.hideAudioSeen),
      hideDelivered: enabled && (ghost || !!p.hideDelivered),
      presenceFreeze: enabled && (ghost || freeze),
      alwaysOnline: enabled && !ghost && !freeze && !!p.alwaysOnline,
      antiDisappearing: enabled && !!p.antiDisappearing,
      antiRevokeStatus: enabled && !!tools.antiRevokeStatus,
      toastViewedStatus: enabled && !!tools.toastViewedStatus
    };
  }

  function playedReceiptBlocked(msg) {
    if (!msg) return false;
    const isViewOnce =
      !!msg.isViewOnce ||
      !!(msg.mediaData && msg.mediaData.isViewOnce);
    if (isViewOnce && state.blocking.hideOnceSeen) return true;

    const isVoice =
      msg.type === "ptt" ||
      msg.type === "audio" ||
      !!(msg.mediaData && (msg.mediaData.type === "ptt" || msg.mediaData.type === "audio"));
    if (isVoice && state.blocking.hideAudioSeen) return true;

    const chat = (msg.id && msg.id.remote) || (msg.chat && msg.chat.id) || msg.from;
    return contactFlag(chat, "hideSeen");
  }

  function patchFunction(target, name, blockFn, label, blockedValue) {
    const existing = state.patches[label];
    if (existing && existing.ok) return;
    const original = target && target[name];
    if (typeof original !== "function") {
      state.patches[label] = { ok: false, reason: "missing" };
      return;
    }
    state.originals[label] = original;

    const wrapped = function patched(...args) {
      try {
        if (blockFn.call(this, ...args)) return blockedValue;
      } catch (err) {
        error(label, err);
      }
      return original.apply(this, args);
    };

    let mode = null;
    try {
      target[name] = wrapped;
      if (target[name] === wrapped) mode = "assign";
    } catch (_) {
      // Fall through to defineProperty.
    }
    if (!mode) {
      try {
        Object.defineProperty(target, name, {
          value: wrapped,
          configurable: true,
          writable: true
        });
        if (target[name] === wrapped) mode = "define";
      } catch (_) {
        // Fall through to wrapModuleFunction.
      }
    }
    if (!mode) {
      const WPP = window.WPP;
      const map = WPP && WPP.whatsapp && WPP.whatsapp._moduleIdMap;
      const moduleId = map && typeof map.get === "function" ? map.get(original) : null;
      if (moduleId && WPP.whatsapp.wrapModuleFunction) {
        try {
          WPP.whatsapp.wrapModuleFunction(original, (fn, ...args) => {
            if (blockFn()) return undefined;
            return fn(...args);
          });
          mode = "wrap";
        } catch (err) {
          error(label, err);
        }
      }
    }

    state.patches[label] = mode ? { ok: true, mode } : { ok: false, reason: "immutable" };
  }

  function patchModuleExport(fn, blockFn, label) {
    const existing = state.patches[label];
    if (existing && existing.ok) return;
    if (typeof fn !== "function") {
      state.patches[label] = { ok: false, reason: "missing" };
      return;
    }
    state.originals[label] = fn;

    const WPP = window.WPP;
    const map = WPP && WPP.whatsapp && WPP.whatsapp._moduleIdMap;
    const moduleId = map && typeof map.get === "function" ? map.get(fn) : null;
    if (moduleId && WPP.whatsapp.wrapModuleFunction) {
      try {
        WPP.whatsapp.wrapModuleFunction(fn, (original, ...args) => {
          if (blockFn.apply(null, args)) return undefined;
          return original(...args);
        });
        state.patches[label] = { ok: true, mode: "wrap-module" };
        return;
      } catch (err) {
        error(label, err);
      }
    }

    patchFunction(WPP.whatsapp.functions, label.split(".").pop(), blockFn, label);
  }

  function callAvailable() {
    try {
      const WPP = window.WPP;
      const presence = WPP && WPP.whatsapp && WPP.whatsapp.ChatPresence;
      const original = state.originals["ChatPresence.sendPresenceAvailable"];
      if (typeof original === "function") original.call(presence);
    } catch (err) {
      error("alwaysOnline", err);
    }
  }

  function setupAlwaysOnline() {
    if (alwaysOnlineTimer) clearInterval(alwaysOnlineTimer);
    alwaysOnlineTimer = setInterval(() => {
      if (state.blocking.alwaysOnline) callAvailable();
    }, 60000);
  }

  /*
   * Keep a small in-memory copy of recent messages. A revoke can replace the
   * original in the store before a late listener sees it, so the cache is the
   * last line of defence for the original body.
   */
  function cacheMessage(msg) {
    if (!msg || !msg.id) return;
    const key = keyOf(msg.id);
    if (!key) return;
    const snapshot = snapshotMessage(msg);
    if (!snapshot) return;
    if (!snapshot.body && !snapshot.msgType) return;
    snapshot.at = Date.now();
    recentMessages.set(key, snapshot);
    if (recentMessages.size > 1000) {
      const oldest = recentMessages.keys().next().value;
      if (oldest) recentMessages.delete(oldest);
    }
  }

  function setupAntiRevoke(WPP) {
    if (state.antiRevokeInstalled) return;
    if (typeof WPP.on !== "function") {
      state.patches.antiRevoke = { ok: false, reason: "missing WPP.on" };
      return;
    }

    const captureRevoke = async (event) => {
      const settings = state.settings;
      if (!settings || !settings.tools || !settings.tools.antiRevoke) return;
      if (settings.advanced && settings.advanced.waJs === false) return;

      const ref = event && (event.refId || event.id);
      const key = keyOf(ref);
      if (!key || seenRevokes.has(key)) return;
      seenRevokes.add(key);
      if (seenRevokes.size > 2000) seenRevokes.clear();

      let keyObject = ref;
      if (typeof ref === "string") {
        try {
          const MsgKey = WPP.whatsapp && WPP.whatsapp.MsgKey;
          if (MsgKey && typeof MsgKey.fromString === "function") {
            keyObject = MsgKey.fromString(ref);
          }
        } catch (err) {
          error("antiRevoke.MsgKey", err);
        }
      }

      // Synchronous read: the model is still intact at this point.
      let snapshot = null;
      try {
        const store = WPP.whatsapp && WPP.whatsapp.MsgStore;
        if (store && typeof store.get === "function" && keyObject && typeof keyObject === "object") {
          snapshot = snapshotMessage(store.get(keyObject));
        }
      } catch (err) {
        error("antiRevoke.snapshot", err);
      }

      if ((!snapshot || !snapshot.body) && recentMessages.has(key)) {
        const cached = recentMessages.get(key);
        if (cached && (!snapshot || (!snapshot.body && cached.body))) snapshot = cached;
      }

      if (!snapshot || !snapshot.body) {
        try {
          const late = snapshotMessage(await WPP.chat.getMessageById(ref));
          if (late && (!snapshot || (!snapshot.body && late.body))) snapshot = late;
        } catch (err) {
          error("antiRevoke.getMessageById", err);
        }
      }

      const record = {
        at: Date.now(),
        chat: serial(event && event.from),
        author: serial((snapshot && snapshot.author) || (event && event.author)),
        type: (event && event.type) || "revoke",
        body: (snapshot && snapshot.body) || "",
        msgType: (snapshot && snapshot.msgType) || null,
        timestamp: (snapshot && snapshot.timestamp) || null,
        id: key,
        /*
         * WhatsApp replaces the bubble with a new revoked message instead of
         * reusing the original key. event.id is that new row id, while refId
         * points at the original message. The content script needs both.
         */
        rowId: keyOf(event && event.id) || null
      };

      state.events.push(record);
      if (state.events.length > 100) state.events.shift();

      window.postMessage(
        { source: "wae-page", type: "deep-event", event: "anti-revoke", payload: record },
        "*"
      );
      log("anti-revoke", record);
    };

    const runCapture = (event) => {
      captureRevoke(event).catch((err) => error("antiRevoke", err));
    };

    try {
      WPP.on("chat.msg_revoke", runCapture);
      WPP.on("chat.new_message", cacheMessage);

      /*
       * Fallback for builds where the revoke protocol message does not reach
       * processMultipleMessages. The revoked row carries protocolMessageKey,
       * which points at the original message.
       */
      const store = WPP.whatsapp && WPP.whatsapp.MsgStore;
      if (store && typeof store.on === "function") {
        const startedSec = Math.floor(state.startedAt / 1000);
        store.on("add", (msg) => {
          if (!msg) return;
          if (msg.type !== "revoked" && !msg.isRevoked) return;
          const ref = msg.protocolMessageKey;
          if (!ref) return;
          const chat = serial(msg.from || (msg.id && msg.id.remote));
          if (chat === "status@broadcast") return;
          // History sync can replay old revoked rows. They have no original
          // body left, so ignore anything that predates this page load.
          const when = Number(msg.t) || 0;
          if (when && when < startedSec - 60) return;
          runCapture({
            from: msg.from || (msg.id && msg.id.remote),
            author: msg.author || msg.sender,
            id: msg.id,
            refId: ref,
            type: msg.subtype || "revoke"
          });
        });
      }

      state.patches.antiRevoke = { ok: true, mode: "event+cache" };
      state.antiRevokeInstalled = true;
    } catch (err) {
      error("antiRevoke", err);
      state.patches.antiRevoke = { ok: false, reason: "register failed" };
    }
  }

  /*
   * Copy the parts we need before WhatsApp processes the revoke. The store
   * returns the same MsgModel instance that the revoke handler mutates, so a
   * value read after an await can already be empty.
   */
  function snapshotMessage(msg) {
    if (!msg) return null;
    return {
      body: String(msg.body || msg.caption || "").trim(),
      msgType: msg.type || null,
      timestamp: msg.t || null,
      author: msg.sender || msg.author || null,
      mimetype: msg.mimetype || null
    };
  }

  const MIME_EXT = {
    "image/jpeg": "jpg",
    "image/jpg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/gif": "gif",
    "video/mp4": "mp4",
    "video/3gpp": "3gp",
    "video/quicktime": "mov",
    "video/webm": "webm",
    "audio/ogg": "ogg",
    "audio/mpeg": "mp3",
    "audio/mp4": "m4a",
    "audio/aac": "aac",
    "audio/amr": "amr",
    "application/pdf": "pdf",
    "application/zip": "zip"
  };

  function mediaAllowed() {
    const s = state.settings;
    if (!s) return false;
    if (s.advanced && s.advanced.waJs === false) return false;
    return !!(s.tools && s.tools.mediaDownload);
  }

  function extFromMime(mime) {
    if (!mime) return "bin";
    const base = String(mime).split(";")[0].trim().toLowerCase();
    return MIME_EXT[base] || (base.split("/")[1] || "bin").replace(/[^a-z0-9]/g, "");
  }

  function safeName(value) {
    const cleaned = String(value || "media")
      .replace(/[^a-z0-9._-]+/gi, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 120);
    return cleaned || "media";
  }

  function messageName(msg, prefix) {
    const ext = extFromMime(msg && msg.mimetype);
    const fallback = safeName(prefix + "_" + Date.now());
    const raw = msg && msg.filename ? safeName(msg.filename) : fallback;
    return /\.[a-z0-9]{2,5}$/i.test(raw) ? raw : raw + "." + ext;
  }

  function reply(data, payload) {
    if (!data || !data.id) return;
    window.postMessage(
      { source: "wae-page", type: "reply", replyTo: data.id, payload },
      "*"
    );
  }

  function isVideoNoteMessage(msg) {
    if (!msg) return false;
    if (msg.type === "ptv" || msg.subtype === "ptv" || msg.isPtv) return true;
    const media = msg.mediaData;
    if (media) {
      if (media.type === "ptv") return true;
      if (media.fullHeight === 1128 && media.fullWidth === 1128) return true;
    }
    return false;
  }

  async function resolveMessage(id) {
    const WPP = window.WPP;
    if (!WPP) return null;
    try {
      const msg = await WPP.chat.getMessageById(id);
      if (msg) return msg;
    } catch (_) {
      // Fall through to the store lookup for bare DOM ids.
    }
    const store = WPP.whatsapp && WPP.whatsapp.MsgStore;
    if (!store || typeof store.getModelsArray !== "function") return null;
    const needle = String(id);
    const models = store.getModelsArray() || [];
    for (const msg of models) {
      const mid = msg && msg.id;
      if (!mid) continue;
      const serialized = mid._serialized || String(mid);
      if (
        serialized === needle ||
        serialized.endsWith(needle) ||
        (mid.id && String(mid.id) === needle)
      ) {
        return msg;
      }
    }
    return null;
  }

  async function handleProbe(data) {
    const WPP = window.WPP;
    if (!mediaAllowed() || !WPP) {
      reply(data, { ok: false, results: [] });
      return;
    }
    const ids = Array.isArray(data.payload && data.payload.ids)
      ? data.payload.ids.slice(0, 40)
      : [];
    const results = await Promise.all(
      ids.map(async (id) => {
        try {
          const msg = await resolveMessage(id);
          return {
            id,
            key: msg && msg.id ? keyOf(msg.id) : null,
            isViewOnce: !!(msg && msg.isViewOnce),
            isVideoNote: isVideoNoteMessage(msg),
            type: (msg && msg.type) || "",
            body: (msg && msg.body) || ""
          };
        } catch (_) {
          return { id, key: null, isViewOnce: false };
        }
      })
    );
    reply(data, { ok: true, results });
  }

  async function handleDownload(data) {
    const WPP = window.WPP;
    if (!mediaAllowed() || !WPP) return;
    const id = data.payload && data.payload.id;
    if (!id) return;
    try {
      const msg = await resolveMessage(id);
      const messageKey = (msg && msg.id && keyOf(msg.id)) || id;
      const blob = await WPP.chat.downloadMedia(messageKey);
      if (!blob) throw new Error("no media returned");
      const kind =
        msg && msg.isViewOnce
          ? "viewonce"
          : isVideoNoteMessage(msg)
            ? "videonote"
            : "media";
      const prefix =
        kind === "viewonce" ? "viewonce" : kind === "videonote" ? "videonote" : "media";
      window.postMessage(
        {
          source: "wae-page",
          type: "deep-download",
          payload: {
            blob,
            name: messageName(msg, prefix),
            single: true,
            id: messageKey,
            kind
          }
        },
        "*"
      );
    } catch (err) {
      error("download", err);
      window.postMessage(
        {
          source: "wae-page",
          type: "deep-download-error",
          payload: { message: String(err && err.message ? err.message : err) }
        },
        "*"
      );
    }
  }

  async function handleMarkRead(data) {
    const WPP = window.WPP;
    if (!WPP || !WPP.chat || typeof WPP.chat.getActiveChat !== "function") {
      reply(data, { ok: false, error: "wa-js not ready" });
      return;
    }
    try {
      const chat = WPP.chat.getActiveChat();
      if (!chat || !chat.id) {
        reply(data, { ok: false, error: "no active chat" });
        return;
      }
      state.receiptBypass += 1;
      try {
        await WPP.chat.markIsRead(chat.id);
      } finally {
        setTimeout(() => {
          state.receiptBypass = Math.max(0, state.receiptBypass - 1);
        }, 1500);
      }
      reply(data, { ok: true, chat: serial(chat.id) });
    } catch (err) {
      error("markRead", err);
      reply(data, { ok: false, error: String(err && err.message ? err.message : err) });
    }
  }

  async function handleProfile(data) {
    const WPP = window.WPP;
    if (!WPP || !WPP.profile) {
      reply(data, { ok: false, error: "profile not ready" });
      return;
    }
    let name = "";
    let status = "";
    try {
      name = cleanText(WPP.profile.getMyProfileName());
    } catch (_) {
      // Name is best effort.
    }
    if (!name) {
      try {
        const me = WPP.conn && typeof WPP.conn.getMyUserWid === "function"
          ? WPP.conn.getMyUserWid()
          : null;
        const contact =
          me && WPP.whatsapp && WPP.whatsapp.ContactStore
            ? WPP.whatsapp.ContactStore.get(me)
            : null;
        if (contact) {
          name = cleanText(
            contact.formattedName || contact.name || contact.formattedShortName
          );
        }
      } catch (_) {
        // Fallback name is best effort.
      }
    }
    try {
      status = cleanText(await WPP.profile.getMyStatus());
    } catch (_) {
      // Bio is best effort.
    }
    reply(data, { ok: true, name: name || "You", status });
  }

  function handleChatBadges(data) {
    const WPP = window.WPP;
    const store = WPP.whatsapp && WPP.whatsapp.ChatStore;
    if (!store || typeof store.getModelsArray !== "function") {
      reply(data, { ok: false, chats: [] });
      return;
    }
    const chats = [];
    for (const chat of store.getModelsArray() || []) {
      const id = chat.id;
      if (!id) continue;
      const isBroadcast =
        typeof id.isBroadcast === "function" ? id.isBroadcast() : false;
      const isGroup = typeof id.isGroup === "function" ? id.isGroup() : false;
      const unread = Number(chat.unreadCount) || 0;
      let isAdmin = false;
      if (
        isGroup &&
        chat.groupMetadata &&
        chat.groupMetadata.participants &&
        typeof chat.groupMetadata.participants.iAmAdmin === "function"
      ) {
        try {
          isAdmin = chat.groupMetadata.participants.iAmAdmin();
        } catch (_) {
          isAdmin = false;
        }
      }
      const name = chat.formattedTitle || chat.name || "";
      if (!name) continue;
      chats.push({ id: serial(id), name, isBroadcast, isAdmin, isGroup, unread });
      if (chats.length >= 300) break;
    }
    reply(data, { ok: true, chats });
  }

  function reactChatIdOfRow(row) {
    if (!row) return null;
    let key;
    try {
      key = Object.keys(row).find((name) => name.startsWith("__reactFiber$"));
    } catch (_) {
      return null;
    }
    if (!key) return null;
    let fiber;
    try {
      fiber = row[key];
    } catch (_) {
      return null;
    }
    function idOf(value) {
      if (!value || !value.id) return null;
      const id = value.id;
      return (
        id._serialized ||
        (id.user && id.server ? id.user + "@" + id.server : null)
      );
    }
    for (let depth = 0; fiber && depth < 14; depth += 1, fiber = fiber.return) {
      const props = fiber.memoizedProps;
      if (props && props.chat) {
        const id = idOf(props.chat);
        if (id) return id;
      }
      if (props && props.id && props.id._serialized && (props.formattedTitle || props.name)) {
        return props.id._serialized;
      }
      const stateProps = fiber.stateNode && fiber.stateNode.props;
      if (stateProps && stateProps.chat) {
        const id = idOf(stateProps.chat);
        if (id) return id;
      }
    }
    return null;
  }

  function handleChatMeta(data) {
    handleChatBadges(data);
  }

  function handleRowIds(data) {
    const rows = [];
    for (const row of document.querySelectorAll('[data-testid="cell-frame-container"]')) {
      const span = row.querySelector("span[title]");
      const title = span ? span.getAttribute("title") : "";
      const id = reactChatIdOfRow(row);
      if (id) {
        try {
          row.setAttribute("data-wae-chat-id", id);
        } catch (_) {
          // Attribute writes can fail on detached rows.
        }
      }
      if (title || id) rows.push({ title, id });
    }
    reply(data, { ok: true, rows });
  }

  async function handleMessageInfo(data) {
    const id = data.payload && data.payload.id;
    if (!id) {
      reply(data, { ok: false });
      return;
    }
    try {
      const msg = await resolveMessage(id);
      if (!msg) {
        reply(data, { ok: false });
        return;
      }
      reply(data, {
        ok: true,
        id: keyOf(msg.id),
        type: msg.type || "",
        body: msg.body || msg.caption || "",
        isViewOnce: !!msg.isViewOnce,
        isVideoNote: isVideoNoteMessage(msg)
      });
    } catch (err) {
      error("messageInfo", err);
      reply(data, { ok: false });
    }
  }

  function handleActiveChat(data) {
    const WPP = window.WPP;
    try {
      const chat =
        WPP && WPP.chat && typeof WPP.chat.getActiveChat === "function"
          ? WPP.chat.getActiveChat()
          : null;
      if (!chat || !chat.id) {
        reply(data, { ok: false });
        return;
      }
      reply(data, {
        ok: true,
        id: serial(chat.id),
        name: chat.formattedTitle || chat.name || ""
      });
    } catch (err) {
      error("activeChat", err);
      reply(data, { ok: false });
    }
  }

  function statusMessages() {
    const WPP = window.WPP;
    const store = WPP && WPP.whatsapp && WPP.whatsapp.StatusV3Store;
    if (!store || typeof store.getModelsArray !== "function") return [];
    let models = [];
    try {
      models = store.getModelsArray() || [];
    } catch (_) {
      return [];
    }
    const jobs = [];
    for (const status of models) {
      let msgs = [];
      try {
        msgs = status.getAllMsgs
          ? status.getAllMsgs()
          : status.msgs && status.msgs.getModelsArray
            ? status.msgs.getModelsArray()
            : [];
      } catch (_) {
        msgs = [];
      }
      if (!Array.isArray(msgs)) continue;
      const author = serial(status.id) || "status";
      for (const msg of msgs) {
        if (!msg || !msg.mimetype) continue;
        if (msg.type === "chat" || msg.type === "revoked" || msg.isRevoked) continue;
        const id =
          msg.id &&
          (msg.id._serialized ||
            (typeof msg.id === "string" ? msg.id : msg.id.toString()));
        if (!id) continue;
        jobs.push({ id, author, msg });
      }
    }
    return jobs;
  }

  async function handleStatusDownload(data) {
    const WPP = window.WPP;
    if (!mediaAllowed() || !WPP) {
      reply(data, { ok: false, count: 0, error: "media download disabled" });
      return;
    }
    const jobs = statusMessages();
    reply(data, { ok: true, count: jobs.length });
    if (!jobs.length) return;

    window.postMessage(
      { source: "wae-page", type: "deep-download-start", payload: { count: jobs.length } },
      "*"
    );
    let done = 0;
    for (const job of jobs) {
      try {
        const blob = await WPP.chat.downloadMedia(job.id);
        if (!blob) continue;
        window.postMessage(
          {
            source: "wae-page",
            type: "deep-download",
            payload: {
              blob,
              name: messageName(job.msg, "status_" + safeName(job.author))
            }
          },
          "*"
        );
        done += 1;
      } catch (err) {
        error("status download", err);
      }
    }
    window.postMessage(
      { source: "wae-page", type: "deep-download-end", payload: { count: done } },
      "*"
    );
  }

  function normalizeJid(value) {
    let text = String(value || "").trim().toLowerCase();
    if (!text) return "";
    text = text.replace(/^\+/, "");
    text = text.replace(/:\d+@/, "@");
    if (!text.includes("@")) {
      if (/^\d+$/.test(text)) return text + "@s.whatsapp.net";
      return "";
    }
    return text;
  }

  function jidOf(value) {
    if (!value) return "";
    if (typeof value === "string") return normalizeJid(value);
    if (value.id && typeof value.id === "object") {
      return normalizeJid(serial(value.id));
    }
    if (value.user) return normalizeJid(serial(value));
    return "";
  }

  /*
   * Contact entries are additive on top of the global privacy switches.
   * Unknown or malformed JIDs simply return false.
   */
  const privacyJidCache = new Map();

  function privacyKeys(jid) {
    if (!jid) return [];
    if (privacyJidCache.has(jid)) return privacyJidCache.get(jid);
    const keys = [jid, jid.split("@")[0]];
    try {
      const WPP = window.WPP;
      const cache = WPP && WPP.whatsapp && WPP.whatsapp.lidPnCache;
      const factory = WPP && WPP.whatsapp && WPP.whatsapp.WidFactory;
      if (cache && factory && typeof factory.createWid === "function") {
        const wid = factory.createWid(jid);
        if (jid.endsWith("@lid") && typeof cache.getPhoneNumber === "function") {
          const pn = cache.getPhoneNumber(wid);
          if (pn) keys.push(serial(pn), String(serial(pn)).split("@")[0]);
        }
        if (
          jid.endsWith("@s.whatsapp.net") &&
          typeof cache.getCurrentLid === "function"
        ) {
          const lid = cache.getCurrentLid(wid);
          if (lid) keys.push(serial(lid), String(serial(lid)).split("@")[0]);
        }
      }
    } catch (_) {
      // LID resolution is best effort.
    }
    const unique = Array.from(new Set(keys.filter(Boolean)));
    privacyJidCache.set(jid, unique);
    if (privacyJidCache.size > 1000) {
      const oldest = privacyJidCache.keys().next().value;
      if (oldest) privacyJidCache.delete(oldest);
    }
    return unique;
  }

  function contactFlag(value, flag) {
    const jid = jidOf(value);
    if (!jid) return false;
    const map = state.contactPrivacy || {};
    for (const key of privacyKeys(jid)) {
      const entry = map[key];
      if (entry) return !!entry[flag];
    }
    return false;
  }

  function isEphemeralMessage(msg) {
    if (!msg || typeof msg !== "object") return false;
    return !!(
      msg.isEphemeral ||
      msg.ephemeralDuration ||
      msg.ephemeralExpirationTimestamp
    );
  }

  function setupAntiDisappearing(WPP) {
    const w = WPP.whatsapp || {};

    if (w.MsgModel && w.MsgModel.prototype) {
      patchFunction(
        w.MsgModel.prototype,
        "isExpired",
        () => state.blocking.antiDisappearing,
        "MsgModel.isExpired",
        false
      );
    } else {
      state.patches["MsgModel.isExpired"] = { ok: false, reason: "missing" };
    }

    if (w.ChatModel && w.ChatModel.prototype) {
      patchFunction(
        w.ChatModel.prototype,
        "removeMsg",
        (msg) => state.blocking.antiDisappearing && isEphemeralMessage(msg),
        "ChatModel.removeMsg"
      );
    } else {
      state.patches["ChatModel.removeMsg"] = { ok: false, reason: "missing" };
    }

    if (w.MsgCollection && w.MsgCollection.prototype) {
      patchFunction(
        w.MsgCollection.prototype,
        "removeFromCollection",
        (msg) => state.blocking.antiDisappearing && isEphemeralMessage(msg),
        "MsgCollection.removeFromCollection"
      );
    } else {
      state.patches["MsgCollection.removeFromCollection"] = {
        ok: false,
        reason: "missing"
      };
    }
  }

  function setupEditHistory(WPP) {
    if (state.editHistoryInstalled) return;
    if (typeof WPP.on !== "function") {
      state.patches.editHistory = { ok: false, reason: "missing WPP.on" };
      return;
    }
    try {
      WPP.on("chat.msg_edited", (event) => {
        const settings = state.settings;
        if (!settings || !settings.tools || !settings.tools.editHistory) return;
        if (settings.advanced && settings.advanced.waJs === false) return;
        const msg = event && event.msg;
        if (!msg) return;
        const body = (msg.body || msg.caption || "").trim();
        if (!body) return;
        const id = event.id || keyOf(msg.id);
        if (!id) return;
        const payload = {
          id: String(id),
          chat: serial(event.chat || msg.to),
          author: serial(msg.sender || msg.author),
          newBody: body,
          msgType: msg.type || null,
          timestamp: msg.t || null,
          at: Date.now()
        };
        state.events.push({ event: "message-edited", ...payload });
        if (state.events.length > 100) state.events.shift();
        window.postMessage(
          { source: "wae-page", type: "deep-event", event: "message-edited", payload },
          "*"
        );
        log("message-edited", payload);
      });
      state.patches.editHistory = { ok: true, mode: "event" };
      state.editHistoryInstalled = true;
    } catch (err) {
      error("editHistory", err);
      state.patches.editHistory = { ok: false, reason: "register failed" };
    }
  }

  /*
   * Some builds can send a status read receipt through markStatusRead in the
   * same module as markChatRead. It is not part of the public wa-js exports, so
   * reach it through the module that owns markChatRead and block it too.
   * This is optional: status privacy still works through sendReadStatus.
   */
  function setupStatusMarkReadGuard(WPP, w) {
    const existing = state.patches.markStatusRead;
    if (existing && existing.ok) return;
    try {
      const map = w._moduleIdMap;
      const anchor = state.originals.markChatRead || (w.functions && w.functions.markChatRead);
      const moduleId =
        map && anchor && typeof map.get === "function" ? map.get(anchor) : null;
      if (!moduleId) {
        state.patches.markStatusRead = { ok: false, reason: "module not mapped" };
        return;
      }
      const mod =
        WPP.loader && typeof WPP.loader.loadModule === "function"
          ? WPP.loader.loadModule(moduleId)
          : null;
      if (!mod || typeof mod.markStatusRead !== "function") {
        state.patches.markStatusRead = { ok: false, reason: "missing" };
        return;
      }
      patchFunction(
        mod,
        "markStatusRead",
        () => state.blocking.statusView,
        "markStatusRead"
      );
    } catch (err) {
      error("markStatusRead", err);
      state.patches.markStatusRead = { ok: false, reason: "failed" };
    }
  }

  /*
   * Read receipts on reply. WhatsApp sends the read receipt for the chat when
   * it sends your message. That call is blocked like any other receipt while
   * the ticks are hidden. This listens for the outgoing message and sends the
   * receipt explicitly through the bypass, so the ticks appear only after you
   * actually reply.
   */
  function setupReadReceiptOnReply(WPP) {
    if (state.readReceiptOnReplyInstalled) return;
    if (
      typeof WPP.on !== "function" ||
      !WPP.chat ||
      typeof WPP.chat.markIsRead !== "function"
    ) {
      state.patches.readReceiptOnReply = { ok: false, reason: "missing" };
      return;
    }
    try {
      WPP.on("chat.new_message", (msg) => {
        const settings = state.settings;
        if (!settings || !settings.privacy || !settings.privacy.readReceiptOnReply) {
          return;
        }
        if (!msg) return;
        const fromMe = !!(msg.id && msg.id.fromMe) || !!msg.fromMe;
        if (!fromMe) return;

        const chatId = serial(msg.to) || serial(msg.id && msg.id.remote);
        if (!chatId || chatId.indexOf("status@broadcast") !== -1) return;
        if (!state.blocking.readReceipts && !contactFlag(chatId, "hideSeen")) return;

        state.receiptBypass += 1;
        Promise.resolve()
          .then(() => WPP.chat.markIsRead(chatId))
          .catch((err) => error("readReceiptOnReply", err))
          .then(() => {
            setTimeout(() => {
              state.receiptBypass = Math.max(0, state.receiptBypass - 1);
            }, 1500);
          });
      });
      state.patches.readReceiptOnReply = { ok: true, mode: "event" };
      state.readReceiptOnReplyInstalled = true;
    } catch (err) {
      error("readReceiptOnReply", err);
      state.patches.readReceiptOnReply = { ok: false, reason: "register failed" };
    }
  }

  function captureStatusRevoke(status, ids) {
    if (!state.blocking.antiRevokeStatus || !status) return;
    try {
      const set = new Set(Array.from(ids || []).map((value) => String(value)));
      const all = status.msgs && typeof status.msgs[Symbol.iterator] === "function"
        ? Array.from(status.msgs)
        : [];
      const msgs = all.filter((msg) => msg && msg.id && set.has(msg.id.toString()));
      const author = serial(status.id) || "status";
      for (const msg of msgs) {
        const body = String(
          msg.body ||
          msg.caption ||
          (msg.mediaData && msg.mediaData.caption) ||
          ""
        ).trim();
        const record = {
          at: Date.now(),
          kind: "status",
          chat: "status@broadcast",
          author,
          type: "status_revoke",
          body,
          msgType: msg.type || null,
          timestamp: msg.t || null,
          id: keyOf(msg.id),
          rowId: null
        };
        state.events.push(record);
        if (state.events.length > 100) state.events.shift();
        window.postMessage(
          { source: "wae-page", type: "deep-event", event: "status-revoke", payload: record },
          "*"
        );
        log("anti-revoke-status", record);
      }
    } catch (err) {
      error("antiRevokeStatus", err);
    }
  }

  function optionalPending() {
    return OPTIONAL_PATCHES.some((label) => {
      if (state.finalOptional.has(label)) return false;
      const patch = state.patches[label];
      return !patch || !patch.ok;
    });
  }

  /*
   * Resolving a wa-js export makes it walk the whole module registry, which is
   * expensive. Once an optional patch has failed a few times the module is
   * simply not in this build; stop asking so the retry loop cannot stall the
   * page.
   */
  function noteFailedOptional() {
    let stalled = false;
    for (const label of OPTIONAL_PATCHES) {
      if (state.finalOptional.has(label)) continue;
      const patch = state.patches[label];
      if (patch && patch.ok) continue;
      const count = (state.attemptCounts[label] || 0) + 1;
      state.attemptCounts[label] = count;
      if (count >= 8) {
        state.finalOptional.add(label);
        state.patches[label] = {
          ok: false,
          reason: (patch && patch.reason) || "missing",
          final: true
        };
        stalled = true;
      }
    }
    if (stalled) {
      state.errors.push({
        label: "wa-js",
        at: Date.now(),
        message: "optional patches unavailable in this build"
      });
      if (state.errors.length > 40) state.errors.shift();
    }
  }

  function scheduleOptionalRetry() {
    if (optionalTimer || !optionalPending()) return;
    optionalTimer = setInterval(() => {
      if (!optionalPending()) {
        clearInterval(optionalTimer);
        optionalTimer = null;
        return;
      }
      applyPatches();
      noteFailedOptional();
    }, 20000);
  }

  async function autoDownloadViewOnce(WPP, key, msg) {
    let blob = null;
    let lastError = null;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      try {
        blob = await WPP.chat.downloadMedia(key);
        if (blob) break;
      } catch (err) {
        lastError = err;
      }
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
    if (!blob) throw lastError || new Error("view-once media not available");

    window.postMessage(
      {
        source: "wae-page",
        type: "deep-download",
        payload: {
          blob,
          name: messageName(msg, "viewonce"),
          single: true,
          id: key,
          kind: "viewonce",
          auto: true
        }
      },
      "*"
    );
    log("auto view-once", key);
  }

  function setupAutoViewOnce(WPP) {
    if (state.autoViewOnceInstalled) return;
    if (typeof WPP.on !== "function") {
      state.patches.autoViewOnce = { ok: false, reason: "missing WPP.on" };
      return;
    }
    try {
      WPP.on("chat.new_message", (msg) => {
        const settings = state.settings;
        if (!settings || !settings.tools) return;
        if (!settings.tools.autoDownloadViewOnce) return;
        if (settings.tools.mediaDownload === false) return;
        if (!msg || !msg.isViewOnce) return;
        if (msg.id && msg.id.fromMe) return;

        const key = keyOf(msg.id);
        if (!key || state.autoViewOnceSeen.has(key)) return;
        state.autoViewOnceSeen.add(key);
        if (state.autoViewOnceSeen.size > 500) state.autoViewOnceSeen.clear();

        autoDownloadViewOnce(WPP, key, msg).catch((err) =>
          error("autoViewOnce", err)
        );
      });
      state.patches.autoViewOnce = { ok: true, mode: "event" };
      state.autoViewOnceInstalled = true;
    } catch (err) {
      error("autoViewOnce", err);
      state.patches.autoViewOnce = { ok: false, reason: "register failed" };
    }
  }

  function presenceAliases(value) {
    const main = serial(value);
    if (!main) return [];
    const keys = [main];
    try {
      const WPP = window.WPP;
      const cache = WPP && WPP.whatsapp && WPP.whatsapp.lidPnCache;
      const factory = WPP && WPP.whatsapp && WPP.whatsapp.WidFactory;
      if (cache && factory && typeof factory.createWid === "function") {
        const wid = factory.createWid(main);
        if (main.endsWith("@lid") && typeof cache.getPhoneNumber === "function") {
          const pn = cache.getPhoneNumber(wid);
          if (pn) keys.push(serial(pn));
        }
        if (
          main.endsWith("@s.whatsapp.net") &&
          typeof cache.getCurrentLid === "function"
        ) {
          const lid = cache.getCurrentLid(wid);
          if (lid) keys.push(serial(lid));
        }
      }
    } catch (_) {
      // Alias resolution is best effort.
    }
    return Array.from(new Set(keys.filter(Boolean)));
  }

  function setupPresence(WPP) {
    if (state.presenceInstalled) return;
    if (typeof WPP.on !== "function") {
      state.patches.presence = { ok: false, reason: "missing WPP.on" };
      return;
    }
    try {
      WPP.on("chat.presence_change", (event) => {
        if (!event) return;
        const payload = {
          id: serial(event.id),
          aliases: presenceAliases(event.id),
          isOnline: !!event.isOnline,
          isGroup: !!event.isGroup,
          isUser: !!event.isUser,
          shortName: event.shortName || "",
          state: event.state || "",
          t: event.t || null,
          isContact: event.isContact !== false,
          participants: Array.isArray(event.participants)
            ? event.participants.slice(0, 20).map((p) => ({
                id: serial(p.id),
                state: p.state || "",
                shortName: p.shortName || ""
              }))
            : []
        };
        window.postMessage(
          { source: "wae-page", type: "deep-event", event: "presence", payload },
          "*"
        );
      });
      state.patches.presence = { ok: true, mode: "event" };
      state.presenceInstalled = true;
    } catch (err) {
      error("presence", err);
      state.patches.presence = { ok: false, reason: "register failed" };
    }
  }

  function setupDeliveryGuard(WPP) {
    if (state.deliveryGuardInstalled) return;
    if (!WPP.loader || typeof WPP.loader.loadModule !== "function") {
      state.patches.deliveryReceipt = { ok: false, reason: "no loader" };
      return;
    }
    try {
      const mod = WPP.loader.loadModule("WAWebSendDeliveryReceiptJob");
      if (!mod || typeof mod.sendDeliveryReceiptsAfterDecryption !== "function") {
        state.patches.deliveryReceipt = { ok: false, reason: "missing" };
        return;
      }
      patchFunction(
        mod,
        "sendDeliveryReceiptsAfterDecryption",
        () => state.blocking.hideDelivered,
        "deliveryReceipt"
      );
      state.deliveryGuardInstalled = true;
    } catch (err) {
      error("deliveryReceipt", err);
      state.patches.deliveryReceipt = { ok: false, reason: "failed" };
    }
  }

  function applyLimits(WPP) {
    const tools = (state.settings && state.settings.tools) || {};

    if (!WPP.conn || typeof WPP.conn.setLimit !== "function") {
      state.patches.forwardLimit = { ok: false, reason: "missing setLimit" };
    } else {
      try {
        const constants = WPP.whatsapp && WPP.whatsapp.ServerPropsConstants;
        if (state.originalMaxShare == null) {
          state.originalMaxShare =
            (constants && Number(constants.MULTICAST_LIMIT_GLOBAL)) || 5;
        }
        const value = tools.removeForwardLimit ? 999 : state.originalMaxShare;
        WPP.conn.setLimit("maxShare", value);
        state.patches.forwardLimit = {
          ok: true,
          mode: tools.removeForwardLimit ? "unlimited" : "default"
        };
      } catch (err) {
        error("forwardLimit", err);
        state.patches.forwardLimit = { ok: false, reason: "failed" };
      }
    }

    try {
      const pin =
        WPP.loader && typeof WPP.loader.loadModule === "function"
          ? WPP.loader.loadModule("WAWebPinChatLimits")
          : null;
      if (!pin) {
        state.patches.pinLimit = { ok: false, reason: "missing" };
        return;
      }
      if (state.originalPinLimit == null) {
        state.originalPinLimit = Number(pin.MAX_PINNED_CHATS) || 3;
      }
      if (state.originalPinPremium == null) {
        state.originalPinPremium = Number(pin.MAX_PINNED_CHATS_PREMIUM) || 20;
      }
      const value = tools.removePinLimit ? 999 : state.originalPinLimit;
      const premium = tools.removePinLimit ? 999 : state.originalPinPremium;
      pin.MAX_PINNED_CHATS = value;
      pin.MAX_PINNED_CHATS_PREMIUM = premium;
      state.patches.pinLimit = {
        ok: true,
        mode: tools.removePinLimit ? "unlimited" : "default",
        value
      };
    } catch (err) {
      error("pinLimit", err);
      state.patches.pinLimit = { ok: false, reason: "failed" };
    }
  }

  async function handleReact(data) {
    const WPP = window.WPP;
    const payload = data.payload || {};
    const id = payload.id;
    const emoji = payload.emoji || "❤️";
    if (!WPP || !WPP.chat || !id) {
      reply(data, { ok: false, error: "missing message" });
      return;
    }
    try {
      const msg = await resolveMessage(id);
      const key = (msg && msg.id && keyOf(msg.id)) || String(id);
      await WPP.chat.sendReactionToMessage(key, emoji);
      reply(data, { ok: true, id: key, emoji });
    } catch (err) {
      error("react", err);
      reply(data, { ok: false, error: String(err && err.message ? err.message : err) });
    }
  }

  function setupAckToast(WPP) {
    if (state.ackInstalled) return;
    if (typeof WPP.on !== "function") {
      state.patches.ackView = { ok: false, reason: "missing WPP.on" };
      return;
    }
    try {
      WPP.on("chat.msg_ack_change", (event) => {
        if (!event) return;
        const ack = Number(event.ack);
        if (!(ack >= 3)) return;
        const ids = Array.isArray(event.ids) ? event.ids : [];
        const fromMe = ids.some(
          (id) => id && (id.fromMe || (id.id && id.id.fromMe))
        );
        if (!fromMe) return;

        const sender = serial(event.sender);
        let senderName = "";
        try {
          const contact =
            WPP.whatsapp &&
            WPP.whatsapp.ContactStore &&
            typeof WPP.whatsapp.ContactStore.get === "function"
              ? WPP.whatsapp.ContactStore.get(event.sender)
              : null;
          if (contact) {
            senderName =
              contact.formattedShortName ||
              contact.name ||
              contact.pushname ||
              "";
          }
        } catch (_) {
          // The contact store is best effort.
        }

        window.postMessage(
          {
            source: "wae-page",
            type: "deep-event",
            event: "ack",
            payload: {
              ack,
              chat: serial(event.chat),
              sender,
              senderName,
              at: Date.now()
            }
          },
          "*"
        );
      });
      state.patches.ackView = { ok: true, mode: "event" };
      state.ackInstalled = true;
    } catch (err) {
      error("ackView", err);
      state.patches.ackView = { ok: false, reason: "register failed" };
    }
  }

  function applyPatches() {
    const WPP = window.WPP;
    if (!WPP || !WPP.whatsapp) return false;

    if (!state.ready) {
      state.ready = true;
      state.waVersion = WPP.version || (WPP.loader && WPP.loader.version) || null;
      log("wa-js ready", state.waVersion);
    }

    const w = WPP.whatsapp;
    state.blocking = computeBlocking(state.settings);

    const functions = w.functions || {};
    patchModuleExport(
      functions.markChatRead,
      (chat) => {
        if (state.receiptBypass > 0) return false;
        return state.blocking.readReceipts || contactFlag(chat, "hideSeen");
      },
      "markChatRead"
    );

    let markPlayed = null;
    if (!state.finalOptional.has("markPlayed")) {
      markPlayed = functions.markPlayed;
      if (
        typeof markPlayed !== "function" &&
        WPP.loader &&
        typeof WPP.loader.loadModule === "function"
      ) {
        try {
          WPP.loader.loadModule("WAWebMarkPlayedMsgAction");
        } catch (_) {
          // The module id can differ between builds. The slow retry will catch it.
        }
        markPlayed = w.functions && w.functions.markPlayed;
      }
      patchModuleExport(
        markPlayed,
        (msg) => playedReceiptBlocked(msg),
        "markPlayed"
      );
    }

    const statusLabels = [
      "StatusV3Model.sendReadStatus",
      "StatusV3Model.revokeMsgs",
      "StatusV3Model.handleReadStatus"
    ];
    const statusDone = statusLabels.every((label) =>
      state.finalOptional.has(label)
    );
    if (!statusDone && w.StatusV3Model && w.StatusV3Model.prototype) {
      // Only block the outgoing receipt. handleReadStatus processes incoming
      // read state, so patching it would break the "viewed by" list.
      patchFunction(
        w.StatusV3Model.prototype,
        "sendReadStatus",
        function statusViewBlocked() {
          return (
            state.blocking.statusView ||
            contactFlag(this && this.id, "hideStatusView")
          );
        },
        "StatusV3Model.sendReadStatus"
      );
      patchFunction(
        w.StatusV3Model.prototype,
        "revokeMsgs",
        function statusRevokeCapture(ids) {
          captureStatusRevoke(this, ids);
          return false;
        },
        "StatusV3Model.revokeMsgs"
      );
      patchFunction(
        w.StatusV3Model.prototype,
        "handleReadStatus",
        function statusReadCapture(reader) {
          if (!state.blocking.toastViewedStatus) return false;
          try {
            const WPP = window.WPP;
            const me =
              WPP && WPP.conn && typeof WPP.conn.getMyUserWid === "function"
                ? WPP.conn.getMyUserWid()
                : null;
            const my = serial(me);
            const owner = serial(this && this.id);
            if (!my || !owner || my !== owner) return false;
            const readerId = serial(reader);
            let readerName = "";
            try {
              const contact = WPP.whatsapp.ContactStore.get(reader);
              if (contact) {
                readerName =
                  contact.formattedShortName ||
                  contact.name ||
                  contact.pushname ||
                  "";
              }
            } catch (_) {
              // Reader name is best effort.
            }
            window.postMessage(
              {
                source: "wae-page",
                type: "deep-event",
                event: "status-view",
                payload: { reader: readerId, readerName, at: Date.now() }
              },
              "*"
            );
          } catch (err) {
            error("statusView", err);
          }
          return false;
        },
        "StatusV3Model.handleReadStatus"
      );
    } else {
      state.patches["StatusV3Model.sendReadStatus"] = { ok: false, reason: "missing" };
    }
    if (!state.finalOptional.has("markStatusRead")) {
      setupStatusMarkReadGuard(WPP, w);
    }

    if (w.ChatPresence) {
      patchFunction(
        w.ChatPresence,
        "markComposing",
        (chat) => state.blocking.typing || contactFlag(chat, "hideTyping"),
        "ChatPresence.markComposing"
      );
      patchFunction(
        w.ChatPresence,
        "markRecording",
        (chat) => state.blocking.typing || contactFlag(chat, "hideRecording"),
        "ChatPresence.markRecording"
      );
      patchFunction(
        w.ChatPresence,
        "sendPresenceAvailable",
        () => state.blocking.presenceFreeze,
        "ChatPresence.sendPresenceAvailable"
      );
      patchFunction(
        w.ChatPresence,
        "sendPresenceUnavailable",
        () => state.blocking.presenceFreeze || state.blocking.alwaysOnline,
        "ChatPresence.sendPresenceUnavailable"
      );
    } else {
      for (const name of [
        "ChatPresence.markComposing",
        "ChatPresence.markRecording",
        "ChatPresence.sendPresenceAvailable",
        "ChatPresence.sendPresenceUnavailable"
      ]) {
        state.patches[name] = { ok: false, reason: "missing" };
      }
    }

    setupAntiRevoke(WPP);
    setupEditHistory(WPP);
    setupAntiDisappearing(WPP);
    setupReadReceiptOnReply(WPP);
    setupAutoViewOnce(WPP);
    setupPresence(WPP);
    setupAckToast(WPP);
    setupDeliveryGuard(WPP);
    applyLimits(WPP);
    setupAlwaysOnline();

    if (state.blocking.alwaysOnline) callAvailable();

    // Ask for settings only if the content script has not sent them yet.
    // Posting on every apply would loop with the content script reply.
    if (!state.settings) {
      window.postMessage({ source: "wae-page", type: "deep-hello" }, "*");
    }

    const required = [
      "markChatRead",
      "StatusV3Model.sendReadStatus",
      "ChatPresence.markComposing",
      "ChatPresence.markRecording",
      "ChatPresence.sendPresenceAvailable",
      "ChatPresence.sendPresenceUnavailable",
      "antiRevoke",
      "editHistory",
      "ChatModel.removeMsg",
      "MsgCollection.removeFromCollection"
    ];
    state.complete = required.every(
      (label) => state.patches[label] && state.patches[label].ok
    );
    if (state.complete) scheduleOptionalRetry();
    return state.complete;
  }

  function start() {
    if (applyPatches()) {
      if (retryTimer) clearInterval(retryTimer);
      return;
    }
    if (retryTimer) return;
    const started = Date.now();
    retryTimer = setInterval(() => {
      if (applyPatches()) {
        clearInterval(retryTimer);
        retryTimer = null;
      } else if (Date.now() - started > 30000) {
        // Modules such as MsgModel may only load after the chat list appears.
        // Keep a slow retry so the remaining patches apply when they appear.
        clearInterval(retryTimer);
        state.errors.push({
          label: "wa-js",
          message: "some patches missing, retrying slowly"
        });
        retryTimer = setInterval(() => {
          if (applyPatches()) {
            clearInterval(retryTimer);
            retryTimer = null;
          }
        }, 30000);
      }
    }, 1000);
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.source !== "wae-content") return;
    if (data.type === "deep-settings") {
      state.settings = data.payload;
      state.blocking = computeBlocking(state.settings);
      if (state.ready) applyPatches();
      else start();
    } else if (data.type === "deep-probe") {
      handleProbe(data);
    } else if (data.type === "deep-download") {
      handleDownload(data);
    } else if (data.type === "deep-mark-read") {
      handleMarkRead(data);
    } else if (data.type === "deep-react") {
      handleReact(data);
    } else if (data.type === "deep-message-info") {
      handleMessageInfo(data);
    } else if (data.type === "deep-active-chat") {
      handleActiveChat(data);
    } else if (data.type === "deep-profile") {
      handleProfile(data);
    } else if (data.type === "deep-chat-badges") {
      handleChatBadges(data);
    } else if (data.type === "deep-chat-meta") {
      handleChatMeta(data);
    } else if (data.type === "deep-row-ids") {
      handleRowIds(data);
    } else if (data.type === "deep-contact-privacy") {
      state.contactPrivacy = data.payload || {};
    } else if (data.type === "deep-status") {
      reply(
        data,
        window.__WAE_DEEP
          ? window.__WAE_DEEP.status()
          : { ready: false, complete: false, reason: "deep not loaded" }
      );
    }
  });

  window.__WAE_DEEP = {
    state,
    status() {
      return {
        ready: state.ready,
        complete: state.complete,
        waVersion: state.waVersion,
        blocking: state.blocking,
        contacts: Object.keys(state.contactPrivacy || {}).length,
        unsupported: Array.from(state.finalOptional),
        patches: state.patches,
        errors: state.errors.slice(-10),
        events: state.events.slice(-5)
      };
    },
    apply: applyPatches
  };

  window.postMessage({ source: "wae-page", type: "deep-hello" }, "*");
  start();
})();
