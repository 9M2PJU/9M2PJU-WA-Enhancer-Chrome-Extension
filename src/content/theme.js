/*
 * Appearance feature: colours, wallpaper, density, hiding navigation entries
 * and a custom CSS escape hatch.
 *
 * WhatsApp Web changes its DOM often, so this feature sets stable --wae-*
 * variables and a curated list of WhatsApp design tokens. Anything not covered
 * can be fixed by the user through custom CSS.
 */
(function () {
  "use strict";

  const WAE = (globalThis.WAE = globalThis.WAE || {});

  function buildCss(settings) {
    const a = settings.appearance || {};
    const blur = settings.privacy || {};
    const primary = a.primary || "#00a884";
    const secondary = a.secondary || "#005c4b";
    const background = a.background || "#0b141a";
    const bubbleOut = a.bubbleOut || secondary;
    const bubbleIn = a.bubbleIn || "#202c33";
    const dpi = WAE.clamp(Number(a.dpi) || 100, 70, 150);

    let css = `
:root {
  --wae-primary: ${primary};
  --wae-secondary: ${secondary};
  --wae-background: ${background};
  --wae-bubble-out: ${bubbleOut};
  --wae-bubble-in: ${bubbleIn};
  --wae-blur: ${WAE.clamp(Number(blur.blurAmount) || 12, 0, 40)}px;
}
`;

    if (a.enabled) {
      css += `
body.wae-theme {
  --wds-background: var(--wae-background);
  --wds-surface: var(--wae-background);
  --wds-surface-elevated: #111b21;
  --wds-surface-highlight: #202c33;
  --wds-content-primary: #e9edef;
  --wds-content-secondary: #8696a0;
  --wds-primary: ${primary};
  --wds-secondary: ${secondary};
  --wds-accent: ${primary};
  --wds-outgoing: ${bubbleOut};
  --wds-incoming: ${bubbleIn};
}
body.wae-theme #app,
body.wae-theme .app-wrapper-web {
  background-color: var(--wae-background) !important;
}
body.wae-theme .message-out .copyable-text,
body.wae-theme .message-out ._akbu {
  background-color: var(--wae-bubble-out) !important;
}
body.wae-theme .message-in .copyable-text,
body.wae-theme .message-in ._akbu {
  background-color: var(--wae-bubble-in) !important;
}
body.wae-theme #main {
  background-image: ${a.wallpaper ? `url("${String(a.wallpaper).replace(/"/g, "%22")}")` : "none"} !important;
  background-size: cover !important;
  background-position: center !important;
}
body.wae-theme #main::before {
  content: "";
  position: absolute;
  inset: 0;
  background: var(--wae-background);
  opacity: ${a.wallpaper ? 0.55 : 0};
  pointer-events: none;
}
`;
    }

    if (dpi !== 100) {
      css += `
body.wae-theme #app {
  zoom: ${(dpi / 100).toFixed(2)};
}
`;
    }

    css += `
body.wae-hide-channels #side [data-testid*="channel" i],
body.wae-hide-channels #side [aria-label*="Channel" i],
body.wae-hide-channels nav [aria-label*="Channel" i],
body.wae-hide-channels [data-testid="navbar-primary-section"] [aria-label*="Channel" i],
body.wae-hide-channels [data-testid="navbar-footer-section"] [aria-label*="Channel" i] {
  display: none !important;
}
body.wae-hide-status #side [data-testid*="status" i],
body.wae-hide-status #side [aria-label*="Status" i],
body.wae-hide-status nav [aria-label*="Status" i],
body.wae-hide-status [data-testid="navbar-primary-section"] [aria-label*="Status" i] {
  display: none !important;
}
body.wae-hide-archived #side [data-testid*="archived" i],
body.wae-hide-archived #side [aria-label*="Archived" i],
body.wae-hide-archived #pane-side [aria-label*="Archived" i] {
  display: none !important;
}
body.wae-hide-communities [aria-label="Communities"],
body.wae-hide-communities [data-testid="navbar-primary-section"] [aria-label*="Communities" i] {
  display: none !important;
}
body.wae-hide-metaai [aria-label="Meta AI"],
body.wae-hide-metaai [aria-label*="Meta AI" i],
body.wae-hide-metaai [data-testid*="meta-ai" i] {
  display: none !important;
}
body.wae-hide-forwarded [data-testid="forwarded-header"],
body.wae-hide-forwarded [data-testid="msg-forwarded"],
body.wae-hide-forwarded [aria-label="Forwarded"],
body.wae-hide-forwarded span[data-icon="forwarded"] {
  display: none !important;
}
body.wae-hide-channel-recs [data-testid="newsletter-recommended-unit"] {
  display: none !important;
}
body.wae-hide-profile-status [data-testid="status-new-indication"] {
  display: none !important;
}
body.wae-blur #app {
  filter: blur(var(--wae-blur)) !important;
  pointer-events: none !important;
  user-select: none !important;
}
`;

    if (a.customCss) css += "\n/* custom */\n" + a.customCss;
    return css;
  }

  WAE.registerFeature({
    name: "Appearance",
    init(settings) {
      this.update(settings);
    },
    update(settings) {
      const a = settings.appearance || {};
      const body = document.body;
      if (!body) return;
      body.classList.toggle("wae-theme", !!a.enabled);
      body.classList.toggle("wae-hide-channels", !!a.hideChannels);
      body.classList.toggle("wae-hide-status", !!a.hideStatus);
      body.classList.toggle("wae-hide-archived", !!a.hideArchived);
      body.classList.toggle("wae-hide-communities", !!a.hideCommunities);
      body.classList.toggle("wae-hide-metaai", !!a.hideMetaAi);
      body.classList.toggle("wae-hide-forwarded", !!a.hideForwarded);
      body.classList.toggle("wae-hide-channel-recs", !!a.hideChannelRecommendations);
      body.classList.toggle("wae-hide-profile-status", !!a.hideProfileStatusRing);
      WAE.injectStyle("wae-appearance", buildCss(settings));
      WAE.log("appearance applied");
    },
    tick() {
      // No observer work needed, CSS handles the visible state.
    }
  });
})();
