# Porting WaEnhancer to a Chrome Extension

Feasibility study, December 2026.

## Executive summary

A **literal port is not possible**. WaEnhancer is an Android Xposed module: it loads inside the
WhatsApp Android process and rewrites obfuscated DEX methods at runtime with DexKit, KavaRef and
YukiHookAPI. A Chrome extension has no access to that process, that runtime, or that class loader.

A **feature port is very possible**, because the target surface changes from the WhatsApp Android
APK to `web.whatsapp.com`, which is a separate JavaScript application. Most of the 73 features can
be reproduced against WhatsApp Web using one of two techniques:

1. **DOM/CSS layer** (content script in the isolated world): robust, low maintenance, covers most
   customization and UI features.
2. **Internal JS module layer** (script in the page's MAIN world that hooks WhatsApp Web's webpack
   loader): covers network-level and store-level behaviour. This is exactly what the open-source
   `@wppconnect/wa-js` library does, and what existing extensions already ship.

The deep features are proven to be feasible in Chrome today: `WAIncognito` (open source) does read
receipts, presence and last-seen control; `WA Web Plus`, `View Once Plus` and others download
statuses and view-once media, recover deleted messages and re-theme the UI.

Estimated effort for a first useful release: 4 to 8 weeks for the DOM/CSS feature set, plus 2 to 4
months to reach parity on the privacy/store features. The Android code itself is not reusable as
code, only as specification and as a source of translated strings and design decisions.

## What this project actually is

| Aspect | Detail |
|---|---|
| Type | Xposed/LSPosed module for `com.whatsapp` and `com.whatsapp.w4b` |
| Language | Kotlin (about 47.7k lines of Kotlin/Java), small C++ layer |
| Features | 73 registered feature classes across privacy, general, media, customization, others |
| Hooking | DexKit to locate obfuscated methods, KavaRef/YukiHookAPI to hook them |
| Locator logic | `devkit/Unobfuscator.kt` (about 164 KB, 215 loader functions) finds methods by signature |
| UI | Native Android preference fragments, plus a Prism-based WebView CSS editor |
| Storage | SharedPreferences for settings, Room for deleted-message history |
| IPC | AIDL bridge (`WaeIIFace`) to a client for file access |
| Native | libopus/libopusenc/libogg for audio transcode |
| License | GPL-3.0 |

The module is not a WhatsApp fork. It attaches to the running app and changes behaviour in memory.
That is why every feature is an interception point, not a source change.

## Why a direct port cannot work

- An extension cannot load into the Android app. It can only run in a web page (or as an
  extension page/service worker).
- The Android hooks target ART methods in an obfuscated DEX. WhatsApp Web is JavaScript bundled by
  webpack, with different module boundaries, different names and a different lifecycle.
- Several features depend on Android APIs that have no web equivalent: MediaRecorder call capture,
  proximity sensor, bootloader properties, package manager, AIDL, root storage.
- The obfuscation-resilience layer (DexKit) is irrelevant on web; the equivalent problem is
  webpack module-ID churn, which is solved differently.

So the correct framing is: **same product idea, new implementation, new target.**

## The two-layer architecture on WhatsApp Web

### Layer 1: DOM and CSS (safe)

A normal content script can observe the DOM, inject styles, add menu items, intercept clicks and
read rendered text. This is stable because it depends on the visible UI, not internals. WhatsApp Web
still changes class names, so selectors should be attribute/text based where possible.

### Layer 2: WhatsApp Web internals (powerful, fragile)

WhatsApp Web ships its modules in a webpack chunk (`webpackChunkwhatsapp_web_client`). A script
running in the page's MAIN world can hook the chunk push, capture the module registry, and then
call or wrap internal functions: send read receipt, send presence, decrypt media, access the
message store, revoke, edit, and so on.

`@wppconnect/wa-js` (Apache-2.0) already does this and exposes a `WPP` object with chat, contact,
group, status, profile and event APIs. It is designed for exactly this use case and is used by
browser extensions. Bundling a locally built copy inside an extension is allowed under MV3 because
it is packaged code, not remote code.

Trade-off: this layer breaks when WhatsApp changes module IDs or function shapes. `wa-js` tracks
those changes; a private implementation would need its own compatibility harness.

## Feature mapping

### A. Direct port via DOM/CSS (about 30 features)

These are visual or click-level and carry low risk.

- Theme: primary, secondary, background, bubble colours, wallpaper, transparency, DPI/zoom
- Custom CSS themes (the Prism editor concept becomes an options-page editor)
- Hide tabs, hide archived chats, remove channel recommendations, disable channels
- Custom time format, seconds in timestamps, 12/24 hour
- Show name and bio in the toolbar
- Menu icons, outlined icons, new settings style
- Separate groups, chat filters, filter chats, global search
- Floating bottom bar, native-style navigation, list animations
- Status style, old statuses UI, text status colours
- Double click to react, custom reaction emoji
- Copy status, copy selected message, jump to first message
- Toast/observer features: contact online, message deleted, status viewed
- Media preview overlay, download profile picture, sticker confirmation
- Locked chats overlay, blur mode, DND/notification override
- Google Translate on a message, audio speed control (HTMLAudioElement playbackRate)

### B. Port via WhatsApp Web internals, using wa-js or equivalent (about 20 features)

Proven in existing extensions, but version-sensitive.

- Hide read receipts, hide typing and recording, send tick on reply
- Freeze last seen, always online, ghost mode, hide status view
- Anti-revoke for messages and status, anti disappearing messages
- Show edited message history
- Download status, download view-once, download video notes
- Recover deleted messages, deleted message viewer
- Custom privacy per contact (intercept receipt/presence and match JID)
- Delete for everyone on all messages
- Media quality and original-resolution upload parameters
- Audio transcription (fetch media blob, send to Whisper/AssemblyAI)
- Contact verification and country/time/currency info
- Tasker-style automation replaced by webhooks or `chrome.runtime` messaging

### C. Partial or fragile (about 12 features)

- Call features: recording, privacy, call type, call info. WhatsApp Web calls use WebRTC;
  `MediaRecorder` can capture, but mixing remote and local audio reliably is hard.
- Forward/share/pin limits: client checks can be bypassed, but server limits cannot.
- Force restore cloud backup: no equivalent, the backup pipeline is app-specific.
- Feature-flag props (`PropsHook`): WhatsApp Web has its own AB props, but they are riskier.
- Status expiration, sticker feature flags, media preview edge cases.

### D. Not portable or irrelevant (about 10 features)

- Bootloader spoofer, AntiUpdater, module auto-update
- Proximity sensor disable, capture device selection at the OS level
- Native opus transcode (browser has WebAudio/MediaRecorder; different solution)
- AIDL bridge, root storage paths, MediaStore integration
- Hiding the launcher icon, Android boot receivers
- Force restore of Android cloud backup

## Suggested extension architecture

```
manifest.json            MV3, host permission for web.whatsapp.com
src/content.ts           isolated-world UI: menus, toasts, observers, settings bridge
src/inject.ts            MAIN-world bridge (wa-js, store hooks, network hooks)
src/background.ts        service worker: storage, downloads, alarms, notifications
src/options/             settings page, grouped like the Android fragments
src/features/            one module per feature, mirrors FeatureRegistry
src/storage.ts           chrome.storage wrapper, schema versioning
```

Manifest sketch:

```json
{
  "manifest_version": 3,
  "name": "WaEnhancer Web",
  "version": "0.1.0",
  "permissions": ["storage", "downloads", "notifications", "scripting", "alarms"],
  "host_permissions": ["https://web.whatsapp.com/*"],
  "content_scripts": [
    {
      "matches": ["https://web.whatsapp.com/*"],
      "js": ["content.js"],
      "run_at": "document_idle"
    },
    {
      "matches": ["https://web.whatsapp.com/*"],
      "js": ["inject.js"],
      "world": "MAIN",
      "run_at": "document_start"
    }
  ],
  "web_accessible_resources": [
    { "resources": ["assets/*"], "matches": ["https://web.whatsapp.com/*"] }
  ],
  "background": { "service_worker": "background.js" }
}
```

Notes:

- `"world": "MAIN"` (Chrome 111+) avoids the old `script.src = chrome.runtime.getURL(...)` trick and
  is the clean way to reach page globals. It is still subject to the page CSP for remote code, so
  bundle everything.
- MV3 forbids remote code. Vendor `wa-js` at build time, do not load it from a CDN.
- The service worker is ephemeral. Persist state in `chrome.storage` and use `chrome.alarms` for
  timers.
- Prefer `chrome.scripting.registerContentScripts` so features can be toggled without reloading
  the extension manifest.
- Keep a `feature -> selector/hook` registry so breakage after a WhatsApp Web update is isolated.

## Risks

1. **Account risk.** These are unofficial modifications. Meta can ban accounts. The Android module
   already warns about this; the web version carries the same risk.
2. **Breakage.** WhatsApp Web updates frequently. DOM selectors and webpack module IDs change.
   Budget ongoing maintenance, and add a diagnostics page that reports which features failed.
3. **Chrome Web Store review.** Single-purpose policy, no remote code, privacy disclosure, no
   misleading affiliation. Extensions that modify third-party sites exist in volume, but review can
   be strict about injected code and data collection.
4. **Trademark.** Do not use the WhatsApp name or logo as the product identity. Add an explicit
   "not affiliated with WhatsApp or Meta" disclaimer, as the existing extensions do.
5. **Licensing.** The Android repo is GPL-3.0. Any code ported from it must remain GPL-3.0.
   `wa-js` is Apache-2.0, which is compatible with GPLv3 but not with a closed-source product.

## Alternative targets

- **Userscript first (Tampermonkey).** Fastest way to validate the deep hooks. Ship the same
  userscript inside the extension later. This is the lowest-friction prototype path.
- **Electron/Tauri wrapper of WhatsApp Web.** Removes MV3 restrictions, allows a preload script and
  Node APIs, and bypasses store review. Good if call recording or local file access is required.
- **Firefox add-on.** MV3 support differs; plan the code so the DOM layer is portable and only the
  injection bootstrap is browser-specific.

## Recommended scope for a first release

Ship the DOM/CSS layer only, with a working settings page, so the extension is useful and stable:

1. Theme engine (colours, wallpaper, bubbles, DPI)
2. Hide tabs and channel recommendations
3. Custom timestamp format
4. Chat filters and global search overlay
5. Copy status and copy selected message
6. Blur/lock overlay for privacy
7. Google Translate on a message

Then add the MAIN-world bridge and a small set of high-value deep features: hide read receipts,
hide typing, freeze last seen, anti-revoke, download status and view-once. Treat the rest as
incremental.

## Reference scaffold

A working scaffold lives in [`web/`](../README.md). It is a zero-build Manifest V3 extension
with:

- content script feature modules mirroring `FeatureRegistry`
- a MAIN world bridge that hooks `webpackChunk*` and reports diagnostics
- an options page, popup and floating quick panel
- appearance, timestamps, blur, PIN lock, copy and translate features
- a deep layer on bundled wa-js 4.8.6: hide read receipts, hide status view, hide typing,
  freeze last seen, always online, ghost mode, anti-disappearing, anti-revoke, per-contact
  privacy, status download, view-once and video note download, and edited message history
- a Chromium load test against a mock `web.whatsapp.com`

The load test confirms injection, the bridge, the options page, the service worker, hiding,
timestamp reformatting, blur, the lock overlay, unlock through the runtime message bus, all seven
deep patches, ghost mode blocking, selective status-view blocking, and the anti-revoke store and
toast.

## Bottom line

There is no way to reuse the Android implementation directly, but there is a clear and already
proven path to build a Chrome extension that covers a large part of the feature list. The realistic
product is "WaEnhancer for WhatsApp Web", sharing the feature catalogue, settings taxonomy and
design language, not the code. Start with the DOM layer, add the webpack bridge behind a feature
flag, and keep a strict compatibility test suite because WhatsApp Web will keep moving.
