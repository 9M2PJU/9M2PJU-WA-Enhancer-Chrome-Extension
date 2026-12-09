/*
 * MAIN world bridge. Runs in the page context before WhatsApp Web boots and
 * keeps a cheap watch for wa-js, which the service worker injects on demand
 * after login. It also answers the diagnostics probe from the content script.
 *
 * Nothing here talks to the network. It only reads globals that WhatsApp Web
 * already loaded.
 *
 * Loaded from manifest with "world": "MAIN" at document_start.
 */
(function () {
  "use strict";

  if (window.__WAE) return;

  const state = {
    version: "0.1.0",
    startedAt: Date.now(),
    ready: false,
    chunkNames: [],
    moduleCount: 0,
    require: null,
    waJs: false,
    deep: null,
    error: null
  };

  const listeners = new Set();

  function notify() {
    for (const fn of listeners) {
      try {
        fn(state);
      } catch (err) {
        console.warn("[WaEnhancer] bridge listener failed", err);
      }
    }
  }

  function isWebpackChunk(value) {
    return (
      Array.isArray(value) &&
      value.length >= 2 &&
      value[1] &&
      typeof value[1] === "object"
    );
  }

  function takeChunk(chunk, name) {
    if (!isWebpackChunk(chunk)) return;
    if (!state.chunkNames.includes(name)) state.chunkNames.push(name);
    const modules = chunk[1];
    const keys = Object.keys(modules);
    state.moduleCount = Math.max(state.moduleCount, keys.length);
    if (typeof chunk[2] === "function" && !state.require) state.require = chunk[2];
    if (!state.ready && keys.length > 0) {
      state.ready = true;
      notify();
    }
  }

  function hookChunkArray(name, array) {
    if (!array || array.__waeHooked) return;
    try {
      Object.defineProperty(array, "__waeHooked", {
        value: true,
        enumerable: false,
        configurable: false
      });
    } catch (_) {
      array.__waeHooked = true;
    }

    // Process chunks already queued before we attached.
    for (const chunk of array) takeChunk(chunk, name);

    const originalPush = array.push;
    array.push = function patchedPush(...args) {
      try {
        for (const arg of args) takeChunk(arg, name);
      } catch (err) {
        state.error = String(err && err.message ? err.message : err);
      }
      return originalPush.apply(this, args);
    };
  }

  function scan() {
    for (const key of Object.keys(window)) {
      if (!/^webpackChunk/.test(key)) continue;
      const value = window[key];
      if (Array.isArray(value)) hookChunkArray(key, value);
    }
    if (window.WPP) state.waJs = true;
  }

  scan();
  const poll = setInterval(scan, 250);
  setTimeout(() => clearInterval(poll), 20000);

  /*
   * wa-js is injected on demand after login, which can be hours after this
   * script ran. Keep a cheap check so the diagnostics do not report it missing.
   */
  const lateWaJs = setInterval(() => {
    if (window.WPP) {
      state.waJs = true;
      clearInterval(lateWaJs);
    }
  }, 2000);
  setTimeout(() => clearInterval(lateWaJs), 6 * 60 * 60 * 1000);

  window.__WAE = {
    state,
    version: state.version,
    onReady(callback) {
      if (state.ready) callback(state);
      else listeners.add(callback);
      return () => listeners.delete(callback);
    },
    diag() {
      return {
        ready: state.ready,
        chunks: state.chunkNames.slice(),
        modules: state.moduleCount,
        waJs: state.waJs,
        deep: window.__WAE_DEEP ? window.__WAE_DEEP.status() : null,
        error: state.error,
        uptimeMs: Date.now() - state.startedAt
      };
    }
  };

  /*
   * Content script to page protocol. Request and response are correlated with
   * an id so multiple in-flight calls do not collide.
   */
  window.addEventListener("message", function onMessage(event) {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.source !== "wae-content") return;

    let payload = null;
    try {
      switch (data.type) {
        case "ping":
          payload = { ok: true, version: state.version };
          break;
        case "diag":
          payload = window.__WAE.diag();
          break;
        case "wa-js":
          payload = {
            present: !!window.WPP,
            ready: !!(window.WPP && window.WPP.isReady),
            api: window.WPP ? Object.keys(window.WPP).sort() : []
          };
          break;
        case "webpack-keys":
          payload = state.chunkNames.slice();
          break;
        default:
          // Another MAIN world script (deep.js) owns this request. Do not
          // reply, or the first reply would race and win in askPage().
          return;
      }
    } catch (err) {
      payload = { ok: false, error: String(err && err.message ? err.message : err) };
    }

    if (data.id) {
      window.postMessage(
        { source: "wae-page", type: "reply", replyTo: data.id, payload },
        "*"
      );
    }
  });

  window.postMessage(
    { source: "wae-page", type: "hello", payload: { version: state.version } },
    "*"
  );
})();
