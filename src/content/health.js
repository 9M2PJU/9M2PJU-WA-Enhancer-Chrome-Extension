/*
 * Selector health monitor. It records whether the key WhatsApp Web DOM anchors
 * are present, so a WhatsApp update shows which feature area broke.
 */
(function () {
  "use strict";

  const WAE = (globalThis.WAE = globalThis.WAE || {});

  const CHECKS = [
    { name: "Chat list", selector: "#pane-side" },
    { name: "Chat rows", selector: '[data-testid="cell-frame-container"]' },
    { name: "Conversation", selector: "#main" },
    { name: "Composer", selector: '[data-testid="conversation-compose-box-input"]', optional: true },
    { name: "Navigation rail", selector: '[data-testid="navbar-primary-section"]' },
    { name: "Forwarded tag", selector: '[data-testid="forwarded-header"]', optional: true },
    {
      name: "Status viewer",
      selector: '[data-testid="status-player-uie"], [data-animate-status-viewer]',
      optional: true
    },
    {
      name: "Status progress",
      selector: '[data-testid="status-progress-bar-segment"]',
      optional: true
    }
  ];

  let last = 0;

  function run(force) {
    const now = Date.now();
    if (!force && now - last < 10000) return;
    last = now;
    const checks = CHECKS.map((check) => {
      let count = 0;
      try {
        count = document.querySelectorAll(check.selector).length;
      } catch (_) {
        count = 0;
      }
      return {
        name: check.name,
        selector: check.selector,
        count,
        ok: count > 0,
        optional: !!check.optional
      };
    });
    WAE.health = {
      at: now,
      checks,
      snapshot() {
        return { at: this.at, checks: this.checks };
      }
    };
  }

  WAE.registerFeature({
    name: "Health",
    init() {
      run(true);
    },
    update() {
      run(true);
    },
    tick() {
      run(false);
    }
  });
})();
