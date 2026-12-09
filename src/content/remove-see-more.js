/*
 * Auto-expand long messages by clicking the WhatsApp Read more control. This
 * removes the need to press it manually.
 */
(function () {
  "use strict";

  const WAE = (globalThis.WAE = globalThis.WAE || {});
  const TEXT =
    /^(read more|see more|baca lagi|baca selengkapnya|selengkapnya|ver mais|leer m\u00e1s|lire la suite)$/i;

  let settingsRef = null;

  function enabled() {
    return !!(settingsRef && settingsRef.appearance && settingsRef.appearance.removeSeeMore);
  }

  function run() {
    if (!enabled()) return;
    for (const node of WAE.qsa("#main button, #main [role='button']")) {
      const text = (node.textContent || "").replace(/\s+/g, " ").trim();
      if (!TEXT.test(text)) continue;
      if (node.getAttribute("data-wae-expanded") === "1") continue;
      node.setAttribute("data-wae-expanded", "1");
      try {
        node.click();
      } catch (_) {
        // The control can disappear between the check and the click.
      }
    }
  }

  WAE.registerFeature({
    name: "RemoveSeeMore",
    init(settings) {
      settingsRef = settings;
      run();
    },
    update(settings) {
      settingsRef = settings;
      run();
    },
    tick() {
      run();
    }
  });
})();
