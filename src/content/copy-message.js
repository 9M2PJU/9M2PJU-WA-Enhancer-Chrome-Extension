/*
 * Copy helpers: selected text, plus a plain-text copy that falls back to a
 * temporary textarea when the async clipboard API is blocked by the page.
 */
(function () {
  "use strict";

  const WAE = (globalThis.WAE = globalThis.WAE || {});

  function fallbackCopy(text) {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0;";
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch (_) {
      ok = false;
    }
    area.remove();
    return ok;
  }

  async function copyText(text) {
    if (!text) return false;
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (_) {
      return fallbackCopy(text);
    }
  }

  function selectionText() {
    const selection = window.getSelection();
    return selection ? selection.toString().trim() : "";
  }

  function stampedText(text) {
    const settings = WAE.state.settings;
    if (!settings || !settings.tools || !settings.tools.stampCopied) return text;
    const selection = window.getSelection();
    const node = selection && selection.anchorNode;
    const el =
      node && node.nodeType === 1 ? node : node && node.parentElement;
    const row = el && el.closest("#main [data-id]");
    if (!row) return text;
    const meta = row.querySelector("[data-pre-plain-text]");
    const prefix = meta
      ? String(meta.getAttribute("data-pre-plain-text") || "").trim()
      : "";
    return prefix ? prefix + "\n" + text : text;
  }

  async function copySelection() {
    const text = selectionText();
    if (!text) {
      WAE.toast("Select some text first.");
      return false;
    }
    const output = stampedText(text);
    const ok = await copyText(output);
    WAE.toast(ok ? "Copied " + output.length + " characters." : "Could not copy.");
    WAE.record("copy", ok ? "ok" : "error", String(output.length));
    return ok;
  }

  WAE.copy = { copyText, copySelection, selectionText };

  WAE.registerFeature({
    name: "Copy",
    init() {},
    update() {},
    tick() {}
  });
})();
