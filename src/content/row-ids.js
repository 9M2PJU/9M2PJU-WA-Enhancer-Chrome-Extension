/*
 * Chat row id map. React expandos are not visible from an isolated world, so
 * the MAIN world deep layer extracts the chat id from each row and this module
 * caches the title to id mapping for presence, badges and filters.
 */
(function () {
  "use strict";

  const WAE = (globalThis.WAE = globalThis.WAE || {});
  WAE.rowIdMap = WAE.rowIdMap || {};

  let last = 0;
  let fetching = false;

  async function load(force) {
    if (fetching) return;
    if (!force && Date.now() - last < 2000) return;
    fetching = true;
    try {
      const result = await WAE.askPage("deep-row-ids", null, 3000);
      if (result && result.ok && Array.isArray(result.rows)) {
        const map = {};
        for (const row of result.rows) {
          if (row && row.title && row.id) map[row.title] = row.id;
        }
        WAE.rowIdMap = map;
        last = Date.now();
      }
    } catch (_) {
      // The deep layer may still be starting.
    } finally {
      fetching = false;
    }
  }

  WAE.registerFeature({
    name: "RowIds",
    init() {
      load(true);
    },
    update() {
      load(true);
    },
    tick() {
      load(false);
    }
  });
})();
