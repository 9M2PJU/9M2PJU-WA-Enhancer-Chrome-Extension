/*
 * Timestamp formatting. WhatsApp stores the sender and time in the
 * data-pre-plain-text attribute of every message, and renders the short time in
 * a nearby span. This feature reformats that span without touching the message
 * data. Seconds are only shown when WhatsApp exposes them in a title attribute.
 */
(function () {
  "use strict";

  const WAE = (globalThis.WAE = globalThis.WAE || {});
  const TIME_RE = /^(\d{1,2}):(\d{2})(?::(\d{2}))?(\s*[ap]\.?m\.?)?$/i;
  const PRE_RE = /^\[(\d{1,2}):(\d{2})(?::(\d{2}))?,\s*([^\]]+)\]/;

  function parseTitleSeconds(el) {
    let node = el;
    for (let i = 0; i < 3 && node; i += 1) {
      const title = node.getAttribute && node.getAttribute("title");
      if (title) {
        const match = title.match(/(\d{1,2}):(\d{2}):(\d{2})/);
        if (match) return Number(match[3]);
      }
      node = node.parentElement;
    }
    return null;
  }

  function format(hour, minute, second, settings, fallbackSeconds, sourceSuffix) {
    const use24 = !!(settings.timestamps && settings.timestamps.format24h);
    const showSeconds = !!(settings.timestamps && settings.timestamps.seconds);
    let h = Number(hour);
    let suffix = "";
    if (!use24) {
      const raw = String(sourceSuffix || "").toLowerCase();
      if (raw.indexOf("p") !== -1) suffix = " PM";
      else if (raw.indexOf("a") !== -1) suffix = " AM";
      else suffix = h >= 12 ? " PM" : " AM";
      h = h % 12 || 12;
    }
    let text = String(h).padStart(use24 ? 2 : 1, "0") + ":" + String(minute).padStart(2, "0");
    if (showSeconds) {
      const s = second !== null && second !== undefined ? Number(second) : fallbackSeconds;
      if (s !== null && s !== undefined) text += ":" + String(s).padStart(2, "0");
    }
    text += suffix;
    const extra = String((settings.timestamps && settings.timestamps.extraText) || "").trim();
    if (extra) text += " " + extra;
    return text;
  }

  function findMessageRow(el) {
    return el.closest("[data-id]") || el.closest("div[role='row']") || el.parentElement;
  }

  function process(settings) {
    if (!settings.timestamps || !settings.timestamps.enabled) {
      for (const el of WAE.qsa("[data-wae-ts]")) el.removeAttribute("data-wae-ts");
      return 0;
    }

    const signature =
      (settings.timestamps.format24h ? "24" : "12") +
      (settings.timestamps.seconds ? "+s" : "") +
      "|" +
      String(settings.timestamps.extraText || "");
    let changed = 0;
    for (const meta of WAE.qsa(WAE.SELECTORS.messageMeta.join(","))) {
      const attr = meta.getAttribute("data-pre-plain-text") || "";
      const match = attr.match(PRE_RE);
      if (!match) continue;

      const row = findMessageRow(meta);
      if (!row) continue;

      // The visible short time is a small span near the meta node.
      const candidates = WAE.qsa("span", row).filter((span) => {
        const text = (span.textContent || "").trim();
        return text.length <= 12 && TIME_RE.test(text);
      });
      if (!candidates.length) continue;

      const span = candidates[candidates.length - 1];
      if (span.getAttribute("data-wae-ts") === signature) continue;

      const visible = (span.textContent || "").trim().match(TIME_RE);
      if (!visible) continue;

      const seconds = visible[3] !== undefined ? Number(visible[3]) : parseTitleSeconds(span);
      const next = format(
        visible[1],
        visible[2],
        seconds,
        settings,
        parseTitleSeconds(span),
        visible[4]
      );
      if ((span.textContent || "").trim() !== next) {
        span.textContent = next;
        changed += 1;
      }
      span.setAttribute("data-wae-ts", signature);
    }

    if (changed) WAE.record("timestamps", "ok", changed + " formatted");
    return changed;
  }

  WAE.registerFeature({
    name: "Timestamps",
    init(settings) {
      this.update(settings);
    },
    update(settings) {
      this._settings = settings;
      process(settings);
    },
    tick() {
      if (this._settings) process(this._settings);
    }
  });
})();
