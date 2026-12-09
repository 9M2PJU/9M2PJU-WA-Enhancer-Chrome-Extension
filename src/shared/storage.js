/*
 * Promise based wrappers over chrome.storage. Small settings live in sync
 * storage. Custom CSS can be large, so it is split into local storage to stay
 * under the 8 KB per item sync quota. The lock credential and diagnostics are
 * local only.
 */
(function () {
  "use strict";

  const WAE = (globalThis.WAE = globalThis.WAE || {});

  async function readAll() {
    const [syncData, localData] = await Promise.all([
      chrome.storage.sync.get(WAE.STORAGE_KEY),
      chrome.storage.local.get(WAE.CSS_KEY)
    ]);
    const stored = syncData ? syncData[WAE.STORAGE_KEY] : undefined;
    const settings = WAE.deepMerge(WAE.DEFAULTS, stored || {});
    if (localData && typeof localData[WAE.CSS_KEY] === "string") {
      settings.appearance.customCss = localData[WAE.CSS_KEY];
    }
    return settings;
  }

  WAE.storage = {
    async getSettings() {
      return readAll();
    },

    async setSettings(settings) {
      const copy = WAE.clone(settings);
      const css = (copy.appearance && copy.appearance.customCss) || "";
      if (copy.appearance) copy.appearance.customCss = "";
      await Promise.all([
        chrome.storage.sync.set({ [WAE.STORAGE_KEY]: copy }),
        chrome.storage.local.set({ [WAE.CSS_KEY]: css })
      ]);
      return settings;
    },

    async patchSettings(patch) {
      const current = await readAll();
      const next = WAE.deepMerge(current, patch);
      await this.setSettings(next);
      return next;
    },

    async resetSettings() {
      const next = WAE.defaultSettings();
      await this.setSettings(next);
      return next;
    },

    watchSettings(callback) {
      let scheduled = false;
      const notify = () => {
        if (scheduled) return;
        scheduled = true;
        queueMicrotask(async () => {
          scheduled = false;
          callback(await readAll());
        });
      };
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area === "sync" && changes[WAE.STORAGE_KEY]) notify();
        if (area === "local" && changes[WAE.CSS_KEY]) notify();
      });
    },

    async getLock() {
      const data = await chrome.storage.local.get(WAE.LOCK_KEY);
      return data ? data[WAE.LOCK_KEY] : undefined;
    },

    async setLock(record) {
      await chrome.storage.local.set({ [WAE.LOCK_KEY]: record });
    },

    async clearLock() {
      await chrome.storage.local.remove(WAE.LOCK_KEY);
    },

    async getDiagnostics() {
      const data = await chrome.storage.local.get(WAE.DIAG_KEY);
      return data ? data[WAE.DIAG_KEY] : undefined;
    },

    async setDiagnostics(record) {
      await chrome.storage.local.set({ [WAE.DIAG_KEY]: record });
    }
  };
})();
