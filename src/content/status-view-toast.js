/*
 * Toast when someone views your status. The deep layer emits status-view only
 * for reads on your own status model.
 */
(function () {
  "use strict";

  const WAE = (globalThis.WAE = globalThis.WAE || {});
  let settingsRef = null;
  let last = 0;

  function enabled() {
    return !!(settingsRef && settingsRef.tools && settingsRef.tools.toastViewedStatus);
  }

  function handle(payload) {
    if (!enabled() || !payload) return;
    const now = Date.now();
    if (now - last < 2000) return;
    last = now;
    WAE.toast(
      payload.readerName
        ? "Status viewed by " + payload.readerName
        : "Your status was viewed"
    );
  }

  WAE.statusViewToast = { handle };

  WAE.registerFeature({
    name: "StatusViewToast",
    init(settings) {
      settingsRef = settings;
    },
    update(settings) {
      settingsRef = settings;
    },
    tick() {}
  });
})();
