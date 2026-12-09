/*
 * View again modal for view-once media stored by WaEnhancer. The copy lives in
 * IndexedDB, so it keeps working after WhatsApp marks the original as opened.
 */
(function () {
  "use strict";

  const WAE = (globalThis.WAE = globalThis.WAE || {});
  const HOST_ID = "wae-viewonce-host";

  let host = null;
  let shadow = null;
  let refs = {};
  let current = null;
  let objectUrl = null;

  function formatSize(size) {
    const value = Number(size) || 0;
    if (value < 1024) return value + " B";
    if (value < 1024 * 1024) return (value / 1024).toFixed(1) + " KB";
    return (value / (1024 * 1024)).toFixed(1) + " MB";
  }

  function build() {
    if (host && host.isConnected) return;
    host = document.createElement("div");
    host.id = HOST_ID;
    host.style.cssText =
      "position:fixed;inset:0;z-index:2147483646;display:none;font-family:system-ui,-apple-system,Segoe UI,sans-serif;";
    shadow = host.attachShadow({ mode: "open" });
    shadow.innerHTML = `
      <style>
        * { box-sizing: border-box; }
        .overlay {
          position: absolute; inset: 0; background: rgba(0,0,0,.78);
          display: flex; align-items: center; justify-content: center; padding: 24px;
        }
        .card {
          width: min(900px, 100%); max-height: 90vh; display: flex;
          flex-direction: column; background: #111b21; color: #e9edef;
          border: 1px solid #2a3942; border-radius: 14px; overflow: hidden;
          box-shadow: 0 24px 70px rgba(0,0,0,.6);
        }
        .head {
          display: flex; justify-content: space-between; gap: 12px;
          padding: 14px 18px; border-bottom: 1px solid #1f2c34;
        }
        h1 { margin: 0; font-size: 15px; font-weight: 650; }
        .sub { margin: 2px 0 0; font-size: 11.5px; color: #8696a0; }
        #close {
          background: transparent; border: 0; color: #8696a0; font-size: 24px;
          line-height: 1; cursor: pointer; padding: 0 4px;
        }
        .media {
          flex: 1; min-height: 160px; display: flex; align-items: center;
          justify-content: center; background: #0b141a; overflow: hidden;
        }
        .media img, .media video {
          max-width: 100%; max-height: 68vh; display: block; outline: none;
        }
        .foot {
          display: flex; gap: 8px; justify-content: flex-end;
          padding: 12px 18px; border-top: 1px solid #1f2c34;
        }
        button.action {
          padding: 8px 12px; border-radius: 8px; border: 1px solid #2a3942;
          background: #0b141a; color: #d1d7db; font: 12px system-ui, sans-serif;
          cursor: pointer;
        }
        button.action:hover { border-color: #00a884; color: #e9edef; }
        button.danger { color: #f15c6d; border-color: rgba(241,92,109,.4); }
      </style>
      <div class="overlay" id="overlay">
        <div class="card">
          <div class="head">
            <div>
              <h1>View again</h1>
              <p class="sub" id="meta"></p>
            </div>
            <button id="close" title="Close">×</button>
          </div>
          <div class="media" id="media"></div>
          <div class="foot">
            <button class="action" id="download">Download</button>
            <button class="action danger" id="remove">Delete copy</button>
            <button class="action" id="close2">Close</button>
          </div>
        </div>
      </div>
    `;

    (document.body || document.documentElement).appendChild(host);
    refs = {
      overlay: shadow.getElementById("overlay"),
      meta: shadow.getElementById("meta"),
      media: shadow.getElementById("media"),
      close: shadow.getElementById("close"),
      close2: shadow.getElementById("close2"),
      download: shadow.getElementById("download"),
      remove: shadow.getElementById("remove")
    };

    refs.close.addEventListener("click", close);
    refs.close2.addEventListener("click", close);
    refs.overlay.addEventListener("click", (event) => {
      if (event.target === refs.overlay) close();
    });
    refs.download.addEventListener("click", () => {
      if (!current) return;
      WAE.media.saveBlob(current.blob, current.name);
      WAE.toast("Saved " + current.name);
    });
    refs.remove.addEventListener("click", async () => {
      if (!current) return;
      if (!confirm("Delete the stored copy of this view-once media?")) return;
      await WAE.mediaStore.remove(current.id);
      close();
      WAE.toast("Stored copy deleted");
    });

    document.addEventListener(
      "keydown",
      (event) => {
        if (event.key === "Escape" && host.style.display === "block") {
          event.preventDefault();
          close();
        }
      },
      true
    );
  }

  function clearMedia() {
    if (refs.media) refs.media.textContent = "";
    if (objectUrl) {
      try {
        URL.revokeObjectURL(objectUrl);
      } catch (_) {
        // Revoking is best effort.
      }
      objectUrl = null;
    }
  }

  async function open(id) {
    if (!WAE.mediaStore) {
      WAE.toast("Media store is not ready");
      return;
    }
    build();
    let record = null;
    try {
      record = await WAE.mediaStore.get(id);
    } catch (_) {
      record = null;
    }
    if (!record || !record.blob) {
      WAE.toast("No stored copy for this message. Save it first.");
      return;
    }

    clearMedia();
    current = record;
    refs.meta.textContent =
      (record.name || "view-once media") +
      " · " +
      formatSize(record.size) +
      " · " +
      new Date(record.at || Date.now()).toLocaleString();

    objectUrl = URL.createObjectURL(record.blob);
    let mediaEl;
    if ((record.type || "").indexOf("video/") === 0) {
      mediaEl = document.createElement("video");
      mediaEl.controls = true;
      mediaEl.playsInline = true;
      mediaEl.src = objectUrl;
    } else {
      mediaEl = document.createElement("img");
      mediaEl.alt = record.name || "view-once media";
      mediaEl.src = objectUrl;
    }
    refs.media.appendChild(mediaEl);

    document.documentElement.appendChild(host);
    host.style.display = "block";
  }

  function close() {
    const video = refs.media ? refs.media.querySelector("video") : null;
    if (video) {
      try {
        video.pause();
      } catch (_) {
        // Pausing is best effort.
      }
    }
    clearMedia();
    current = null;
    if (host) host.style.display = "none";
  }

  WAE.viewOnceViewer = { open, close };

  WAE.registerFeature({
    name: "ViewOnceViewer",
    init() {
      build();
    },
    update() {},
    tick() {}
  });
})();
