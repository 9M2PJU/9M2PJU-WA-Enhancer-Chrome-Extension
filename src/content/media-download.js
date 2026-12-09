/*
 * Media download sink. The deep layer and the Status viewer post Blob objects
 * here and this module saves them with a temporary anchor.
 */
(function () {
  "use strict";

  const WAE = (globalThis.WAE = globalThis.WAE || {});

  function saveBlob(blob, name) {
    if (!blob || typeof blob.size !== "number") return false;
    let url;
    try {
      url = URL.createObjectURL(blob);
    } catch (_) {
      return false;
    }
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = name || "waenhancer-media";
    anchor.style.display = "none";
    (document.body || document.documentElement).appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return true;
  }

  function onMessage(event) {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.source !== "wae-page") return;

    if (data.type === "deep-download" && data.payload && data.payload.blob) {
      const payload = data.payload;
      const ok = saveBlob(payload.blob, payload.name);
      if (ok && payload.single && payload.id && payload.kind === "viewonce" && WAE.mediaStore) {
        WAE.mediaStore
          .put({
            id: payload.id,
            name: payload.name,
            type: payload.blob.type,
            size: payload.blob.size,
            at: Date.now(),
            blob: payload.blob
          })
          .then((stored) => {
            if (payload.auto) {
              WAE.toast("Auto-saved view-once media");
            } else {
              WAE.toast(
                "Saved " + (payload.name || "media") + (stored ? " (View again ready)" : "")
              );
            }
          })
          .catch(() => {
            WAE.toast(payload.auto ? "Auto-save failed" : "Saved " + (payload.name || "media"));
          });
      } else if (ok && payload.single) {
        WAE.toast("Saved " + (payload.name || "media"));
      }
      WAE.record("media-download", ok ? "ok" : "error", payload.name || "");
      return;
    }
    if (data.type === "deep-download-error") {
      const message = (data.payload && data.payload.message) || "unknown error";
      WAE.toast("Download failed: " + message);
    }
  }

  WAE.media = { saveBlob };

  WAE.registerFeature({
    name: "MediaDownload",
    init() {
      window.addEventListener("message", onMessage);
    },
    update() {},
    tick() {}
  });
})();
