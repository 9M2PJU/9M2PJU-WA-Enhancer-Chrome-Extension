/*
 * Double-click a message to react. The deep layer resolves the DOM row id to a
 * full message key and calls WPP.chat.sendReactionToMessage.
 */
(function () {
  "use strict";

  const WAE = (globalThis.WAE = globalThis.WAE || {});
  let settingsRef = null;

  function onDoubleClick(event) {
    const settings = settingsRef;
    if (!settings || !settings.tools || !settings.tools.doubleClickReact) return;
    if (event.defaultPrevented || event.button !== 0) return;

    const target = event.target;
    if (!(target instanceof Element)) return;
    if (
      target.closest(
        'button, a, input, textarea, select, video, audio, [contenteditable="true"]'
      )
    ) {
      return;
    }

    const row = target.closest("#main [data-id]");
    if (!row) return;
    const id = row.getAttribute("data-id");
    if (!id) return;

    event.preventDefault();
    event.stopPropagation();

    const emoji = String(settings.tools.doubleClickEmoji || "❤️").trim() || "❤️";
    WAE.askPage("deep-react", { id, emoji }, 3000).then((result) => {
      WAE.toast(result && result.ok ? "Reacted " + emoji : "Could not react");
    });
  }

  WAE.registerFeature({
    name: "DoubleClickReact",
    init(settings) {
      settingsRef = settings;
      document.addEventListener("dblclick", onDoubleClick, true);
    },
    update(settings) {
      settingsRef = settings;
    },
    tick() {}
  });
})();
