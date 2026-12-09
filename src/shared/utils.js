/*
 * Small DOM and crypto helpers shared by content scripts and extension pages.
 * No build step: plain classic script, attached to the WAE namespace.
 */
(function () {
  "use strict";

  const WAE = (globalThis.WAE = globalThis.WAE || {});

  WAE.state = WAE.state || {
    settings: null,
    features: [],
    diagnostics: [],
    bridge: { ready: false, modules: 0, deep: null, error: null }
  };

  WAE.log = function log(...args) {
    if (!WAE.state.settings || !WAE.state.settings.advanced.debug) return;
    console.debug("[WaEnhancer]", ...args);
  };

  WAE.warn = function warn(...args) {
    console.warn("[WaEnhancer]", ...args);
  };

  WAE.registerFeature = function registerFeature(feature) {
    WAE.state.features.push(feature);
    return feature;
  };

  WAE.record = function record(name, status, detail) {
    WAE.state.diagnostics.push({
      name,
      status,
      detail: detail || "",
      at: Date.now()
    });
    if (WAE.state.diagnostics.length > 200) WAE.state.diagnostics.shift();
  };

  WAE.qs = function qs(selector, root) {
    return (root || document).querySelector(selector);
  };

  WAE.qsa = function qsa(selector, root) {
    return Array.from((root || document).querySelectorAll(selector));
  };

  WAE.make = function make(tag, attrs, children) {
    const el = document.createElement(tag);
    if (attrs) {
      for (const [key, value] of Object.entries(attrs)) {
        if (value === null || value === undefined) continue;
        if (key === "text") el.textContent = value;
        else if (key === "html") el.innerHTML = value;
        else if (key === "class") el.className = value;
        else if (key === "style") el.setAttribute("style", value);
        else if (key.startsWith("on") && typeof value === "function") {
          el.addEventListener(key.slice(2), value);
        } else el.setAttribute(key, value);
      }
    }
    if (children) {
      for (const child of [].concat(children)) {
        if (child) el.appendChild(child);
      }
    }
    return el;
  };

  WAE.injectStyle = function injectStyle(id, css, root) {
    const target = root || document.head || document.documentElement;
    let el = document.getElementById(id);
    if (!el) {
      el = document.createElement("style");
      el.id = id;
      target.appendChild(el);
    }
    el.textContent = css;
    return el;
  };

  WAE.removeNode = function removeNode(id) {
    const el = document.getElementById(id);
    if (el) el.remove();
  };

  WAE.debounce = function debounce(fn, wait) {
    let timer = null;
    return function debounced(...args) {
      clearTimeout(timer);
      timer = setTimeout(() => fn.apply(this, args), wait);
    };
  };

  WAE.observe = function observe(target, callback, options) {
    const observer = new MutationObserver(callback);
    observer.observe(target, options || { childList: true, subtree: true });
    return observer;
  };

  WAE.randomHex = function randomHex(bytes) {
    const buf = new Uint8Array(bytes || 16);
    crypto.getRandomValues(buf);
    return Array.from(buf, (b) => b.toString(16).padStart(2, "0")).join("");
  };

  WAE.sha256Hex = async function sha256Hex(text) {
    const data = new TextEncoder().encode(text);
    const digest = await crypto.subtle.digest("SHA-256", data);
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  };

  WAE.clamp = function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  };

  /*
   * Normalise a phone number or JID to a storage key. Phone numbers become
   * number@s.whatsapp.net, device suffixes are stripped, groups and LIDs pass
   * through unchanged.
   */
  WAE.normalizeJid = function normalizeJid(value) {
    let text = String(value || "").trim().toLowerCase();
    if (!text) return "";
    text = text.replace(/^\+/, "");
    text = text.replace(/:\d+@/, "@");
    if (!text.includes("@")) {
      if (/^\d+$/.test(text)) return text + "@s.whatsapp.net";
      return "";
    }
    return text;
  };

  WAE.isEditable = function isEditable(el) {
    if (!el) return false;
    const tag = el.tagName ? el.tagName.toLowerCase() : "";
    return tag === "input" || tag === "textarea" || el.isContentEditable;
  };

  /*
   * Toast lifetimes are token based. Showing the toast and scheduling its hide
   * happen in the same animation frame, because WhatsApp Web can block the main
   * thread for seconds (the wa-js module scan does). A frame that lands after
   * the hide timer already fired used to set opacity back to 1 with no timer
   * left, leaving the toast on screen until the next toast.
   */
  WAE.toast = function toast(message) {
    let host = document.getElementById("wae-toast");
    if (!host) {
      host = document.createElement("div");
      host.id = "wae-toast";
      host.style.cssText =
        "position:fixed;left:50%;bottom:84px;transform:translateX(-50%);z-index:2147483647;" +
        "background:#111b21;color:#e9edef;border:1px solid #2a3942;border-radius:8px;" +
        "padding:10px 14px;font:13px/1.4 system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.4);" +
        "opacity:0;transition:opacity .15s ease;pointer-events:none;max-width:70vw;";
      document.body.appendChild(host);
    }
    host.textContent = message;
    const token = (host._waeToken = (host._waeToken || 0) + 1);
    if (host._waeFrame) cancelAnimationFrame(host._waeFrame);
    clearTimeout(host._waeTimer);
    host._waeFrame = requestAnimationFrame(() => {
      host._waeFrame = 0;
      if (host._waeToken !== token) return;
      host.style.opacity = "1";
      host._waeTimer = setTimeout(() => {
        if (host._waeToken !== token) return;
        host.style.opacity = "0";
      }, 1800);
    });
  };

  /*
   * Chat rows do not expose a chat id in the DOM. The React fiber on the row
   * still carries the chat model, so walk up a bounded number of parents and
   * pick the first props.chat id. Returns null when the internals change.
   */
  WAE.chatIdOf = function chatIdOf(row) {
    if (!row || !(row instanceof Element)) return null;
    try {
      const direct = row.getAttribute("data-wae-chat-id");
      if (direct) return direct;
    } catch (_) {
      // Fall through to the fiber and row map.
    }
    let key = null;
    try {
      key = Object.keys(row).find((name) => name.startsWith("__reactFiber$"));
    } catch (_) {
      key = null;
    }
    let fiber = null;
    if (key) {
      try {
        fiber = row[key];
      } catch (_) {
        fiber = null;
      }
    }
    function idOf(value) {
      if (!value || !value.id) return null;
      const id = value.id;
      return (
        id._serialized ||
        (id.user && id.server ? id.user + "@" + id.server : null)
      );
    }
    for (; fiber; fiber = fiber.return) {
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
    try {
      const span = row.querySelector("span[title]");
      const title = span ? span.getAttribute("title") : "";
      const mapped = title && WAE.rowIdMap ? WAE.rowIdMap[title] : null;
      if (mapped) return mapped;
    } catch (_) {
      // The row can disappear while it is being read.
    }
    return null;
  };

  WAE.sendToPage = function sendToPage(type, payload) {
    window.postMessage({ source: "wae-content", type, payload }, "*");
  };

  WAE.askPage = function askPage(type, payload, timeoutMs) {
    return new Promise((resolve) => {
      const id = WAE.randomHex(6);
      const timer = setTimeout(() => {
        window.removeEventListener("message", onMessage);
        resolve(null);
      }, timeoutMs || 1200);
      function onMessage(event) {
        const data = event.data;
        if (!data || data.source !== "wae-page" || data.replyTo !== id) return;
        clearTimeout(timer);
        window.removeEventListener("message", onMessage);
        resolve(data.payload);
      }
      window.addEventListener("message", onMessage);
      window.postMessage({ source: "wae-content", type, payload, id }, "*");
    });
  };
})();
