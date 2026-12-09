/*
 * Service worker. Seeds defaults, owns the context menus and keyboard commands,
 * and forwards actions to the WhatsApp Web tab.
 */
importScripts("../shared/constants.js", "../shared/storage.js");

const WAE = globalThis.WAE;

const WA_PATTERN = "https://web.whatsapp.com/*";

function createMenus() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "wae-copy",
      title: "WaEnhancer: copy selection",
      contexts: ["selection"]
    });
    chrome.contextMenus.create({
      id: "wae-translate",
      title: "WaEnhancer: translate selection",
      contexts: ["selection"]
    });
    chrome.contextMenus.create({
      id: "wae-sep",
      type: "separator",
      contexts: ["page"]
    });
    chrome.contextMenus.create({
      id: "wae-blur",
      title: "Toggle blur",
      contexts: ["page"],
      documentUrlPatterns: [WA_PATTERN]
    });
    chrome.contextMenus.create({
      id: "wae-lock",
      title: "Toggle lock",
      contexts: ["page"],
      documentUrlPatterns: [WA_PATTERN]
    });
    chrome.contextMenus.create({
      id: "wae-options",
      title: "WaEnhancer settings",
      contexts: ["page"]
    });
  });
}

async function activeTab() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  return tabs && tabs[0];
}

async function send(tabId, message) {
  try {
    return await chrome.tabs.sendMessage(tabId, message);
  } catch (_) {
    return null;
  }
}

/*
 * The deep layer is injected on demand instead of from the manifest.
 *
 * WhatsApp Web's current module loader instantiates a module the first time it
 * is required by name. wa-js resolves its exports by searching that registry,
 * which forces a full instantiation pass. On the logged out QR screen several
 * modules never resolve, so the search repeats and freezes the tab. Injecting
 * wa-js only after the chat list appears avoids that entirely.
 */
const deepTabs = new Set();

async function injectDeep(tabId) {
  if (!tabId) return { ok: false, error: "no tab" };
  if (deepTabs.has(tabId)) return { ok: true, skipped: true };
  deepTabs.add(tabId);
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      world: "MAIN",
      files: ["src/inject/wa-js.js", "src/inject/deep.js"]
    });
    return { ok: true };
  } catch (err) {
    deepTabs.delete(tabId);
    return {
      ok: false,
      error: String(err && err.message ? err.message : err)
    };
  }
}

function forgetTab(tabId) {
  deepTabs.delete(tabId);
}

chrome.runtime.onInstalled.addListener(async () => {
  const raw = await chrome.storage.sync.get(WAE.STORAGE_KEY);
  if (!raw || !raw[WAE.STORAGE_KEY]) {
    await WAE.storage.setSettings(WAE.defaultSettings());
  }
  createMenus();
});

chrome.runtime.onStartup.addListener(() => {
  createMenus();
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === "wae-options") {
    chrome.runtime.openOptionsPage();
    return;
  }
  const target = tab && tab.id ? tab : await activeTab();
  if (!target || !target.id) return;

  switch (info.menuItemId) {
    case "wae-copy":
      await send(target.id, { type: "wae:copy-selection" });
      break;
    case "wae-translate":
      await send(target.id, {
        type: "wae:translate",
        text: info.selectionText || ""
      });
      break;
    case "wae-blur":
      await send(target.id, { type: "wae:toggle-blur" });
      break;
    case "wae-lock":
      await send(target.id, { type: "wae:toggle-lock" });
      break;
    default:
      break;
  }
});

chrome.commands.onCommand.addListener(async (command) => {
  const tab = await activeTab();
  if (!tab || !tab.id) return;
  if (command === "toggle-blur") await send(tab.id, { type: "wae:toggle-blur" });
  if (command === "toggle-lock") await send(tab.id, { type: "wae:toggle-lock" });
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message.type !== "string") return false;

  if (message.type === "wae:deep-inject") {
    const tabId = (sender && sender.tab && sender.tab.id) || message.tabId;
    injectDeep(tabId).then(sendResponse);
    return true;
  }

  if (message.type !== "wae:open-options") return false;
  chrome.runtime.openOptionsPage();
  sendResponse({ ok: true });
  return true;
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === "loading") forgetTab(tabId);
});

chrome.tabs.onRemoved.addListener((tabId) => {
  forgetTab(tabId);
});

