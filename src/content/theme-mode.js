/*
 * WhatsApp theme mode. "keep" does nothing, light and dark write the same
 * localStorage keys WhatsApp Web uses and reload once so the app applies them.
 */
(function () {
  "use strict";

  const WAE = (globalThis.WAE = globalThis.WAE || {});
  const THEME_KEY = "theme";
  const SYSTEM_KEY = "system-theme-mode";

  let settingsRef = null;

  function apply() {
    const mode =
      settingsRef && settingsRef.appearance && settingsRef.appearance.themeMode;
    if (mode !== "light" && mode !== "dark" && mode !== "system") return;

    let nextTheme = null;
    let nextSystem = "true";
    if (mode === "light" || mode === "dark") {
      nextTheme = JSON.stringify(mode);
      nextSystem = "false";
    }

    const currentTheme = localStorage.getItem(THEME_KEY);
    const currentSystem = localStorage.getItem(SYSTEM_KEY);
    if (currentTheme === nextTheme && currentSystem === nextSystem) return;

    if (nextTheme === null) localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, nextTheme);
    localStorage.setItem(SYSTEM_KEY, nextSystem);

    WAE.toast("Theme changed, reloading...");
    setTimeout(() => location.reload(), 600);
  }

  WAE.registerFeature({
    name: "ThemeMode",
    init(settings) {
      settingsRef = settings;
      apply();
    },
    update(settings) {
      settingsRef = settings;
      apply();
    },
    tick() {}
  });
})();
