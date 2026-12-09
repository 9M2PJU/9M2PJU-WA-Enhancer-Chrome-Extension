/*
 * Translate the current selection by opening Google Translate in a new tab.
 * A later iteration can translate inline through the bridge, but opening a tab
 * is reliable, private and needs no extra permission.
 */
(function () {
  "use strict";

  const WAE = (globalThis.WAE = globalThis.WAE || {});

  function targetLanguage() {
    const tools = (WAE.state.settings && WAE.state.settings.tools) || {};
    return tools.translateTarget || "en";
  }

  function translateText(text) {
    const value = (text || "").trim();
    if (!value) {
      WAE.toast("Select some text first.");
      return false;
    }
    const url =
      "https://translate.google.com/?sl=auto&tl=" +
      encodeURIComponent(targetLanguage()) +
      "&text=" +
      encodeURIComponent(value.slice(0, 5000)) +
      "&op=translate";
    window.open(url, "_blank", "noopener,noreferrer");
    WAE.record("translate", "ok", value.length + " chars");
    return true;
  }

  function translateSelection() {
    const text = WAE.copy ? WAE.copy.selectionText() : "";
    return translateText(text);
  }

  WAE.translate = { translateText, translateSelection };

  WAE.registerFeature({
    name: "Translate",
    init() {},
    update() {},
    tick() {}
  });
})();
