/*
 * Presence indicators for the chat list. wa-js emits chat.presence_change for
 * contacts whose presence is subscribed. The row has no chat id in the DOM, so
 * the display name from the presence event is matched against the row title.
 */
(function () {
  "use strict";

  const WAE = (globalThis.WAE = globalThis.WAE || {});
  const DOT = "wae-online-dot";
  const TEXT = "wae-online-text";

  let settingsRef = null;
  const online = new Map();

  function normalize(value) {
    return String(value || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "");
  }

  function onlineFor(name) {
    const needle = normalize(name);
    if (needle.length < 3) return null;
    for (const entry of online.values()) {
      const candidate = normalize(entry.name);
      if (candidate.length < 3) continue;
      if (candidate.includes(needle) || needle.includes(candidate)) return entry;
    }
    return null;
  }

  function nameSpan(row) {
    return row.querySelector("span[title]");
  }

  function applyRow(row) {
    const appearance = (settingsRef && settingsRef.appearance) || {};
    const span = nameSpan(row);
    const name = span ? span.getAttribute("title") : "";
    const id = WAE.chatIdOf ? WAE.chatIdOf(row) : null;
    const entry =
      (id && online.get(String(id))) || (name ? onlineFor(name) : null);

    const dot = row.querySelector("." + DOT);
    if (entry && appearance.onlineDot) {
      if (!dot && span && span.parentElement) {
        const node = document.createElement("span");
        node.className = DOT;
        node.title = "Online";
        span.parentElement.insertBefore(node, span);
      }
    } else if (dot) {
      dot.remove();
    }

    const text = row.querySelector("." + TEXT);
    if (entry && appearance.onlineText) {
      if (!text && span && span.parentElement) {
        const node = document.createElement("span");
        node.className = TEXT;
        node.textContent = "online";
        span.parentElement.insertBefore(node, span.nextSibling);
      }
    } else if (text) {
      text.remove();
    }
  }

  function applyAll() {
    if (!settingsRef) return;
    for (const row of WAE.qsa('[data-testid="cell-frame-container"]')) {
      try {
        applyRow(row);
      } catch (_) {
        // A row can vanish while it is being updated.
      }
    }
  }

  function handle(payload) {
    if (!payload || !payload.id) return;
    const appearance = (settingsRef && settingsRef.appearance) || {};
    if (!appearance.onlineDot && !appearance.onlineText && !appearance.onlineToast) {
      return;
    }
    const id = String(payload.id);
    const aliases =
      Array.isArray(payload.aliases) && payload.aliases.length
        ? payload.aliases.map(String)
        : [id];
    const onlineNow = !!payload.isOnline && payload.isUser !== false && !payload.isGroup;
    const was = aliases.some((alias) => online.has(alias)) || online.has(id);
    if (onlineNow) {
      const entry = { name: payload.shortName || "", at: Date.now() };
      for (const alias of aliases) online.set(alias, entry);
      if (online.size > 500) {
        const oldest = online.keys().next().value;
        if (oldest) online.delete(oldest);
      }
      if (!was && appearance.onlineToast && payload.isContact) {
        WAE.toast((payload.shortName || "A contact") + " is online");
      }
    } else {
      for (const alias of aliases) online.delete(alias);
      online.delete(id);
    }
    applyAll();
  }

  function ensureStyle() {
    WAE.injectStyle(
      "wae-presence-style",
      `
.${DOT} {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #00a884;
  display: inline-block;
  flex: 0 0 auto;
  margin-right: 5px;
  box-shadow: 0 0 0 1px #111b21;
}
.${TEXT} {
  color: #00a884;
  font-size: 10px;
  margin-left: 5px;
  white-space: nowrap;
}
`
    );
  }

  WAE.presence = { handle, applyAll };

  WAE.registerFeature({
    name: "Presence",
    init(settings) {
      settingsRef = settings;
      ensureStyle();
      applyAll();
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
