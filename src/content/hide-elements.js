/*
 * Fallback hider for navigation entries. The CSS in theme.js covers known
 * test ids, this feature also matches by accessible name so a DOM rename does
 * not silently disable the toggles. Only short labels inside navigation
 * containers are touched, never chat content.
 */
(function () {
  "use strict";

  const WAE = (globalThis.WAE = globalThis.WAE || {});
  const HIDDEN = "wae-dom-hidden";

  const RULES = {
    hideChannels: {
      className: "wae-hide-channels",
      match:
        /\b(channels?|saluran|canales?|canais|cha[iî]nes?|kan[aä]le|canali|kanallar|قنوات|频道|チャンネル|канал[ыи]?|चैनल)\b/i
    },
    hideStatus: {
      className: "wae-hide-status",
      match:
        /\b(status( updates?)?|actualizaciones|atualiza[cç][aã]o|statuts?|statusmeldungen|stati|durum|الحالة|状态|ステータス|статус[ыи]?|स्टेटस)\b/i
    },
    hideArchived: {
      className: "wae-hide-archived",
      match:
        /\b(archived?|arquivad[oa]s?|archivad[oa]s?|archiv[ée]s?|archiviert|arşiv|المؤرشفة|已归档|アーカイブ|архив[ыи]?|संग्रहीत)\b/i
    }
  };

  function styleOnce() {
    WAE.injectStyle("wae-dom-hidden-style", `.${HIDDEN}{display:none!important;}`);
  }

  function labelOf(el) {
    const aria = el.getAttribute && el.getAttribute("aria-label");
    if (aria) return aria.trim();
    const title = el.getAttribute && el.getAttribute("title");
    if (title) return title.trim();
    return (el.textContent || "").replace(/\s+/g, " ").trim();
  }

  function inNavigation(el) {
    if (el.closest("#main")) return false;
    return !!el.closest(
      "nav,[role='navigation'],[role='tablist'],#side,#pane-side,[aria-label='Navigation' i],[data-testid='navbar'],[data-testid='tablist'],[data-testid='navbar-primary-section'],[data-testid='navbar-footer-section']"
    );
  }

  function collectNavigationItems() {
    const roots = [];
    for (const selector of WAE.SELECTORS.nav) {
      for (const node of WAE.qsa(selector)) roots.push(node);
    }
    const items = new Set();
    for (const root of roots) {
      for (const el of WAE.qsa(
        "[role='tab'],[role='button'],button,a[role='link'],li",
        root
      )) {
        items.add(el);
      }
    }
    return Array.from(items);
  }

  function shouldHide(label, rule) {
    if (!label || label.length > 60) return false;
    return rule.match.test(label);
  }

  const ICON_RULES = [
    { key: "hideChannels", match: /wds-ic-channels?|ic-channels?/i },
    { key: "hideStatus", match: /wds-ic-status|ic-status/i },
    { key: "hideArchived", match: /wds-ic-archived?|ic-archive/i }
  ];

  function hideByIcons(enabled) {
    let count = 0;
    for (const title of WAE.qsa("svg title")) {
      const name = (title.textContent || "").trim();
      if (!name) continue;
      for (const rule of ICON_RULES) {
        if (!enabled[rule.key] || !rule.match.test(name)) continue;

        const svg = title.closest("svg");
        let target =
          svg && svg.closest("[role='tab'],[role='button'],button,a");

        if (!target && svg) {
          target = svg.parentElement;
          for (let i = 0; i < 5 && target && target.parentElement; i += 1) {
            const rect = target.getBoundingClientRect();
            if (rect.width >= 32 && rect.height >= 32) break;
            target = target.parentElement;
          }
        }
        if (!target) continue;

        const rect = target.getBoundingClientRect();
        if (rect.width > 420 || rect.height > 160) continue;
        if (hideTarget(target, rule.key)) count += 1;
        break;
      }
    }
    return count;
  }

  function collectGlobalCandidates() {
    const set = new Set();
    for (const selector of [
      "[role='tab']",
      "[role='button']",
      "button",
      "a",
      "[data-testid*='channel' i]",
      "[aria-label*='channel' i]",
      "[title*='channel' i]",
      "[data-testid*='status' i]",
      "[aria-label*='status' i]",
      "[title*='status' i]",
      "[data-testid*='archived' i]",
      "[aria-label*='archived' i]",
      "[title*='archived' i]"
    ]) {
      for (const el of WAE.qsa(selector)) set.add(el);
    }
    return Array.from(set);
  }

  function isNavLike(el) {
    if (el.closest("#main") || el.closest("#pane-side")) return false;
    const role = (el.getAttribute("role") || "").toLowerCase();
    const tag = el.tagName.toLowerCase();
    return role === "tab" || role === "button" || tag === "button" || tag === "a";
  }

  function isSmall(el) {
    const rect = el.getBoundingClientRect();
    if (!rect.width && !rect.height) return false;
    return rect.width <= 420 && rect.height <= 160;
  }

  function hideTarget(el, key) {
    const target =
      el.closest("[role='tab'],[role='button'],button,a") || el;
    if (target.closest("#main") || target.closest("#pane-side")) return false;
    if (target.classList.contains(HIDDEN)) return false;
    target.classList.add(HIDDEN);
    target.setAttribute("data-wae-hidden", key);
    return true;
  }

  let lastHidden = null;
  let lastDebug = "";

  function apply(settings) {
    styleOnce();
    const enabled = {
      hideChannels: !!(settings.appearance && settings.appearance.hideChannels),
      hideStatus: !!(settings.appearance && settings.appearance.hideStatus),
      hideArchived: !!(settings.appearance && settings.appearance.hideArchived)
    };

    // Clear previous marks so a disabled toggle restores the item.
    for (const el of WAE.qsa("." + HIDDEN)) {
      el.classList.remove(HIDDEN);
      el.removeAttribute("data-wae-hidden");
    }

    const items = collectNavigationItems();
    let hiddenCount = hideByIcons(enabled);

    for (const el of items) {
      if (!inNavigation(el)) continue;
      const label = labelOf(el);
      for (const [key, rule] of Object.entries(RULES)) {
        if (!enabled[key]) continue;
        if (!shouldHide(label, rule)) continue;
        if (hideTarget(el, key)) hiddenCount += 1;
        break;
      }
    }

    // Fallback for builds where the navigation rail is not a nav/tablist.
    if (hiddenCount === 0 && Object.values(enabled).some(Boolean)) {
      for (const el of collectGlobalCandidates()) {
        if (!isNavLike(el) || !isSmall(el)) continue;
        const label = labelOf(el);
        for (const [key, rule] of Object.entries(RULES)) {
          if (!enabled[key]) continue;
          if (!shouldHide(label, rule)) continue;
          if (hideTarget(el, key)) hiddenCount += 1;
          break;
        }
      }
    }

    if (hiddenCount !== lastHidden) {
      lastHidden = hiddenCount;
      WAE.record("hide-elements", "ok", hiddenCount + " hidden");
    }

    if (hiddenCount === 0 && Object.values(enabled).some(Boolean)) {
      const icons = WAE.qsa("svg title")
        .map((el) => (el.textContent || "").trim())
        .filter((name) => /channel|status|archived/i.test(name))
        .slice(0, 20)
        .join(",");
      const candidates = collectGlobalCandidates()
        .filter((el) => isNavLike(el) && isSmall(el))
        .slice(0, 30)
        .map((el) => {
          const rect = el.getBoundingClientRect();
          return [
            el.tagName.toLowerCase(),
            el.getAttribute("role") || "",
            el.getAttribute("data-testid") || "",
            Math.round(rect.left) + "," + Math.round(rect.top),
            labelOf(el).slice(0, 50)
          ].join("|");
        })
        .join(" || ");
      const debug =
        "icons: " +
        (icons || "none") +
        " || candidates: " +
        (candidates || "none");
      if (debug !== lastDebug) {
        lastDebug = debug;
        WAE.record("hide-channels-debug", "no-match", debug.slice(0, 900));
      }
    }
  }

  WAE.registerFeature({
    name: "HideElements",
    init(settings) {
      this.update(settings);
    },
    update(settings) {
      this._settings = settings;
      apply(settings);
    },
    tick() {
      if (this._settings) apply(this._settings);
    }
  });
})();
