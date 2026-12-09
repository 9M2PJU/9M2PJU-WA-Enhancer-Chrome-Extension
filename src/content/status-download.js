/*
 * Status download inside the native Status viewer menu.
 *
 * The viewer menu has Report and Hide. When that menu opens, Save status and
 * Copy caption items are inserted before Report. Save downloads only the status
 * currently on screen. No bulk download and no floating button.
 */
(function () {
  "use strict";

  const WAE = (globalThis.WAE = globalThis.WAE || {});

  /*
   * WhatsApp renamed the status viewer test ids in the December 2026 build
   * (status-player-uie and friends are gone); the viewer is also lazy loaded so
   * the new ids cannot be read from the boot bundle. Use the animation anchor
   * that the viewer and its error state both carry, then fall back to a dialog.
   */
  function viewerRoot() {
    return (
      document.querySelector('[data-testid="status-player-uie"]') ||
      document.querySelector("[data-animate-status-viewer]") ||
      document.querySelector('[data-testid*="status-viewer" i]') ||
      document.querySelector('[role="dialog"][aria-label*="status" i]') ||
      null
    );
  }

  function statusMedia() {
    const root = viewerRoot();
    if (!root) return null;
    const direct =
      root.querySelector('[data-testid="status-player-media"] video') ||
      root.querySelector('[data-testid="status-video"]') ||
      root.querySelector('[data-testid="status-player-media"] img') ||
      root.querySelector('[data-testid="status-image"]') ||
      root.querySelector("video");
    if (direct) return direct;

    const media = Array.from(root.querySelectorAll("video, img")).filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width * r.height >= window.innerWidth * window.innerHeight * 0.05;
    });
    media.sort((a, b) => {
      const ra = a.getBoundingClientRect();
      const rb = b.getBoundingClientRect();
      return rb.width * rb.height - ra.width * ra.height;
    });
    return media[0] || null;
  }

  function extFor(blob, media) {
    const type = (blob && blob.type) || "";
    if (type.indexOf("video/mp4") !== -1) return "mp4";
    if (type.indexOf("video/webm") !== -1) return "webm";
    if (type.indexOf("image/png") !== -1) return "png";
    if (type.indexOf("image/webp") !== -1) return "webp";
    if (type.indexOf("image/gif") !== -1) return "gif";
    return media && media.tagName === "VIDEO" ? "mp4" : "jpg";
  }

  function directDownload(media, name) {
    const src = media.currentSrc || media.src;
    if (!src) return;
    const anchor = document.createElement("a");
    anchor.href = src;
    anchor.download = name;
    anchor.style.display = "none";
    (document.body || document.documentElement).appendChild(anchor);
    anchor.click();
    anchor.remove();
  }

  async function downloadCurrent() {
    const media = statusMedia();
    if (!media) {
      WAE.toast("No status media found");
      return;
    }
    const src = media.currentSrc || media.src;
    if (!src) return;
    const base = "status_" + new Date().toISOString().replace(/[:.]/g, "-");

    try {
      const response = await fetch(src, { credentials: "include" });
      if (!response.ok) throw new Error("status fetch failed");
      const blob = await response.blob();
      const name = base + "." + extFor(blob, media);
      if (WAE.media && WAE.media.saveBlob) {
        WAE.media.saveBlob(blob, name);
      } else {
        directDownload(media, name);
      }
      WAE.toast("Status saved");
    } catch (_) {
      directDownload(media, base + (media.tagName === "VIDEO" ? ".mp4" : ".jpg"));
      WAE.toast("Status saved");
    }
  }

  function statusCaption() {
    const root = viewerRoot();
    if (!root) return "";
    const el =
      root.querySelector('[data-testid="status-caption-text"]') ||
      root.querySelector('[data-testid*="caption" i]');
    if (!el) return "";
    return (el.innerText || el.textContent || "").trim();
  }

  async function copyCaption() {
    const text = statusCaption();
    if (!text) {
      WAE.toast("No status caption");
      return;
    }
    const ok = await WAE.copy.copyText(text);
    WAE.toast(ok ? "Status caption copied" : "Could not copy caption");
    WAE.record("status-caption", ok ? "ok" : "error", String(text.length));
  }

  function closeMenu() {
    for (const target of [document, document.body]) {
      target.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true })
      );
      target.dispatchEvent(
        new KeyboardEvent("keyup", { key: "Escape", code: "Escape", bubbles: true })
      );
    }
  }

  function isStatusMenu(menu) {
    if (!menu || !viewerRoot()) return false;
    const labels = Array.from(menu.querySelectorAll('[role="menuitem"]')).map((el) =>
      (el.getAttribute("aria-label") || el.textContent || "").trim()
    );
    return labels.includes("Report") && labels.includes("Hide");
  }

  const ICON_DOWNLOAD =
    "M12 3a1 1 0 0 1 1 1v9.59l3.3-3.3a1 1 0 1 1 1.4 1.42l-5 5a1 1 0 0 1-1.4 0l-5-5a1 1 0 1 1 1.4-1.42l3.3 3.3V4a1 1 0 0 1 1-1Zm-7 15a1 1 0 0 1 1 1v1h12v-1a1 1 0 1 1 2 0v1a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-1a1 1 0 0 1 1-1Z";
  const ICON_COPY =
    "M16 1H4a2 2 0 0 0-2 2v14h2V3h12V1Zm3 4H8a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2Zm0 16H8V7h11v14Z";

  function makeIcon(pathData) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", "24");
    svg.setAttribute("height", "24");
    svg.setAttribute("fill", "currentColor");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", pathData);
    svg.appendChild(path);
    return svg;
  }

  function makeItem(report, label, iconPath, handler) {
    const item = report.cloneNode(true);
    item.setAttribute("aria-label", label);
    item.querySelectorAll("svg").forEach((svg) => svg.remove());

    const walker = document.createTreeWalker(item, NodeFilter.SHOW_TEXT);
    const texts = [];
    while (walker.nextNode()) texts.push(walker.currentNode);
    for (const node of texts) {
      if ((node.textContent || "").trim()) node.textContent = label;
    }

    const iconHost = item.querySelector("span") || item;
    iconHost.insertBefore(makeIcon(iconPath), iconHost.firstChild);

    item.addEventListener(
      "click",
      (event) => {
        event.preventDefault();
        event.stopPropagation();
        closeMenu();
        handler();
      },
      true
    );
    return item;
  }

  function inject(menu) {
    if (menu.getAttribute("data-wae-status-menu") === "1") return;
    const report = Array.from(menu.querySelectorAll('[role="menuitem"]')).find(
      (el) => (el.getAttribute("aria-label") || el.textContent || "").trim() === "Report"
    );
    if (!report) return;

    menu.setAttribute("data-wae-status-menu", "1");
    const save = makeItem(report, "Save status", ICON_DOWNLOAD, downloadCurrent);
    const copy = makeItem(report, "Copy caption", ICON_COPY, copyCaption);

    report.parentElement.insertBefore(copy, report);
    report.parentElement.insertBefore(save, copy);
    WAE.record("status-download", "menu-injected", "");
  }

  function scanMenus() {
    if (!viewerRoot()) return;
    for (const menu of document.querySelectorAll('[role="menu"]')) {
      if (isStatusMenu(menu)) inject(menu);
    }
  }

  WAE.statusDownload = { downloadCurrent, copyCaption, scanMenus };

  WAE.registerFeature({
    name: "StatusDownload",
    init() {
      const observer = new MutationObserver(() => scanMenus());
      observer.observe(document.body, { childList: true, subtree: true });
      setTimeout(scanMenus, 1200);
    },
    update() {},
    tick() {
      scanMenus();
    }
  });
})();
