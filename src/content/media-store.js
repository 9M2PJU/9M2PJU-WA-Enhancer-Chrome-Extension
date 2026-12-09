/*
 * Local copy store for view-once media. The Blob is kept in IndexedDB under the
 * WhatsApp Web origin so the View again button can reopen it after WhatsApp has
 * marked the original message as played.
 */
(function () {
  "use strict";

  const WAE = (globalThis.WAE = globalThis.WAE || {});
  const DB_NAME = "wae-media";
  const DB_VERSION = 1;
  const STORE = "viewonce";

  let dbPromise = null;
  let readyPromise = null;
  const ids = new Set();

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      let request;
      try {
        request = indexedDB.open(DB_NAME, DB_VERSION);
      } catch (err) {
        reject(err);
        return;
      }
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE)) {
          const store = db.createObjectStore(STORE, { keyPath: "id" });
          store.createIndex("at", "at");
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () =>
        reject(request.error || new Error("indexedDB open failed"));
      request.onblocked = () => reject(new Error("indexedDB blocked"));
    }).catch((err) => {
      dbPromise = null;
      throw err;
    });
    return dbPromise;
  }

  function emit(type, id) {
    try {
      window.dispatchEvent(
        new CustomEvent("wae-media-changed", { detail: { type, id } })
      );
    } catch (_) {
      // Events are best effort.
    }
  }

  function readAllKeys(db) {
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE, "readonly");
      const request = transaction.objectStore(STORE).getAllKeys();
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () =>
        reject(request.error || new Error("indexedDB read failed"));
    });
  }

  async function ready() {
    if (!readyPromise) {
      readyPromise = (async () => {
        try {
          const db = await openDb();
          const keys = await readAllKeys(db);
          ids.clear();
          for (const key of keys) ids.add(String(key));
          return true;
        } catch (_) {
          return false;
        }
      })();
    }
    return readyPromise;
  }

  async function put(record) {
    if (!record || !record.id || !record.blob) return false;
    await ready();
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE, "readwrite");
      transaction.objectStore(STORE).put({
        id: String(record.id),
        name: record.name || "waenhancer-media",
        type: record.type || record.blob.type || "application/octet-stream",
        size: record.size || record.blob.size || 0,
        at: record.at || Date.now(),
        blob: record.blob
      });
      transaction.oncomplete = resolve;
      transaction.onerror = () =>
        reject(transaction.error || new Error("indexedDB put failed"));
      transaction.onabort = () =>
        reject(transaction.error || new Error("indexedDB put aborted"));
    });
    ids.add(String(record.id));
    emit("put", record.id);
    try {
      const limitMb = Number(
        WAE.state &&
          WAE.state.settings &&
          WAE.state.settings.tools &&
          WAE.state.settings.tools.mediaStoreLimitMB
      );
      await prune((Number.isFinite(limitMb) ? limitMb : 200) * 1024 * 1024);
    } catch (_) {
      // Pruning is best effort.
    }
    return true;
  }

  async function get(id) {
    if (!id) return null;
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE, "readonly");
      const request = transaction.objectStore(STORE).get(String(id));
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () =>
        reject(request.error || new Error("indexedDB get failed"));
    });
  }

  async function remove(id) {
    if (!id) return false;
    await ready();
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE, "readwrite");
      transaction.objectStore(STORE).delete(String(id));
      transaction.oncomplete = resolve;
      transaction.onerror = () =>
        reject(transaction.error || new Error("indexedDB delete failed"));
      transaction.onabort = () =>
        reject(transaction.error || new Error("indexedDB delete aborted"));
    });
    ids.delete(String(id));
    emit("delete", id);
    return true;
  }

  async function clear() {
    await ready();
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE, "readwrite");
      transaction.objectStore(STORE).clear();
      transaction.oncomplete = resolve;
      transaction.onerror = () =>
        reject(transaction.error || new Error("indexedDB clear failed"));
      transaction.onabort = () =>
        reject(transaction.error || new Error("indexedDB clear aborted"));
    });
    ids.clear();
    emit("clear", null);
    return true;
  }

  async function list() {
    await ready();
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE, "readonly");
      const request = transaction.objectStore(STORE).getAll();
      request.onsuccess = () =>
        resolve(
          (request.result || []).map((record) => ({
            id: record.id,
            name: record.name,
            type: record.type,
            size: record.size,
            at: record.at
          }))
        );
      request.onerror = () =>
        reject(request.error || new Error("indexedDB list failed"));
    });
  }

  async function totalSize() {
    const items = await list();
    return items.reduce((sum, item) => sum + (Number(item.size) || 0), 0);
  }

  async function prune(limitBytes) {
    if (!limitBytes || limitBytes <= 0) return;
    const items = await list();
    let total = items.reduce((sum, item) => sum + (Number(item.size) || 0), 0);
    if (total <= limitBytes) return;
    items.sort((a, b) => (a.at || 0) - (b.at || 0));
    for (const item of items) {
      if (total <= limitBytes) break;
      try {
        await remove(item.id);
        total -= Number(item.size) || 0;
      } catch (_) {
        // Keep pruning the rest.
      }
    }
  }

  function hasSync(id) {
    return !!id && ids.has(String(id));
  }

  async function has(id) {
    if (hasSync(id)) return true;
    await ready();
    return hasSync(id);
  }

  async function listIds() {
    await ready();
    return Array.from(ids);
  }

  WAE.mediaStore = {
    ready,
    put,
    get,
    remove,
    clear,
    list,
    totalSize,
    prune,
    has,
    hasSync,
    listIds,
    count: () => ids.size
  };

  WAE.registerFeature({
    name: "MediaStore",
    init(settings) {
      if (settings && settings.tools && settings.tools.clearMediaOnStart) {
        clear().catch(() => {});
      }
    },
    update() {},
    tick() {}
  });
})();
