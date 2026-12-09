/*
 * Audio speed control. Applies tools.audioSpeed to every audio element on the
 * page, including voice notes created after the setting changes.
 */
(function () {
  "use strict";

  const WAE = (globalThis.WAE = globalThis.WAE || {});
  let settingsRef = null;

  function speed() {
    const value = Number(settingsRef && settingsRef.tools && settingsRef.tools.audioSpeed);
    if (!Number.isFinite(value) || value <= 0) return 1;
    return Math.min(3, Math.max(0.5, value));
  }

  function apply() {
    if (!settingsRef) return;
    const rate = speed();
    for (const el of document.querySelectorAll("audio")) {
      try {
        if (Math.abs(el.playbackRate - rate) > 0.01) el.playbackRate = rate;
      } catch (_) {
        // Some media elements reject rate changes before metadata loads.
      }
    }
  }

  WAE.registerFeature({
    name: "AudioSpeed",
    init(settings) {
      settingsRef = settings;
      apply();
    },
    update(settings) {
      settingsRef = settings;
      apply();
    },
    tick() {
      apply();
    }
  });
})();
