/*
 * Live smoke test against the real https://web.whatsapp.com/.
 *
 * This does not log in. It verifies that Chrome/Chromium actually injects the
 * extension into the real page, that the packaged wa-js bundle initialises, and
 * that the options page and recovered viewer work. Deep patches may be
 * incomplete on the QR screen because WhatsApp has not loaded its chat modules.
 *
 * Run:
 *   HEADLESS=0 xvfb-run -a node test/live-smoke.js
 *
 * Environment: CHROME_BIN, LIVE_CDP_PORT (9666), HEADLESS.
 */
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");

const EXT = path.resolve(__dirname, "..");
// Keep the browser profile out of the extension folder.
const TMP =
  process.env.WAE_TEST_TMP || path.join(os.tmpdir(), "waenhancer-web-live");
const CDP_PORT = Number(process.env.LIVE_CDP_PORT || 9666);
const CDP = "http://127.0.0.1:" + CDP_PORT;
const LIVE_URL = "https://web.whatsapp.com/";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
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

  send(method, params, timeoutMs) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params: params || {} }));
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error("timeout: " + method));
        }
      }, timeoutMs || 15000);
    });
  }

  close() {
    this.ws.close();
  }
}

async function evaluate(cdp, expression, timeoutMs) {
  const result = await cdp.send(
    "Runtime.evaluate",
    {
      expression,
      returnByValue: true,
      awaitPromise: true
    },
    timeoutMs
  );
  if (result.exceptionDetails) {
    return { error: result.exceptionDetails.text };
  }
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
  await cdp.send("Log.enable");
  return cdp;
}

async function waitFor(cdp, expression, attempts, delay) {
  for (let i = 0; i < attempts; i += 1) {
    const value = await evaluate(cdp, expression);
    if (value) return value;
    await sleep(delay);
  }
  return null;
}

async function run() {
  fs.mkdirSync(TMP, { recursive: true });
  const profile = path.join(TMP, "live-profile");
  fs.rmSync(profile, { recursive: true, force: true });

  const args = [
    "--no-sandbox",
    "--disable-gpu",
    "--remote-debugging-port=" + CDP_PORT,
    "--user-data-dir=" + profile,
    "--disable-extensions-except=" + EXT,
    "--load-extension=" + EXT,
    "--enable-logging=stderr",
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

  let page = null;
  try {
    await waitForCdp();
    page = await openTarget("about:blank");
    await page.send("Page.navigate", { url: LIVE_URL });

    const ready = await waitFor(
      page,
      "document.readyState === 'complete'",
      120,
      500
    );
    console.log("[info] page complete:", !!ready);
    const appLoaded = await waitFor(
      page,
      "!!document.querySelector('#app') || !!document.querySelector('[data-testid=\"qrcode\"]') || document.body.innerText.length > 40",
      60,
      500
    );
    console.log("[info] app shell:", !!appLoaded);

    /*
     * The deep layer is injected only after the chat list appears, because
     * wa-js makes WhatsApp Web's module loader instantiate every module and the
     * tab freezes on the QR screen. On the login screen we therefore expect no
     * wa-js and a responsive page.
     */
    const wpp = await evaluate(page, "!!window.WPP");
    const lag = await evaluate(
      page,
      `(async () => {
        const t = performance.now();
        await new Promise((resolve) => setTimeout(resolve, 0));
        return Math.round(performance.now() - t);
      })()`
    );
    console.log("[info] wa-js present before login:", wpp, "| main thread lag:", lag, "ms");
    await sleep(2500);

    const checks = {
      url: await evaluate(page, "location.href"),
      title: await evaluate(page, "document.title"),
      styleInjected: await evaluate(
        page,
        "!!document.getElementById('wae-appearance')"
      ),
      fabInjected: await evaluate(
        page,
        "!!document.getElementById('wae-fab-host')"
      ),
      bridgeExists: await evaluate(page, "!!window.__WAE"),
      bridgeDiag: await evaluate(
        page,
        "window.__WAE ? window.__WAE.diag() : null"
      ),
      wppLoaded: !!wpp,
      wppVersion: await evaluate(
        page,
        "window.WPP ? window.WPP.version || null : null"
      ),
      mainThreadLagMs: lag,
      deepExists: await evaluate(page, "!!window.__WAE_DEEP"),
      deepStatus: await evaluate(
        page,
        "window.__WAE_DEEP ? window.__WAE_DEEP.status() : null"
      ),
      msgModelExists: await evaluate(
        page,
        "!!(window.WPP && window.WPP.whatsapp && window.WPP.whatsapp.MsgModel)"
      ),
      msgModelIsExpiredType: await evaluate(
        page,
        "(window.WPP && window.WPP.whatsapp && window.WPP.whatsapp.MsgModel && window.WPP.whatsapp.MsgModel.prototype) ? typeof window.WPP.whatsapp.MsgModel.prototype.isExpired : 'missing'"
      ),
      msgExports: await evaluate(
        page,
        "window.WPP && window.WPP.whatsapp ? Object.keys(window.WPP.whatsapp).filter((k) => /msg/i.test(k)).sort() : []"
      ),
      msgProtoExpireKeys: await evaluate(
        page,
        `(() => {
          const names = new Set();
          let proto = window.WPP && window.WPP.whatsapp && window.WPP.whatsapp.MsgModel && window.WPP.whatsapp.MsgModel.prototype;
          while (proto) {
            Object.getOwnPropertyNames(proto).forEach((name) => names.add(name));
            proto = Object.getPrototypeOf(proto);
          }
          return Array.from(names).filter((name) => /expir|timer|disappear|ephemeral/i.test(name)).sort();
        })()`
      ),
      msgCollectionRemoveType: await evaluate(
        page,
        "window.WPP && window.WPP.whatsapp && window.WPP.whatsapp.MsgCollection && window.WPP.whatsapp.MsgCollection.prototype ? typeof window.WPP.whatsapp.MsgCollection.prototype.removeFromCollection : 'missing'"
      ),
      chatRemoveType: await evaluate(
        page,
        "window.WPP && window.WPP.whatsapp && window.WPP.whatsapp.ChatModel && window.WPP.whatsapp.ChatModel.prototype ? typeof window.WPP.whatsapp.ChatModel.prototype.removeMsg : 'missing'"
      ),
      disappearFunctions: await evaluate(
        page,
        "window.WPP && window.WPP.whatsapp && window.WPP.whatsapp.functions ? Object.keys(window.WPP.whatsapp.functions).filter((k) => /expir|ephemeral|disappear/i.test(k)).sort() : []"
      ),
      bodyClass: await evaluate(page, "document.body.className"),
      qrOrLogin:
        (await evaluate(
          page,
          "/(scan|qr|log in|link with phone|connect your phone)/i.test(document.body.innerText)"
        )) || false
    };

    const contextEvent = page.events.find(
      (e) =>
        e.method === "Runtime.executionContextCreated" &&
        e.params.context.origin &&
        e.params.context.origin.startsWith("chrome-extension://")
    );
    let extensionId = contextEvent
      ? new URL(contextEvent.params.context.origin).host
      : "";
    if (!extensionId) {
      const targets = await (await fetch(CDP + "/json/list")).json();
      const worker = targets.find(
        (t) =>
          t.type === "service_worker" &&
          t.url.includes("/src/background/index.js")
      );
      if (worker) extensionId = new URL(worker.url).host;
    }
    checks.extensionId = extensionId;

    if (extensionId) {
      const options = await openTarget(
        "chrome-extension://" + extensionId + "/src/options/options.html"
      );
      await sleep(1800);
      checks.optionsTitle = await evaluate(options, "document.title");
      checks.optionFields = await evaluate(
        options,
        "document.querySelectorAll('[data-path]').length"
      );

      checks.viewerReply = await evaluate(
        options,
        `(async () => {
          const tabs = await chrome.tabs.query({});
          const wa = tabs.find((t) => t.url && t.url.indexOf('web.whatsapp.com') !== -1);
          if (!wa) return null;
          return await chrome.tabs.sendMessage(wa.id, { type: 'wae:open-recovered' });
        })()`
      );
      await sleep(900);
      checks.viewerVisible = await evaluate(
        page,
        "(() => { const h = document.getElementById('wae-recovered-host'); return !!h && getComputedStyle(h).display !== 'none'; })()"
      );

      /*
       * Optional: force the deep injection on the QR screen to prove the
       * on-demand path works. This is slow because wa-js walks the module
       * registry, so it is opt in.
       */
      if (process.env.FORCE_DEEP === "1") {
        const injected = await evaluate(
          options,
          `(async () => {
            const tabs = await chrome.tabs.query({});
            const wa = tabs.find((t) => t.url && t.url.indexOf('web.whatsapp.com') !== -1);
            if (!wa) return { ok: false, error: 'no tab' };
            try {
              await chrome.scripting.executeScript({
                target: { tabId: wa.id },
                world: 'MAIN',
                files: ['src/inject/wa-js.js', 'src/inject/deep.js']
              });
              return { ok: true };
            } catch (err) {
              return { ok: false, error: String(err) };
            }
          })()`
        );
        checks.forcedInject = injected;
        await sleep(3000);
        checks.wppLoadedAfterInject = await evaluate(page, "!!window.WPP", 60000);
        checks.deepExistsAfterInject = await evaluate(
          page,
          "!!window.__WAE_DEEP",
          60000
        );
      }
      options.close();
    }

    const errors = page.events.filter(
      (e) =>
        e.method === "Runtime.exceptionThrown" ||
        (e.method === "Log.entryAdded" && e.params.entry.level === "error")
    );
    checks.pageErrorCount = errors.length;
    checks.extensionErrorCount = extensionId
      ? errors.filter((e) =>
          JSON.stringify(e.params).includes("chrome-extension://" + extensionId)
        ).length
      : 0;
    checks.sampleErrors = errors.slice(0, 3).map((e) => ({
      source: e.params.entry && e.params.entry.source,
      text:
        (e.params.entry && e.params.entry.text) ||
        (e.params.exceptionDetails && e.params.exceptionDetails.text) ||
        ""
    }));

    console.log(JSON.stringify(checks, null, 2));

    /*
     * Before login: no wa-js, no deep layer, responsive page.
     * With FORCE_DEEP=1: the on-demand injection must bring both up.
     */
    const injectionOk =
      process.env.FORCE_DEEP === "1"
        ? !!checks.forcedInject &&
          checks.forcedInject.ok &&
          checks.wppLoadedAfterInject &&
          checks.deepExistsAfterInject
        : !checks.wppLoaded && !checks.deepExists;

    const ok =
      typeof checks.url === "string" &&
      checks.url.indexOf("https://web.whatsapp.com") === 0 &&
      checks.styleInjected &&
      checks.fabInjected &&
      checks.bridgeExists &&
      injectionOk &&
      typeof checks.mainThreadLagMs === "number" &&
      checks.mainThreadLagMs < 3000 &&
      checks.optionsTitle === "WaEnhancer Web settings" &&
      checks.optionFields >= 30 &&
      checks.viewerReply &&
      checks.viewerReply.ok &&
      checks.viewerVisible &&
      checks.extensionErrorCount === 0;

    if (!ok) {
      console.error("\n[FAIL] live smoke test failed");
      if (chromeLog) console.error(chromeLog.slice(-4000));
      process.exitCode = 1;
    } else {
      console.log("\n[PASS] live WhatsApp Web smoke test");
    }

    page.close();
  } finally {
    chrome.kill("SIGTERM");
  }
}

run().catch((err) => {
  console.error("[FAIL]", err);
  process.exit(1);
});
