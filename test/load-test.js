/*
 * Load test for the unpacked extension.
 *
 * It serves a mock of web.whatsapp.com, launches Chromium with the extension
 * loaded, and checks that the content scripts, MAIN world bridge, options page,
 * background worker and the live settings pipeline all work.
 *
 * Requires Chromium (the branded Google Chrome build ignores
 * --load-extension) and openssl. On a headless Linux box run it through xvfb:
 *
 *   HEADLESS=0 xvfb-run -a node test/load-test.js
 *
 * Environment: CHROME_BIN, MOCK_PORT (8443), CDP_PORT (9444), HEADLESS.
 */
const https = require("node:https");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn, execFileSync } = require("node:child_process");

const EXT = path.resolve(__dirname, "..");
// Keep test certificates and browser profiles out of the extension folder.
const TMP =
  process.env.WAE_TEST_TMP || path.join(os.tmpdir(), "waenhancer-web-test");
const TEST_EXT = path.join(TMP, "ext");
const MOCK_PORT = Number(process.env.MOCK_PORT || 8443);
const CDP_PORT = Number(process.env.CDP_PORT || 9444);
const CDP = "http://127.0.0.1:" + CDP_PORT;

const PAGE = `<!doctype html>
<html><head><meta charset="utf-8"><title>Mock WhatsApp Web</title></head>
<body>
<div id="app">
  <div data-testid="navbar-primary-section" style="display:flex;gap:4px;">
    <button aria-label="Chats"><span aria-hidden="true"><svg><title>wds-ic-chat-filled</title></svg></span></button>
    <button aria-label="Status"><span aria-hidden="true"><svg><title>wds-ic-status</title></svg></span></button>
    <button aria-label="Channels" id="mock-nav-channels"><span aria-hidden="true"><svg><title>wds-ic-channels</title></svg></span></button>
    <button aria-label="Communities"><span aria-hidden="true"><svg><title>wds-ic-communities</title></svg></span></button>
  </div>
  <div id="side">
    <nav role="tablist">
      <button role="tab" aria-label="Chats">Chats</button>
      <button role="tab" aria-label="Status">Status</button>
      <button role="tab" aria-label="Channels">Channels</button>
      <button role="tab" id="mock-channels-icon">
        <span aria-hidden="true" class="xxk0z11 xvy4d1p">
          <svg viewBox="0 0 24 24" height="24" width="24" fill="currentColor">
            <title>wds-ic-channels</title>
            <path d="M0 0h24v24H0z"></path>
          </svg>
        </span>
      </button>
      <button role="tab" aria-label="Archived">Archived</button>
    </nav>
    <div id="pane-side">
      <div role="listitem" aria-label="Archived">Archived</div>
    </div>
  </div>
  <div id="main">
    <div data-id="m1">
      <div data-pre-plain-text="[14:23, 06/12/2026] Alice: ">
        <span class="meta">14:23</span> Hello there
      </div>
    </div>
    <div data-id="false_bob@c.us_REVOKED">
      <div data-pre-plain-text="[14:24, 06/12/2026] Bob: ">
        <span class="deleted">This message was deleted</span>
      </div>
    </div>
    <div data-id="false_carol@c.us_VO">
      <div data-pre-plain-text="[14:25, 06/12/2026] Carol: ">
        <span>Photo</span>
      </div>
    </div>
    <div data-id="false_dave@c.us_EDIT">
      <div data-pre-plain-text="[14:26, 06/12/2026] Dave: ">
        <span>original text</span>
      </div>
    </div>
    <div data-id="false_erin@c.us_PTV">
      <div data-pre-plain-text="[14:27, 06/12/2026] Erin: ">
        <span>Video note</span>
      </div>
    </div>
    <div data-id="false_frank@c.us_AUTO">
      <div data-pre-plain-text="[14:28, 06/12/2026] Frank: ">
        <span>Photo</span>
      </div>
    </div>
    <button id="mock-see-more">Read more</button>
  </div>
</div>
<div id="mock-chat-list">
  <div data-testid="cell-frame-container">
    <span title="Hasan Bizkut">Hasan Bizkut</span>
    <span>hello</span>
  </div>
  <div data-testid="cell-frame-container" id="mock-updates-row">
    <span title="Updates">Updates</span>
    <span>channel</span>
  </div>
</div>
<div data-testid="status-new-indication" id="mock-status-ring"></div>
<audio id="mock-audio"></audio>
<div id="mock-msg-menu" role="menu" style="display:none">
  <button role="menuitem" aria-label="Reply">Reply</button>
  <button role="menuitem" aria-label="Copy">Copy</button>
</div>
<div id="mock-header-menu" role="menu" style="display:none">
  <button role="menuitem" aria-label="Contact info">Contact info</button>
  <button role="menuitem" aria-label="Mute notifications">Mute notifications</button>
</div>
<button aria-label="Meta AI" id="mock-meta">Meta AI</button>
<span data-testid="msg-forwarded" id="mock-forwarded">Forwarded</span>
<button aria-label="Communities" id="mock-communities">Communities</button>
<div data-testid="newsletter-recommended-unit" id="mock-channel-recs">Recommended channels</div>
<div data-testid="sticker-item" id="mock-sticker">Sticker</div>
<div id="mock-status-viewer" data-testid="status-player-uie" style="display:none;position:fixed;inset:0;z-index:200;background:#000;">
  <div data-testid="status-player-media"><img id="mock-status-media" style="width:500px;height:500px;object-fit:contain;" alt="" /></div>
  <div data-testid="status-caption-text">Test status caption</div>
  <button aria-label="Menu" id="mock-status-menu-button">Menu</button>
</div>
<div id="mock-status-menu" role="menu" style="display:none;position:fixed;z-index:201;">
  <button role="menuitem" aria-label="Report"><span>i</span><span>Report</span></button>
  <button role="menuitem" aria-label="Hide"><span>i</span><span>Hide</span></button>
</div>
<script>
  window.webpackChunkwhatsapp_web_client = [];
  window.webpackChunkwhatsapp_web_client.push([[1], { 1: function one() {} }, function runtime() {}]);
  setTimeout(function () {
    window.webpackChunkwhatsapp_web_client.push([
      [2, 3],
      { 2: function two() {}, 3: function three() {} },
      function runtime2() {}
    ]);
  }, 100);

  // Minimal fake of the wa-js surface used by the deep layer. This lets the
  // test verify the patches without a real WhatsApp session.
  window.__wppCalls = [];
  window.__wppDownloads = [];
  window.__mockDeliveryModule = {
    sendDeliveryReceiptsAfterDecryption: function () {
      window.__wppCalls.push('deliveryReceipt');
    }
  };
  window.__mockPinLimits = {
    MAX_PINNED_CHATS: 3,
    MAX_PINNED_CHATS_PREMIUM: 20,
    MAX_PINNED_NEWSLETTERS: 2
  };
  window.__stickerSent = 0;
  document.getElementById('mock-sticker').addEventListener('click', function () {
    window.__stickerSent += 1;
  });
  window.__seeMoreClicks = 0;
  document.getElementById('mock-see-more').addEventListener('click', function () {
    window.__seeMoreClicks += 1;
  });
  (function attachMockFibers() {
    const rows = document.querySelectorAll('[data-testid="cell-frame-container"]');
    const ids = ['hasan@c.us', 'updates@broadcast'];
    rows.forEach(function (row, index) {
      if (!ids[index]) return;
      row['__reactFiber$test'] = {
        return: {
          return: {
            memoizedProps: {
              chat: { id: { _serialized: ids[index] } }
            }
          }
        }
      };
    });
  })();
  window.WPP = {
    isReady: true,
    version: 'mock-4.8.6',
    profile: {
      getMyProfileName: function () { return 'Test User'; },
      getMyStatus: async function () { return 'Test bio'; }
    },
    loader: {
      onReady: function (cb) { cb(); },
      loadModule: function (id) {
        if (id === 'WAWebSendDeliveryReceiptJob') return window.__mockDeliveryModule;
        if (id === 'WAWebPinChatLimits') return window.__mockPinLimits;
        return null;
      }
    },
    conn: {
      setLimit: function (key, value) {
        window.__wppCalls.push('setLimit:' + key + ':' + value);
      },
      getMyUserWid: function () {
        return { user: 'me', server: 'c.us' };
      }
    },
    whatsapp: {
      _moduleIdMap: new Map(),
      ChatStore: {
        getModelsArray: function () {
          return [
            {
              id: {
                _serialized: 'hasan@c.us',
                isBroadcast: function () { return false; },
                isGroup: function () { return true; }
              },
              formattedTitle: 'Hasan Bizkut',
              unreadCount: 0,
              groupMetadata: {
                participants: { iAmAdmin: function () { return true; } }
              }
            },
            {
              id: {
                _serialized: 'updates@broadcast',
                isBroadcast: function () { return true; },
                isGroup: function () { return false; }
              },
              formattedTitle: 'Updates',
              unreadCount: 3
            }
          ];
        }
      },
      lidPnCache: {
        getPhoneNumber: function (wid) {
          const raw = wid && (wid._serialized || String(wid));
          if (raw && raw.indexOf('bob@lid') !== -1) {
            return { user: 'bob', server: 'c.us', _serialized: 'bob@c.us' };
          }
          return null;
        }
      },
      WidFactory: {
        createWid: function (jid) {
          const text = String(jid);
          const at = text.indexOf('@');
          return {
            user: at === -1 ? text : text.slice(0, at),
            server: at === -1 ? '' : text.slice(at + 1),
            _serialized: text
          };
        }
      },
      functions: {
        markChatRead: function () {
          window.__wppCalls.push('markChatRead');
          return Promise.resolve();
        },
        markPlayed: function (msg) {
          window.__wppCalls.push('markPlayed:' + (msg && msg.type));
          return Promise.resolve();
        }
      },
      wrapModuleFunction: function (fn, cb) {
        const ns = window.WPP.whatsapp.functions;
        for (const key of Object.keys(ns)) {
          if (ns[key] === fn) {
            ns[key] = function () {
              return cb(fn, ...arguments);
            };
          }
        }
      },
      ChatPresence: {
        markComposing: function () {
          window.__wppCalls.push('markComposing');
          return Promise.resolve();
        },
        markRecording: function () {
          window.__wppCalls.push('markRecording');
          return Promise.resolve();
        },
        sendPresenceAvailable: function () {
          window.__wppCalls.push('sendPresenceAvailable');
        },
        sendPresenceUnavailable: function () {
          window.__wppCalls.push('sendPresenceUnavailable');
        }
      },
      StatusV3Model: class MockStatusV3Model {
        constructor(id) {
          this.id = id;
          this.msgs = [];
        }
        sendReadStatus() {
          window.__wppCalls.push('sendReadStatus');
        }
        handleReadStatus() {
          window.__wppCalls.push('handleReadStatus');
        }
        revokeMsgs(ids) {
          window.__wppCalls.push('revokeMsgs:' + (ids || []).join(','));
        }
      },
      MsgModel: class MockMsgModel {
        isExpired() {
          window.__wppCalls.push('isExpired');
          return true;
        }
      },
      ChatModel: class MockChatModel {
        removeMsg(msg) {
          window.__wppCalls.push('removeMsg:' + (msg && msg.marker));
        }
      },
      MsgCollection: class MockMsgCollection {
        removeFromCollection(msg) {
          window.__wppCalls.push('removeFromCollection:' + (msg && msg.marker));
        }
      },
      StatusV3Store: {
        getModelsArray: function () {
          return [
            {
              id: { user: 'alice', server: 'c.us' },
              getAllMsgs: function () {
                return [
                  {
                    id: { _serialized: 'status1' },
                    type: 'image',
                    mimetype: 'image/jpeg',
                    filename: 'status.jpg'
                  }
                ];
              }
            }
          ];
        }
      }
    },
    chat: {
      getMessageById: async function (id) {        const key =
          typeof id === 'string'
            ? id
            : id && (id._serialized || id.id)
              ? String(id._serialized || id.id)
              : '';
        if (key.indexOf('VO') !== -1) {
          return {
            body: 'view once',
            type: 'image',
            isViewOnce: true,
            mimetype: 'image/jpeg',
            filename: 'vo.jpg',
            id: { _serialized: key }
          };
        }
        if (key.indexOf('PTV') !== -1) {
          return {
            body: 'video note',
            type: 'ptv',
            mimetype: 'video/mp4',
            filename: 'note.mp4',
            mediaData: { type: 'ptv' },
            id: { _serialized: key }
          };
        }
        if (key.indexOf('AUTO') !== -1) {
          return {
            body: 'auto view once',
            type: 'image',
            isViewOnce: true,
            mimetype: 'image/jpeg',
            filename: 'auto.jpg',
            id: { _serialized: key }
          };
        }
        return {
          body: 'secret body',
          type: 'chat',
          t: 1700000000,
          sender: { user: 'bob', server: 'c.us' },
          id: { _serialized: key }
        };
      },
      downloadMedia: async function (id) {
        window.__wppDownloads.push(String(id));
        return new Blob(['media:' + id], { type: 'image/jpeg' });
      },
      markIsRead: async function (id) {
        const value = id && (id._serialized || String(id));
        window.__wppCalls.push('markIsRead:' + value);
      },
      sendReactionToMessage: async function (id, emoji) {
        window.__wppCalls.push('reaction:' + String(id) + ':' + emoji);
        return {};
      },
      getActiveChat: function () {
        return { id: { _serialized: 'bob@c.us' } };
      }
    },
    on: function (event, cb) {
      window.__wppHandlers = window.__wppHandlers || {};
      const previous = window.__wppHandlers[event];
      if (!previous) {
        window.__wppHandlers[event] = function () {
          return cb.apply(null, arguments);
        };
        return;
      }
      window.__wppHandlers[event] = function () {
        previous.apply(null, arguments);
        return cb.apply(null, arguments);
      };
    }
  };
</script>
</body></html>`;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/*
 * The real wa-js bundle consumes the mock webpack registry and overwrites the
 * fake WPP used by the deep feature test. Build a copy of the extension for the
 * test with the vendor bundle removed from the manifest, while still checking
 * the vendored file itself separately.
 */
function prepareTestExtension() {
  fs.rmSync(TEST_EXT, { recursive: true, force: true });
  fs.mkdirSync(TEST_EXT, { recursive: true });
  for (const entry of ["manifest.json", "assets", "src"]) {
    fs.cpSync(path.join(EXT, entry), path.join(TEST_EXT, entry), {
      recursive: true,
      filter(source) {
        const rel = path.relative(EXT, source);
        return rel !== path.join("src", "inject", "wa-js.js");
      }
    });
  }
  const manifestPath = path.join(TEST_EXT, "manifest.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  for (const script of manifest.content_scripts || []) {
    if (script.world === "MAIN") {
      script.js = script.js.filter((file) => !file.endsWith("wa-js.js"));
    }
  }
  /*
   * The real extension injects the deep layer from the service worker after
   * login. The mock has no service worker injection, so load it statically here
   * against the fake WPP surface.
   */
  manifest.content_scripts.push({
    matches: ["https://web.whatsapp.com/*"],
    js: ["src/inject/deep.js"],
    run_at: "document_idle",
    world: "MAIN"
  });
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  return TEST_EXT;
}

function ensureCert() {
  fs.mkdirSync(TMP, { recursive: true });
  const key = path.join(TMP, "key.pem");
  const cert = path.join(TMP, "cert.pem");
  if (fs.existsSync(key) && fs.existsSync(cert)) return { key, cert };
  execFileSync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-keyout",
      key,
      "-out",
      cert,
      "-days",
      "1",
      "-subj",
      "/CN=web.whatsapp.com",
      "-addext",
      "subjectAltName=DNS:web.whatsapp.com"
    ],
    { stdio: "ignore" }
  );
  return { key, cert };
}

function startServer() {
  const { key, cert } = ensureCert();
  const server = https.createServer(
    { key: fs.readFileSync(key), cert: fs.readFileSync(cert) },
    (req, res) => {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(PAGE);
    }
  );
  return new Promise((resolve) => server.listen(MOCK_PORT, "127.0.0.1", () => resolve(server)));
}

async function waitForCdp() {
  for (let i = 0; i < 120; i += 1) {
    try {
      const res = await fetch(CDP + "/json/version");
      if (res.ok) return;
    } catch (_) {
      // Not ready yet.
    }
    await sleep(150);
  }
  throw new Error("CDP did not become ready");
}

class Cdp {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.nextId = 1;
    this.pending = new Map();
    this.events = [];
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve);
      this.ws.addEventListener("error", reject);
    });
    this.ws.addEventListener("message", (event) => {
      const message = JSON.parse(event.data);
      if (message.id && this.pending.has(message.id)) {
        const { resolve, reject } = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) reject(new Error(JSON.stringify(message.error)));
        else resolve(message.result);
      } else if (message.method) {
        this.events.push(message);
      }
    });
  }

  send(method, params) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params: params || {} }));
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error("timeout: " + method));
        }
      }, 10000);
    });
  }

  close() {
    this.ws.close();
  }
}

async function evaluate(cdp, expression) {
  const result = await cdp.send("Runtime.evaluate", {
    expression,
    returnByValue: true,
    awaitPromise: true
  });
  if (result.exceptionDetails) return { error: result.exceptionDetails.text };
  return result.result.value;
}

async function openTarget(url) {
  const target = await (
    await fetch(CDP + "/json/new?" + encodeURIComponent(url), { method: "PUT" })
  ).json();
  const cdp = new Cdp(target.webSocketDebuggerUrl);
  await cdp.ready;
  await cdp.send("Runtime.enable");
  await cdp.send("Page.enable");
  return cdp;
}

async function run() {
  const testExt = prepareTestExtension();
  const waJsPath = path.join(EXT, "src", "inject", "wa-js.js");
  const waJsSource = fs.readFileSync(waJsPath, "utf8");
  const waJsVersion = (waJsSource.match(/wa-js v([\d.]+)/) || [])[1] || null;
  const waJsHasGlobal = waJsSource.includes("self.WPP=") || waJsSource.includes("window.WPP=");

  const server = await startServer();
  const profile = path.join(TMP, "profile");
  fs.rmSync(profile, { recursive: true, force: true });

  const args = [
    "--no-sandbox",
    "--disable-gpu",
    "--remote-debugging-port=" + CDP_PORT,
    "--user-data-dir=" + profile,
    "--disable-extensions-except=" + testExt,
    "--load-extension=" + testExt,
    "--host-resolver-rules=MAP web.whatsapp.com 127.0.0.1",
    "--ignore-certificate-errors",
    "about:blank"
  ];
  if (process.env.HEADLESS === "1") args.unshift("--headless=new");

  const chrome = spawn(process.env.CHROME_BIN || "chromium", args, {
    stdio: ["ignore", "pipe", "pipe"]
  });
  let chromeLog = "";
  chrome.stderr.on("data", (chunk) => {
    chromeLog += chunk.toString();
  });

  const checks = {
    waJsVendored: waJsHasGlobal,
    waJsVersion
  };
  try {
    await waitForCdp();

    const page = await openTarget("about:blank");
    await page.send("Page.navigate", {
      url: "https://web.whatsapp.com:" + MOCK_PORT + "/"
    });
    for (let i = 0; i < 60; i += 1) {
      if ((await evaluate(page, "document.readyState")) === "complete") break;
      await sleep(200);
    }
    await sleep(3500);

    checks.styleInjected = await evaluate(page, "!!document.getElementById('wae-appearance')");
    checks.fabInjected = await evaluate(page, "!!document.getElementById('wae-fab-host')");
    checks.bridgeReady = await evaluate(page, "!!(window.__WAE && window.__WAE.diag().ready)");
    checks.bridgeModules = await evaluate(page, "window.__WAE ? window.__WAE.diag().modules : -1");

    const contextEvent = page.events.find(
      (e) =>
        e.method === "Runtime.executionContextCreated" &&
        e.params.context.origin &&
        e.params.context.origin.startsWith("chrome-extension://")
    );
    const extensionId = contextEvent ? new URL(contextEvent.params.context.origin).host : "";
    checks.extensionId = extensionId;

    if (extensionId) {
      const options = await openTarget(
        "chrome-extension://" + extensionId + "/src/options/options.html"
      );
      await sleep(1500);
      checks.optionsTitle = await evaluate(options, "document.title");
      checks.optionFields = await evaluate(options, "document.querySelectorAll('[data-path]').length");

      await evaluate(
        options,
        `(async () => { await WAE.storage.patchSettings({
          appearance: {
            hideChannels: true,
            hideArchived: true,
            hideMetaAi: true,
            hideForwarded: true,
            hideChannelRecommendations: true,
            hideCommunities: true
          },
          timestamps: { enabled: true, format24h: false },
          privacy: { blur: true }
        }); return true; })()`
      );
      await sleep(1600);

      checks.channelsHidden = await evaluate(
        page,
        "getComputedStyle(document.querySelector('button[aria-label=\\\"Channels\\\"]')).display === 'none'"
      );
      checks.channelsIconHidden = await evaluate(
        page,
        "(() => { const el = document.getElementById('mock-channels-icon'); return !!el && getComputedStyle(el).display === 'none'; })()"
      );
      checks.navChannelsHidden = await evaluate(
        page,
        "(() => { const el = document.getElementById('mock-nav-channels'); return !!el && getComputedStyle(el).display === 'none'; })()"
      );
      checks.archivedHidden = await evaluate(
        page,
        "getComputedStyle(document.querySelector('#pane-side [aria-label=\\\"Archived\\\"]')).display === 'none'"
      );
      checks.metaAiHidden = await evaluate(
        page,
        "getComputedStyle(document.getElementById('mock-meta')).display === 'none'"
      );
      checks.forwardedHidden = await evaluate(
        page,
        "getComputedStyle(document.getElementById('mock-forwarded')).display === 'none'"
      );
      checks.channelRecsHidden = await evaluate(
        page,
        "getComputedStyle(document.getElementById('mock-channel-recs')).display === 'none'"
      );
      checks.communitiesHidden = await evaluate(
        page,
        "getComputedStyle(document.getElementById('mock-communities')).display === 'none'"
      );

      await evaluate(
        options,
        `(async () => { await WAE.storage.patchSettings({ appearance: {
          onlineDot: true,
          onlineText: true,
          onlineToast: true
        } }); return true; })()`
      );
      await sleep(900);
      checks.presenceOnline = await evaluate(
        page,
        `(async () => {
          window.__wppHandlers['chat.presence_change']({
            id: { user: 'hasan', server: 'c.us' },
            isOnline: true,
            isUser: true,
            isGroup: false,
            shortName: 'Hasan Bizkut',
            isContact: true
          });
          await new Promise((resolve) => setTimeout(resolve, 500));
          return {
            dot: !!document.querySelector('[data-testid="cell-frame-container"] .wae-online-dot'),
            text: !!document.querySelector('[data-testid="cell-frame-container"] .wae-online-text'),
            toast: document.getElementById('wae-toast')
              ? document.getElementById('wae-toast').textContent
              : ''
          };
        })()`
      );
      checks.presenceOffline = await evaluate(
        page,
        `(async () => {
          window.__wppHandlers['chat.presence_change']({
            id: { user: 'hasan', server: 'c.us' },
            isOnline: false,
            isUser: true,
            isGroup: false,
            shortName: 'Hasan Bizkut'
          });
          await new Promise((resolve) => setTimeout(resolve, 300));
          return !document.querySelector('[data-testid="cell-frame-container"] .wae-online-dot');
        })()`
      );

      await evaluate(
        options,
        `(async () => { await WAE.storage.patchSettings({ tools: { toastViewedMessage: true } }); return true; })()`
      );
      await sleep(800);
      checks.ackToast = await evaluate(
        page,
        `(async () => {
          window.__wppHandlers['chat.msg_ack_change']({
            ack: 3,
            chat: { user: 'hasan', server: 'c.us' },
            sender: { user: 'hasan', server: 'c.us' },
            ids: [{ fromMe: true }]
          });
          await new Promise((resolve) => setTimeout(resolve, 400));
          return document.getElementById('wae-toast')
            ? document.getElementById('wae-toast').textContent
            : '';
        })()`
      );
      checks.reloadButton = await evaluate(
        page,
        "(() => { const h = document.getElementById('wae-fab-host'); return !!h && !!h.shadowRoot.getElementById('reload'); })()"
      );

      await evaluate(
        options,
        `(async () => { await WAE.storage.patchSettings({ appearance: {
          hideProfileStatusRing: true,
          showNameHome: true,
          showBioHome: true,
          showBroadcastBadge: true,
          showAdminBadge: true
        }, tools: { audioSpeed: 2 } }); return true; })()`
      );
      await sleep(2200);
      checks.homeProfile = await evaluate(
        page,
        `(() => {
          const name = document.querySelector('#wae-home-profile .wae-home-name');
          const bio = document.querySelector('#wae-home-profile .wae-home-bio');
          return {
            name: name ? name.textContent : '',
            bio: bio ? bio.textContent : ''
          };
        })()`
      );
      checks.profileRingHidden = await evaluate(
        page,
        "getComputedStyle(document.getElementById('mock-status-ring')).display === 'none'"
      );
      checks.chatBadges = await evaluate(
        page,
        `(() => {
          const admin = document.querySelector('[data-testid="cell-frame-container"] .wae-chat-badge.admin');
          const updates = document.querySelector('#mock-updates-row .wae-chat-badge');
          return {
            admin: admin ? admin.textContent : '',
            broadcast: updates ? updates.textContent : ''
          };
        })()`
      );
      checks.audioSpeed = await evaluate(
        page,
        "document.getElementById('mock-audio').playbackRate"
      );
      checks.timestamp = await evaluate(
        page,
        "document.querySelector('#main .meta').textContent"
      );

      await evaluate(
        options,
        `(async () => { await WAE.storage.patchSettings({ appearance: { chatFilter: 'unread' } }); return true; })()`
      );
      await sleep(3000);
      checks.filterUnread = await evaluate(
        page,
        `(() => {
          const hasan = document.querySelector('[data-testid="cell-frame-container"]:not(#mock-updates-row)');
          const updates = document.getElementById('mock-updates-row');
          return {
            hasanHidden: hasan ? hasan.classList.contains('wae-filtered-out') : null,
            updatesHidden: updates ? updates.classList.contains('wae-filtered-out') : null
          };
        })()`
      );
      await evaluate(
        options,
        `(async () => { await WAE.storage.patchSettings({ appearance: { chatFilter: 'groups' } }); return true; })()`
      );
      await sleep(1200);
      checks.filterGroups = await evaluate(
        page,
        `(() => {
          const hasan = document.querySelector('[data-testid="cell-frame-container"]:not(#mock-updates-row)');
          const updates = document.getElementById('mock-updates-row');
          return {
            hasanHidden: hasan ? hasan.classList.contains('wae-filtered-out') : null,
            updatesHidden: updates ? updates.classList.contains('wae-filtered-out') : null
          };
        })()`
      );
      await evaluate(
        options,
        `(async () => { await WAE.storage.patchSettings({ appearance: { chatFilter: 'all' } }); return true; })()`
      );

      await evaluate(
        options,
        `(async () => { await WAE.storage.patchSettings({ appearance: { removeSeeMore: true } }); return true; })()`
      );
      await sleep(1600);
      checks.seeMoreClicks = await evaluate(page, "window.__seeMoreClicks");

      await evaluate(
        options,
        `(async () => { await WAE.storage.patchSettings({ timestamps: { extraText: 'WAE' } }); return true; })()`
      );
      await sleep(1400);
      checks.timestampExtra = await evaluate(
        page,
        "document.querySelector('#main .meta').textContent"
      );

      checks.rowChatId = await evaluate(
        page,
        `(() => {
          const row = document.querySelector('[data-testid="cell-frame-container"]');
          return row ? row.getAttribute('data-wae-chat-id') : null;
        })()`
      );
      checks.messageMenu = await evaluate(
        page,
        `(async () => {
          const row = document.querySelector('#main [data-id="false_dave@c.us_EDIT"]');
          if (!row) return { injected: false };
          row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
          await new Promise((resolve) => setTimeout(resolve, 900));
          const item = document.querySelector('#mock-msg-menu [aria-label="WaEnhancer"]');
          if (!item) return { injected: false };
          item.click();
          await new Promise((resolve) => setTimeout(resolve, 900));
          const host = document.getElementById('wae-msg-actions');
          const open = !!host && getComputedStyle(host).display === 'block';
          if (host && host.shadowRoot) {
            const close = host.shadowRoot.getElementById('close');
            if (close) close.click();
          }
          return { injected: true, open };
        })()`
      );
      checks.headerPrivacy = await evaluate(
        page,
        `(async () => {
          const item = document.querySelector('#mock-header-menu [aria-label="WaEnhancer privacy"]');
          if (!item) return { injected: false };
          item.click();
          await new Promise((resolve) => setTimeout(resolve, 900));
          const host = document.getElementById('wae-contact-privacy');
          const open = !!host && getComputedStyle(host).display === 'block';
          if (host && host.shadowRoot) {
            const cancel = host.shadowRoot.getElementById('cancel');
            if (cancel) cancel.click();
          }
          return { injected: true, open };
        })()`
      );
      checks.health = await evaluate(
        options,
        `(async () => {
          const tabs = await chrome.tabs.query({});
          const wa = tabs.find((tab) => tab.url && tab.url.indexOf('web.whatsapp.com') !== -1);
          if (!wa) return null;
          const status = await chrome.tabs.sendMessage(wa.id, { type: 'wae:status' });
          return status ? status.health : null;
        })()`
      );
      checks.blur = await evaluate(page, "document.body.classList.contains('wae-blur')");

      await evaluate(
        options,
        `(async () => { await WAE.storage.patchSettings({ privacy: { lock: true } }); return true; })()`
      );
      await sleep(1200);
      checks.lockOverlay = await evaluate(
        page,
        "(() => { const h = document.getElementById('wae-lock-host'); return !!h && getComputedStyle(h).display !== 'none'; })()"
      );

      checks.unlockResult = await evaluate(
        options,
        `(async () => {
          const tabs = await chrome.tabs.query({});
          const wa = tabs.find((t) => t.url && t.url.indexOf('web.whatsapp.com') !== -1);
          if (!wa) return 'no-tab';
          return await chrome.tabs.sendMessage(wa.id, { type: 'wae:toggle-lock' });
        })()`
      );
      await sleep(800);
      checks.unlocked = await evaluate(page, "!document.body.classList.contains('wae-locked')");

      // Deep layer: wa-js patches and the anti-revoke path.
      checks.deepReady = await evaluate(
        page,
        "!!(window.__WAE_DEEP && window.__WAE_DEEP.status().ready)"
      );
      checks.deepVersion = await evaluate(
        page,
        "window.__WAE_DEEP ? window.__WAE_DEEP.status().waVersion : null"
      );
      checks.deepPatches = await evaluate(
        page,
        "window.__WAE_DEEP ? Object.values(window.__WAE_DEEP.status().patches).filter((p) => p.ok).length : -1"
      );
      checks.deepComplete = await evaluate(
        page,
        "window.__WAE_DEEP ? window.__WAE_DEEP.status().complete : false"
      );

      await evaluate(
        options,
        `(async () => { await WAE.storage.patchSettings({
          privacy: { ghostMode: true },
          tools: { antiRevoke: true }
        }); return true; })()`
      );
      await sleep(1200);

      checks.ghostCalls = await evaluate(
        page,
        `(async () => {
          window.__wppCalls = [];
          await window.WPP.whatsapp.functions.markChatRead({}, {});
          new window.WPP.whatsapp.StatusV3Model().sendReadStatus();
          await window.WPP.whatsapp.ChatPresence.markComposing({});
          await window.WPP.whatsapp.ChatPresence.markRecording({});
          window.WPP.whatsapp.ChatPresence.sendPresenceAvailable();
          window.WPP.whatsapp.ChatPresence.sendPresenceUnavailable();
          return window.__wppCalls.slice();
        })()`
      );

      await evaluate(
        page,
        `window.__wppHandlers['chat.msg_revoke']({
          from: { user: 'bob', server: 'c.us' },
          id: { id: 'REVOKED', remote: { user: 'bob', server: 'c.us' }, fromMe: false },
          refId: { id: 'ABC', remote: { user: 'bob', server: 'c.us' }, fromMe: false },
          type: 'revoke'
        })`
      );
      await sleep(1200);

      checks.revokeToast = await evaluate(
        page,
        "document.getElementById('wae-toast') ? document.getElementById('wae-toast').textContent : ''"
      );
      checks.revoked = await evaluate(
        options,
        `(async () => { const d = await chrome.storage.local.get('wae.revoked'); return d['wae.revoked'] || []; })()`
      );
      checks.revokedListed = await evaluate(
        options,
        "document.querySelectorAll('#revoked-list .item').length"
      );
      checks.recoveredText = await evaluate(
        page,
        "(() => { const el = document.querySelector('[data-id=\\\"false_bob@c.us_REVOKED\\\"] .wae-recovered-text'); return el ? el.textContent : ''; })()"
      );
      checks.recoveredBadge = await evaluate(
        page,
        "!!document.querySelector('[data-id=\\\"false_bob@c.us_REVOKED\\\"] .wae-recovered-badge')"
      );

      checks.viewerOpen = await evaluate(
        options,
        `(async () => {
          const tabs = await chrome.tabs.query({});
          const wa = tabs.find((t) => t.url && t.url.indexOf('web.whatsapp.com') !== -1);
          if (!wa) return null;
          return await chrome.tabs.sendMessage(wa.id, { type: 'wae:open-recovered' });
        })()`
      );
      await sleep(800);
      checks.viewerVisible = await evaluate(
        page,
        "(() => { const h = document.getElementById('wae-recovered-host'); return !!h && getComputedStyle(h).display !== 'none'; })()"
      );
      checks.viewerHasBody = await evaluate(
        page,
        "(() => { const h = document.getElementById('wae-recovered-host'); if (!h || !h.shadowRoot) return false; return h.shadowRoot.textContent.indexOf('secret body') !== -1; })()"
      );

      // Only status view blocked, everything else passes through.
      await evaluate(
        options,
        `(async () => { await WAE.storage.patchSettings({
          privacy: {
            ghostMode: false,
            hideStatusView: true,
            hideReadReceipts: false,
            hideTyping: false,
            freezeLastSeen: false,
            alwaysOnline: false
          }
        }); return true; })()`
      );
      await sleep(1000);

      checks.selectiveCalls = await evaluate(
        page,
        `(async () => {
          window.__wppCalls = [];
          await window.WPP.whatsapp.functions.markChatRead({}, {});
          new window.WPP.whatsapp.StatusV3Model().sendReadStatus();
          await window.WPP.whatsapp.ChatPresence.markComposing({});
          window.WPP.whatsapp.ChatPresence.sendPresenceUnavailable();
          return window.__wppCalls.slice();
        })()`
      );

      // Anti-disappearing messages.
      await evaluate(
        options,
        `(async () => { await WAE.storage.patchSettings({ privacy: { antiDisappearing: true } }); return true; })()`
      );
      await sleep(1000);
      checks.antiDisappearingOn = await evaluate(
        page,
        `(() => {
          window.__wppCalls = [];
          const expired = new window.WPP.whatsapp.MsgModel().isExpired();
          const chat = new window.WPP.whatsapp.ChatModel();
          chat.removeMsg({ isEphemeral: true, marker: 'ephemeral' });
          chat.removeMsg({ isEphemeral: false, marker: 'normal' });
          const collection = new window.WPP.whatsapp.MsgCollection();
          collection.removeFromCollection({ isEphemeral: true, marker: 'ephemeral' });
          collection.removeFromCollection({ isEphemeral: false, marker: 'normal' });
          return { expired, calls: window.__wppCalls.slice() };
        })()`
      );

      await evaluate(
        options,
        `(async () => { await WAE.storage.patchSettings({ privacy: { antiDisappearing: false } }); return true; })()`
      );
      await sleep(800);
      checks.antiDisappearingOff = await evaluate(
        page,
        `(() => {
          window.__wppCalls = [];
          const expired = new window.WPP.whatsapp.MsgModel().isExpired();
          const collection = new window.WPP.whatsapp.MsgCollection();
          collection.removeFromCollection({ isEphemeral: true, marker: 'ephemeral' });
          return { expired, calls: window.__wppCalls.slice() };
        })()`
      );

      // Read receipts only after reply.
      await evaluate(
        options,
        `(async () => { await WAE.storage.patchSettings({ privacy: {
          ghostMode: false,
          hideReadReceipts: false,
          readReceiptOnReply: true,
          hideStatusView: false,
          hideTyping: false,
          freezeLastSeen: false,
          alwaysOnline: false,
          antiDisappearing: false
        } }); return true; })()`
      );
      await sleep(1000);
      checks.receiptOnReplyPatch = await evaluate(
        page,
        "window.__WAE_DEEP ? window.__WAE_DEEP.status().patches.readReceiptOnReply : null"
      );
      checks.receiptOnReplyBlocked = await evaluate(
        page,
        `(async () => {
          window.__wppCalls = [];
          await window.WPP.whatsapp.functions.markChatRead(
            { id: { user: 'bob', server: 'c.us' } },
            {}
          );
          return window.__wppCalls.slice();
        })()`
      );
      checks.receiptOnReply = await evaluate(
        page,
        `(async () => {
          window.__wppCalls = [];
          window.__wppHandlers['chat.new_message']({
            fromMe: true,
            to: { user: 'bob', server: 'c.us' },
            id: { fromMe: true, remote: { user: 'bob', server: 'c.us' } }
          });
          await new Promise((resolve) => setTimeout(resolve, 400));
          return window.__wppCalls.slice();
        })()`
      );

      // Played receipts: view-once and voice notes are blocked, normal media passes.
      await evaluate(
        options,
        `(async () => { await WAE.storage.patchSettings({ privacy: {
          ghostMode: false,
          hideReadReceipts: false,
          readReceiptOnReply: false,
          hideStatusView: false,
          hideTyping: false,
          hideOnceSeen: true,
          hideAudioSeen: true,
          freezeLastSeen: false,
          alwaysOnline: false,
          antiDisappearing: false
        } }); return true; })()`
      );
      await sleep(1000);
      checks.playedReceipts = await evaluate(
        page,
        `(async () => {
          window.__wppCalls = [];
          const fn = window.WPP.whatsapp.functions.markPlayed;
          const once = fn({ isViewOnce: true, type: 'image' });
          const voice = fn({ type: 'ptt' });
          fn({ type: 'image' });
          await new Promise((resolve) => setTimeout(resolve, 100));
          return {
            onceBlocked: once === undefined,
            voiceBlocked: voice === undefined,
            calls: window.__wppCalls.slice()
          };
        })()`
      );

      // Manual mark read through the deep command used by the W panel.
      checks.markRead = await evaluate(
        page,
        `(async () => {
          window.__wppCalls = [];
          window.__markReply = null;
          const onMsg = (event) => {
            if (event.data && event.data.source === 'wae-page' && event.data.replyTo === 'mr1') {
              window.__markReply = event.data.payload;
            }
          };
          window.addEventListener('message', onMsg);
          window.postMessage({ source: 'wae-content', type: 'deep-mark-read', payload: null, id: 'mr1' }, '*');
          await new Promise((resolve) => setTimeout(resolve, 800));
          window.removeEventListener('message', onMsg);
          return { reply: window.__markReply, calls: window.__wppCalls.slice() };
        })()`
      );

      // Hide delivered receipts.
      await evaluate(
        options,
        `(async () => { await WAE.storage.patchSettings({ privacy: { hideDelivered: true } }); return true; })()`
      );
      await sleep(900);
      checks.deliveryBlocked = await evaluate(
        page,
        `(async () => {
          window.__wppCalls = [];
          window.__mockDeliveryModule.sendDeliveryReceiptsAfterDecryption();
          await new Promise((resolve) => setTimeout(resolve, 200));
          return window.__wppCalls.slice();
        })()`
      );
      await evaluate(
        options,
        `(async () => { await WAE.storage.patchSettings({ privacy: { hideDelivered: false } }); return true; })()`
      );
      await sleep(700);
      checks.deliveryAllowed = await evaluate(
        page,
        `(async () => {
          window.__wppCalls = [];
          window.__mockDeliveryModule.sendDeliveryReceiptsAfterDecryption();
          await new Promise((resolve) => setTimeout(resolve, 200));
          return window.__wppCalls.slice();
        })()`
      );

      // Remove forward limit.
      await evaluate(
        options,
        `(async () => { await WAE.storage.patchSettings({ tools: { removeForwardLimit: true } }); return true; })()`
      );
      await sleep(800);
      checks.forwardLimitOn = await evaluate(
        page,
        `(() => { window.__wppCalls = []; window.__WAE_DEEP.apply(); return window.__wppCalls.slice(); })()`
      );
      await evaluate(
        options,
        `(async () => { await WAE.storage.patchSettings({ tools: { removeForwardLimit: false } }); return true; })()`
      );
      await sleep(800);
      checks.forwardLimitOff = await evaluate(
        page,
        `(() => { window.__wppCalls = []; window.__WAE_DEEP.apply(); return window.__wppCalls.slice(); })()`
      );

      // Remove pinned chat limit.
      await evaluate(
        options,
        `(async () => { await WAE.storage.patchSettings({ tools: { removePinLimit: true } }); return true; })()`
      );
      await sleep(800);
      checks.pinLimitOn = await evaluate(
        page,
        `(() => { window.__WAE_DEEP.apply(); return window.__mockPinLimits.MAX_PINNED_CHATS; })()`
      );
      await evaluate(
        options,
        `(async () => { await WAE.storage.patchSettings({ tools: { removePinLimit: false } }); return true; })()`
      );
      await sleep(800);
      checks.pinLimitOff = await evaluate(
        page,
        `(() => { window.__WAE_DEEP.apply(); return window.__mockPinLimits.MAX_PINNED_CHATS; })()`
      );

      // Sticker send confirmation.
      await evaluate(
        options,
        `(async () => { await WAE.storage.patchSettings({ tools: { confirmSticker: true } }); return true; })()`
      );
      await sleep(800);
      checks.stickerConfirm = await evaluate(
        page,
        `(async () => {
          window.__stickerSent = 0;
          document.getElementById('mock-sticker').click();
          await new Promise((resolve) => setTimeout(resolve, 300));
          const host = document.getElementById('wae-sticker-host');
          const shown = !!host && getComputedStyle(host).display === 'block';
          const before = window.__stickerSent;
          if (shown) host.shadowRoot.getElementById('send').click();
          await new Promise((resolve) => setTimeout(resolve, 400));
          const afterSend = window.__stickerSent;

          document.getElementById('mock-sticker').click();
          await new Promise((resolve) => setTimeout(resolve, 300));
          if (host && host.shadowRoot) host.shadowRoot.getElementById('cancel').click();
          await new Promise((resolve) => setTimeout(resolve, 300));
          return { shown, before, afterSend, afterCancel: window.__stickerSent };
        })()`
      );

      // Double-click to react.
      await evaluate(
        options,
        `(async () => { await WAE.storage.patchSettings({ tools: {
          doubleClickReact: true,
          doubleClickEmoji: '🔥'
        } }); return true; })()`
      );
      await sleep(800);
      checks.doubleClickReact = await evaluate(
        page,
        `(async () => {
          window.__wppCalls = [];
          const row = document.querySelector('#main [data-id="false_dave@c.us_EDIT"]');
          row.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
          await new Promise((resolve) => setTimeout(resolve, 700));
          return {
            calls: window.__wppCalls.slice(),
            toast: document.getElementById('wae-toast')
              ? document.getElementById('wae-toast').textContent
              : ''
          };
        })()`
      );

      // Status anti-revoke captures the message before the revoke removes it.
      await evaluate(
        options,
        `(async () => { await WAE.storage.patchSettings({ tools: { antiRevokeStatus: true } }); return true; })()`
      );
      await sleep(1000);
      checks.statusRevoke = await evaluate(
        page,
        `(async () => {
          const status = new window.WPP.whatsapp.StatusV3Model({ user: 'alice', server: 'c.us' });
          status.msgs = [{
            id: { toString: () => 'status1' },
            type: 'chat',
            body: 'deleted status',
            t: 1700000000
          }];
          window.__wppCalls = [];
          status.revokeMsgs(['status1']);
          await new Promise((resolve) => setTimeout(resolve, 600));
          return {
            calls: window.__wppCalls.slice(),
            events: window.__WAE_DEEP.state.events.slice(-3)
          };
        })()`
      );

      await evaluate(
        options,
        `(async () => { await WAE.storage.patchSettings({ tools: { toastViewedStatus: true } }); return true; })()`
      );
      await sleep(800);
      checks.statusViewToast = await evaluate(
        page,
        `(async () => {
          const status = new window.WPP.whatsapp.StatusV3Model({ user: 'me', server: 'c.us' });
          status.handleReadStatus({ user: 'hasan', server: 'c.us' });
          await new Promise((resolve) => setTimeout(resolve, 500));
          return document.getElementById('wae-toast')
            ? document.getElementById('wae-toast').textContent
            : '';
        })()`
      );

      // Per-contact privacy.
      await evaluate(
        options,
        `(async () => {
          await WAE.storage.patchSettings({ privacy: {
            ghostMode: false,
            hideReadReceipts: false,
            readReceiptOnReply: false,
            hideStatusView: false,
            hideTyping: false,
            hideOnceSeen: false,
            hideAudioSeen: false,
            freezeLastSeen: false,
            alwaysOnline: false,
            antiDisappearing: false
          } });
          await chrome.storage.local.set({ 'wae.contactPrivacy': {
            'bob@c.us': {
              hideSeen: true,
              hideTyping: true,
              hideRecording: true,
              hideStatusView: true
            }
          } });
          return true;
        })()`
      );
      await sleep(1200);
      checks.contactCount = await evaluate(
        page,
        "window.__WAE_DEEP ? window.__WAE_DEEP.status().contacts : -1"
      );
      checks.contactPrivacy = await evaluate(
        page,
        `(async () => {
          window.__wppCalls = [];
          const bob = { id: { user: 'bob', server: 'c.us' } };
          const carol = { id: { user: 'carol', server: 'c.us' } };

          await window.WPP.whatsapp.functions.markChatRead(bob, {});
          await window.WPP.whatsapp.ChatPresence.markComposing(bob);
          await window.WPP.whatsapp.ChatPresence.markRecording(bob);
          new window.WPP.whatsapp.StatusV3Model({ user: 'bob', server: 'c.us' }).sendReadStatus();
          const bobCalls = window.__wppCalls.slice();

          window.__wppCalls = [];
          await window.WPP.whatsapp.functions.markChatRead(carol, {});
          await window.WPP.whatsapp.ChatPresence.markComposing(carol);
          await window.WPP.whatsapp.ChatPresence.markRecording(carol);
          new window.WPP.whatsapp.StatusV3Model({ user: 'carol', server: 'c.us' }).sendReadStatus();
          const carolCalls = window.__wppCalls.slice();

          window.__wppCalls = [];
          await window.WPP.whatsapp.functions.markChatRead(
            { id: { _serialized: 'bob@lid' } },
            {}
          );
          return {
            bob: bobCalls,
            carol: carolCalls,
            bobLid: window.__wppCalls.slice()
          };
        })()`
      );

      // Media download: view-once button and status bulk download.
      await evaluate(
        options,
        `(async () => { await WAE.storage.patchSettings({ tools: { mediaDownload: true } }); return true; })()`
      );
      await sleep(2500);

      checks.viewOnceButton = await evaluate(
        page,
        "!!document.querySelector('[data-id=\\\"false_carol@c.us_VO\\\"] .wae-media-save')"
      );
      if (checks.viewOnceButton) {
        await evaluate(
          page,
          "document.querySelector('[data-id=\\\"false_carol@c.us_VO\\\"] .wae-media-save').click()"
        );
        await sleep(1500);
        checks.viewOnceDownloaded = await evaluate(
          page,
          "window.__wppDownloads.indexOf('false_carol@c.us_VO') !== -1"
        );
        checks.viewOnceToast = await evaluate(
          page,
          "document.getElementById('wae-toast') ? document.getElementById('wae-toast').textContent : ''"
        );
        await sleep(800);
        checks.viewAgainButton = await evaluate(
          page,
          "!!document.querySelector('[data-id=\\\"false_carol@c.us_VO\\\"] .wae-media-view')"
        );
        if (checks.viewAgainButton) {
          await evaluate(
            page,
            "document.querySelector('[data-id=\\\"false_carol@c.us_VO\\\"] .wae-media-view').click()"
          );
          await sleep(900);
          checks.viewAgainOpen = await evaluate(
            page,
            `(() => {
              const host = document.getElementById('wae-viewonce-host');
              if (!host || !host.shadowRoot) return false;
              return (
                getComputedStyle(host).display === 'block' &&
                !!host.shadowRoot.querySelector('.media img, .media video')
              );
            })()`
          );
          await evaluate(
            page,
            "(() => { const h = document.getElementById('wae-viewonce-host'); if (h && h.shadowRoot) h.shadowRoot.getElementById('close').click(); })()"
          );
          checks.viewAgainClosed = await evaluate(
            page,
            "(() => { const h = document.getElementById('wae-viewonce-host'); return !!h && getComputedStyle(h).display === 'none'; })()"
          );
          checks.mediaList = await evaluate(
            options,
            `(async () => {
              const tabs = await chrome.tabs.query({});
              const wa = tabs.find((tab) => tab.url && tab.url.indexOf('web.whatsapp.com') !== -1);
              if (!wa) return null;
              return await chrome.tabs.sendMessage(wa.id, { type: 'wae:media-list' });
            })()`
          );
        }
      }

      checks.videoNoteButton = await evaluate(
        page,
        "!!document.querySelector('[data-id=\\\"false_erin@c.us_PTV\\\"] .wae-media-save')"
      );
      if (checks.videoNoteButton) {
        await evaluate(
          page,
          "document.querySelector('[data-id=\\\"false_erin@c.us_PTV\\\"] .wae-media-save').click()"
        );
        await sleep(1500);
        checks.videoNoteDownloaded = await evaluate(
          page,
          "window.__wppDownloads.indexOf('false_erin@c.us_PTV') !== -1"
        );
        checks.videoNoteToast = await evaluate(
          page,
          "document.getElementById('wae-toast') ? document.getElementById('wae-toast').textContent : ''"
        );
      }

      // Auto-download view-once media when a new message arrives.
      await evaluate(
        options,
        `(async () => { await WAE.storage.patchSettings({ tools: {
          mediaDownload: true,
          autoDownloadViewOnce: true
        } }); return true; })()`
      );
      await sleep(900);
      checks.autoViewOnce = await evaluate(
        page,
        `(async () => {
          window.__wppDownloads = [];
          window.__wppHandlers['chat.new_message']({
            id: {
              id: 'AUTO',
              remote: { user: 'frank', server: 'c.us' },
              fromMe: false,
              _serialized: 'false_frank@c.us_AUTO'
            },
            isViewOnce: true,
            type: 'image',
            mimetype: 'image/jpeg',
            filename: 'auto.jpg',
            body: 'auto view once',
            t: Math.floor(Date.now() / 1000)
          });
          await new Promise((resolve) => setTimeout(resolve, 1800));
          return {
            downloads: window.__wppDownloads.slice(),
            toast: document.getElementById('wae-toast')
              ? document.getElementById('wae-toast').textContent
              : ''
          };
        })()`
      );
      await sleep(2500);
      checks.autoViewAgain = await evaluate(
        page,
        "!!document.querySelector('[data-id=\\\"false_frank@c.us_AUTO\\\"] .wae-media-view')"
      );

      // Status viewer menu injection.
      await evaluate(
        page,
        `(() => {
          const img = document.getElementById('mock-status-media');
          img.src = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
          document.getElementById('mock-status-viewer').style.display = 'block';
          document.getElementById('mock-status-menu').style.display = 'block';
          return true;
        })()`
      );
      await sleep(1200);
      checks.statusMenuInjected = await evaluate(
        page,
        "!!document.querySelector('#mock-status-menu [aria-label=\\\"Save status\\\"]')"
      );
      checks.statusCopyInjected = await evaluate(
        page,
        "!!document.querySelector('#mock-status-menu [aria-label=\\\"Copy caption\\\"]')"
      );
      if (checks.statusMenuInjected) {
        await evaluate(
          page,
          "document.querySelector('#mock-status-menu [aria-label=\\\"Save status\\\"]').click()"
        );
        await sleep(1200);
        checks.statusSavedToast = await evaluate(
          page,
          "document.getElementById('wae-toast') ? document.getElementById('wae-toast').textContent : ''"
        );
      }
      if (checks.statusCopyInjected) {
        await evaluate(
          page,
          "document.querySelector('#mock-status-menu [aria-label=\\\"Copy caption\\\"]').click()"
        );
        await sleep(500);
        checks.statusCopyToast = await evaluate(
          page,
          "document.getElementById('wae-toast') ? document.getElementById('wae-toast').textContent : ''"
        );
      }
      await evaluate(
        page,
        "document.getElementById('mock-status-viewer').style.display='none'; document.getElementById('mock-status-menu').style.display='none';"
      );

      // Edited message history.
      await evaluate(
        page,
        `window.__wppHandlers['chat.msg_edited']({
          chat: { user: 'dave', server: 'c.us' },
          id: 'false_dave@c.us_EDIT',
          msg: {
            body: 'edited text',
            type: 'chat',
            t: 1700000001,
            sender: { user: 'dave', server: 'c.us' }
          }
        })`
      );
      await sleep(1200);
      checks.editHistoryText = await evaluate(
        page,
        "(() => { const el = document.querySelector('[data-id=\\\"false_dave@c.us_EDIT\\\"] .wae-edit-history'); return el ? el.textContent : ''; })()"
      );
      checks.editStored = await evaluate(
        options,
        `(async () => { const d = await chrome.storage.local.get('wae.edits'); return d['wae.edits'] || []; })()`
      );
      checks.editListed = await evaluate(
        options,
        "document.querySelectorAll('#edits-list .item').length"
      );
      await sleep(2200);
      checks.editToastHidden = await evaluate(
        page,
        "(() => { const el = document.getElementById('wae-toast'); return el ? getComputedStyle(el).opacity : ''; })()"
      );

      await evaluate(
        options,
        "chrome.runtime.sendMessage({ type: 'wae:open-options' }).catch(() => null)"
      );
      await sleep(700);
      const targets = await (await fetch(CDP + "/json/list")).json();
      checks.backgroundRunning = targets.some(
        (t) => t.type === "service_worker" && t.url.includes("/src/background/index.js")
      );

      options.close();
    }

    const errors = page.events.filter(
      (e) =>
        e.method === "Runtime.exceptionThrown" ||
        (e.method === "Log.entryAdded" && e.params.entry.level === "error")
    );
    checks.pageErrors = errors.length;

    console.log(JSON.stringify(checks, null, 2));

    const ok =
      checks.styleInjected &&
      checks.fabInjected &&
      checks.bridgeReady &&
      checks.bridgeModules >= 2 &&
      checks.extensionId &&
      checks.optionsTitle === "WaEnhancer Web settings" &&
      checks.optionFields > 20 &&
      checks.channelsHidden &&
      checks.channelsIconHidden &&
      checks.navChannelsHidden &&
      checks.archivedHidden &&
      checks.metaAiHidden &&
      checks.forwardedHidden &&
      checks.channelRecsHidden &&
      checks.communitiesHidden &&
      checks.presenceOnline &&
      checks.presenceOnline.dot === true &&
      checks.presenceOnline.text === true &&
      typeof checks.presenceOnline.toast === "string" &&
      checks.presenceOnline.toast.indexOf("online") !== -1 &&
      checks.presenceOffline &&
      typeof checks.ackToast === "string" &&
      checks.ackToast.indexOf("read") !== -1 &&
      checks.reloadButton &&
      checks.homeProfile &&
      checks.homeProfile.name === "Test User" &&
      checks.homeProfile.bio === "Test bio" &&
      checks.profileRingHidden &&
      checks.chatBadges &&
      checks.chatBadges.admin === "Admin" &&
      checks.chatBadges.broadcast === "Broadcast" &&
      checks.audioSpeed === 2 &&
      checks.filterUnread &&
      checks.filterUnread.hasanHidden === true &&
      checks.filterUnread.updatesHidden === false &&
      checks.filterGroups &&
      checks.filterGroups.hasanHidden === false &&
      checks.filterGroups.updatesHidden === true &&
      checks.seeMoreClicks >= 1 &&
      typeof checks.timestampExtra === "string" &&
      checks.timestampExtra.indexOf("WAE") !== -1 &&
      checks.rowChatId === "hasan@c.us" &&
      checks.messageMenu &&
      checks.messageMenu.injected === true &&
      checks.messageMenu.open === true &&
      checks.headerPrivacy &&
      checks.headerPrivacy.injected === true &&
      checks.headerPrivacy.open === true &&
      checks.health &&
      Array.isArray(checks.health.checks) &&
      checks.health.checks.some((check) => check.name === "Chat list" && check.ok) &&
      checks.timestamp === "2:23 PM" &&
      checks.blur &&
      checks.lockOverlay &&
      checks.unlockResult &&
      checks.unlockResult.ok &&
      checks.unlocked &&
      checks.waJsVendored &&
      checks.waJsVersion === "4.8.6" &&
      checks.deepReady &&
      checks.deepComplete &&
      checks.deepPatches >= 11 &&
      Array.isArray(checks.ghostCalls) &&
      checks.ghostCalls.length === 0 &&
      typeof checks.revokeToast === "string" &&
      checks.revokeToast.indexOf("Deleted from") !== -1 &&
      checks.revokeToast.indexOf("secret body") !== -1 &&
      Array.isArray(checks.revoked) &&
      checks.revoked[0] &&
      checks.revoked[0].body === "secret body" &&
      checks.revokedListed >= 1 &&
      checks.recoveredText === "secret body" &&
      checks.recoveredBadge &&
      checks.viewerOpen &&
      checks.viewerOpen.ok &&
      checks.viewerVisible &&
      checks.viewerHasBody &&
      Array.isArray(checks.selectiveCalls) &&
      JSON.stringify(checks.selectiveCalls) ===
        JSON.stringify(["markChatRead", "markComposing", "sendPresenceUnavailable"]) &&
      checks.antiDisappearingOn &&
      checks.antiDisappearingOn.expired === false &&
      JSON.stringify(checks.antiDisappearingOn.calls) ===
        JSON.stringify(["removeMsg:normal", "removeFromCollection:normal"]) &&
      checks.antiDisappearingOff &&
      checks.antiDisappearingOff.expired === true &&
      JSON.stringify(checks.antiDisappearingOff.calls) ===
        JSON.stringify(["isExpired", "removeFromCollection:ephemeral"]) &&
      checks.playedReceipts &&
      checks.playedReceipts.onceBlocked === true &&
      checks.playedReceipts.voiceBlocked === true &&
      JSON.stringify(checks.playedReceipts.calls) === JSON.stringify(["markPlayed:image"]) &&
      checks.markRead &&
      checks.markRead.reply &&
      checks.markRead.reply.ok === true &&
      JSON.stringify(checks.markRead.calls) === JSON.stringify(["markIsRead:bob@c.us"]) &&
      Array.isArray(checks.deliveryBlocked) &&
      checks.deliveryBlocked.indexOf("deliveryReceipt") === -1 &&
      Array.isArray(checks.deliveryAllowed) &&
      checks.deliveryAllowed.indexOf("deliveryReceipt") !== -1 &&
      Array.isArray(checks.forwardLimitOn) &&
      checks.forwardLimitOn.indexOf("setLimit:maxShare:999") !== -1 &&
      Array.isArray(checks.forwardLimitOff) &&
      checks.forwardLimitOff.indexOf("setLimit:maxShare:5") !== -1 &&
      checks.pinLimitOn === 999 &&
      checks.pinLimitOff === 3 &&
      checks.stickerConfirm &&
      checks.stickerConfirm.shown === true &&
      checks.stickerConfirm.before === 0 &&
      checks.stickerConfirm.afterSend === 1 &&
      checks.stickerConfirm.afterCancel === 1 &&
      checks.doubleClickReact &&
      Array.isArray(checks.doubleClickReact.calls) &&
      checks.doubleClickReact.calls.indexOf("reaction:false_dave@c.us_EDIT:🔥") !== -1 &&
      typeof checks.doubleClickReact.toast === "string" &&
      checks.doubleClickReact.toast.indexOf("Reacted") !== -1 &&
      checks.statusRevoke &&
      checks.statusRevoke.events.some(
        (event) => event.kind === "status" && event.body === "deleted status"
      ) &&
      typeof checks.statusViewToast === "string" &&
      checks.statusViewToast.toLowerCase().indexOf("viewed") !== -1 &&
      checks.receiptOnReplyPatch &&
      checks.receiptOnReplyPatch.ok &&
      JSON.stringify(checks.receiptOnReplyBlocked) === JSON.stringify([]) &&
      Array.isArray(checks.receiptOnReply) &&
      checks.receiptOnReply.indexOf("markIsRead:bob@c.us") !== -1 &&
      checks.receiptOnReply.indexOf("markChatRead") === -1 &&
      checks.contactCount === 1 &&
      checks.contactPrivacy &&
      JSON.stringify(checks.contactPrivacy.bob) === JSON.stringify([]) &&
      JSON.stringify(checks.contactPrivacy.carol) ===
        JSON.stringify([
          "markChatRead",
          "markComposing",
          "markRecording",
          "sendReadStatus"
        ]) &&
      Array.isArray(checks.contactPrivacy.bobLid) &&
      checks.contactPrivacy.bobLid.length === 0 &&
      checks.viewOnceButton &&
      checks.viewOnceDownloaded &&
      typeof checks.viewOnceToast === "string" &&
      checks.viewOnceToast.indexOf("Saved") !== -1 &&
      checks.viewAgainButton &&
      checks.viewAgainOpen &&
      checks.viewAgainClosed &&
      checks.mediaList &&
      checks.mediaList.ok &&
      Array.isArray(checks.mediaList.items) &&
      checks.mediaList.items.some((item) => item.name === "vo.jpg") &&
      checks.videoNoteButton &&
      checks.videoNoteDownloaded &&
      typeof checks.videoNoteToast === "string" &&
      checks.videoNoteToast.indexOf("Saved") !== -1 &&
      checks.autoViewOnce &&
      checks.autoViewOnce.downloads.indexOf("false_frank@c.us_AUTO") !== -1 &&
      typeof checks.autoViewOnce.toast === "string" &&
      checks.autoViewOnce.toast.indexOf("Auto-saved") !== -1 &&
      checks.autoViewAgain &&
      checks.statusMenuInjected &&
      checks.statusCopyInjected &&
      typeof checks.statusCopyToast === "string" &&
      checks.statusCopyToast.toLowerCase().indexOf("caption") !== -1 &&
      typeof checks.statusSavedToast === "string" &&
      checks.statusSavedToast.indexOf("Status saved") !== -1 &&
      typeof checks.editHistoryText === "string" &&
      checks.editHistoryText.indexOf("original text") !== -1 &&
      Array.isArray(checks.editStored) &&
      checks.editStored[0] &&
      checks.editStored[0].oldBody === "original text" &&
      checks.editStored[0].newBody === "edited text" &&
      checks.editListed >= 1 &&
      checks.editToastHidden === "0" &&
      checks.backgroundRunning &&
      checks.pageErrors === 0;

    if (!ok) {
      console.error("\n[FAIL] load test failed");
      if (chromeLog) console.error(chromeLog.slice(-3000));
      process.exitCode = 1;
    } else {
      console.log("\n[PASS] extension loaded and features applied");
    }

    page.close();
  } finally {
    chrome.kill("SIGTERM");
    server.close();
  }
}

run().catch((err) => {
  console.error("[FAIL]", err);
  process.exit(1);
});
