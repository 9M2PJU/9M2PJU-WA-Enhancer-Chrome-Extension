/*
 * Home profile banner. Shows your own name and bio above the chat list when the
 * matching appearance options are on.
 */
(function () {
  "use strict";

  const WAE = (globalThis.WAE = globalThis.WAE || {});
  const ID = "wae-home-profile";

  let settingsRef = null;
  let profile = null;
  let lastFetch = 0;
  let fetching = false;

  function enabled() {
    const a = (settingsRef && settingsRef.appearance) || {};
    return !!(a.showNameHome || a.showBioHome);
  }

  function ensureStyle() {
    WAE.injectStyle(
      "wae-home-profile-style",
      `
#${ID} {
  margin: 6px 8px 2px;
  padding: 8px 10px;
  border-radius: 10px;
  background: rgba(17, 27, 33, 0.92);
  border: 1px solid #2a3942;
  color: #e9edef;
  font-family: system-ui, sans-serif;
}
#${ID} .wae-home-name {
  display: block;
  font-size: 13px;
  font-weight: 650;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
#${ID} .wae-home-bio {
  display: block;
  margin-top: 2px;
  font-size: 11px;
  color: #8696a0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
`
    );
  }

  function ensureBanner() {
    const pane = document.querySelector("#pane-side");
    if (!pane || !pane.parentElement) return null;
    let banner = document.getElementById(ID);
    if (!banner || !banner.isConnected) {
      banner = document.createElement("div");
      banner.id = ID;
      banner.innerHTML =
        '<span class="wae-home-name"></span><span class="wae-home-bio"></span>';
      pane.parentElement.insertBefore(banner, pane);
    }
    return banner;
  }

  function cleanText(value) {
    return String(value || "")
      .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function render() {
    const a = (settingsRef && settingsRef.appearance) || {};
    if (!enabled()) {
      const old = document.getElementById(ID);
      if (old) old.remove();
      return;
    }
    const banner = ensureBanner();
    if (!banner) return;
    const name = banner.querySelector(".wae-home-name");
    const bio = banner.querySelector(".wae-home-bio");
    if (name) {
      name.textContent = cleanText(profile && profile.name) || "You";
      name.style.display = a.showNameHome ? "block" : "none";
    }
    if (bio) {
      const text = cleanText(profile && profile.status);
      bio.textContent = text;
      bio.style.display = a.showBioHome && text ? "block" : "none";
    }
  }

  async function load(force) {
    if (fetching || !enabled()) return;
    if (!force && Date.now() - lastFetch < 30000) return;
    fetching = true;
    try {
      const result = await WAE.askPage("deep-profile", null, 3000);
      if (result && result.ok) {
        profile = { name: result.name || "", status: result.status || "" };
        lastFetch = Date.now();
      }
    } catch (_) {
      // The deep layer may still be starting.
    } finally {
      fetching = false;
      render();
    }
  }

  WAE.registerFeature({
    name: "HomeProfile",
    init(settings) {
      settingsRef = settings;
      ensureStyle();
      render();
      load(true);
    },
    update(settings) {
      settingsRef = settings;
      ensureStyle();
      render();
      load(false);
    },
    tick() {
      render();
      if (enabled()) load(false);
    }
  });
})();
