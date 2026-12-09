# WaEnhancer Web

A Chrome extension port of the [WaEnhancer](https://github.com/9M2PJU/WaEnhancer) Android module, targeting
`web.whatsapp.com` instead of the Android app.

Unofficial. Not affiliated with, endorsed by, or sponsored by WhatsApp or Meta. Use at your own
risk. Licensed GPL-3.0, matching the Android project.

## Verified

- Mock smoke test: every feature, 0 page errors.
- Real `web.whatsapp.com` smoke test in Chromium (2026-12-08): injection, bridge, options page,
  recovered viewer, 0 extension errors, and a responsive main thread (about 2 ms) on the QR screen.
- The deep layer is now injected on demand. `FORCE_DEEP=1 npm run test:live` proves that
  `chrome.scripting.executeScript` in the MAIN world loads wa-js and the deep layer on the real
  site.

The deep patches cannot be checked on the login screen any more because wa-js is deliberately not
loaded there. Check them from Options, Diagnostics after logging in.

## Status

Current version: **0.17.1** (build 2026-12-08 20:09 UTC).

The port is working on Google Chrome and WhatsApp Web. The DOM/CSS layer, the bundled wa-js deep
layer, media downloads, anti-revoke, edited message history, per-contact privacy and the settings UI
are implemented. See the Verified section above for the live result.

### December 2026 WhatsApp Web change

WhatsApp Web moved its module system to the name based "meta" loader (`__d`, `importNamespace`).
wa-js resolves its exports by scanning that registry and instantiating modules until it finds a
match, which made the tab unresponsive for minutes on the logged out QR screen (measured: main
thread blocked in 15 s+ stretches, versus a 2 ms round trip without the extension).

Two consequences are handled in this release:

- wa-js and the deep layer are injected from the service worker only after the chat list appears,
  so the login screen stays fast.
- The chat list filter no longer throws `enabled is not defined` on every tick.

WhatsApp also renamed `data-testid="msg-forwarded"` to `data-testid="forwarded-header"`; the hide
Forwarded rule covers both. The status viewer test ids (`status-player-uie`, `status-caption-text`,
`status-progress-bar-segment`) are gone from the current bundle; the viewer is lazy loaded, so the
new ids cannot be read without a session. Status download, Copy caption and the selector monitor
now accept the `data-animate-status-viewer` anchor as a fallback. Re-check them after the next
logged in test.

See `docs/CHROME-EXTENSION-PORT.md` for the full feasibility study and the feature mapping.
See `docs/FEATURE-PARITY.md` for the Android to Web option comparison and the porting plan.

Versioning: patch for fixes, minor for features. `npm run lint` fails if `manifest.json`,
`src/shared/constants.js` and `package.json` disagree.

## Install (unpacked)

1. Open `chrome://extensions`.
2. Enable Developer mode.
3. Click "Load unpacked" and select this `web/` folder.
4. Open `https://web.whatsapp.com/`.
5. Click the WaEnhancer toolbar icon or the floating W button to open the settings.

There is no build step. The extension is plain JavaScript so it can be loaded and edited directly.

## Implemented

- Appearance: primary, secondary, background and bubble colours
- Wallpaper URL, interface scale, hide Channels, hide Status tab, hide Archived
- WhatsApp theme mode: keep, follow system, light or dark
- Hide Meta AI entry points and the Forwarded tag
- Hide channel recommendations in the Channels drawer
- Hide Communities, and filter the chat list to unread, groups or contacts
- Auto-expand long messages instead of the See more button
- Hide the status ring around profile photos
- Show your name and bio above the chat list
- Broadcast and admin group badges in the chat list
- Chat list online dot, online text, and online toast from wa-js presence events
- Toast when a message you sent is read
- Toast when someone views your status
- Stamp copied messages with the author and time
- Audio playback speed for voice notes
- Stored view-once manager in Options: list, open, delete, clear
- Stored view-once cap and optional clear on startup
- WaEnhancer entry in the native message menu: copy, save media, react
- Per-contact privacy from the conversation header menu
- One scheduler, shared chat metadata and a selector health monitor in Diagnostics
- Chat rows resolve to real chat ids through the React fiber, so presence,
  badges and filters no longer depend on display names alone
- Per-contact privacy resolves LID chats to phone-number entries
- One feature scheduler, paused while the tab is hidden
- Custom CSS box applied after the built in rules
- Timestamp reformatting, 12/24 hour, best effort seconds, custom text next to the time
- Blur screen, adjustable strength, Alt+X
- PIN lock overlay, salted SHA-256 hash stored locally, Alt+L
- Copy selected text, Alt+C
- Translate selected text through Google Translate, Alt+T
- Floating quick panel on WhatsApp Web
- Options page with appearance, timestamps, privacy, tools, advanced and diagnostics
- Context menu actions and keyboard commands
- MAIN world bridge that hooks the WhatsApp Web webpack registry and exposes diagnostics
- Deep layer through bundled wa-js 4.8.6:
  - Hide read receipts (blue ticks) while chats still read locally
  - Read receipts only after reply, so ticks appear when you answer the chat
  - Hide status view (no read receipt when watching a status)
  - Hide view-once seen and voice-note seen played receipts
  - Hide delivered receipts
  - Hide typing and recording chat states
  - Freeze last seen
  - Always online
  - Anti-disappearing messages, keeping ephemeral messages past their timer
  - Ghost mode, which enables the privacy set at once
  - Anti-revoke: keep the text of deleted messages, put it back into the deleted
    bubble with a Recovered badge, toast it and store it locally
  - Anti-revoke statuses: keep the text or caption of a deleted status
  - Per-contact overrides for blue ticks, typing, recording and status view
- Double-click a message to react with a configurable emoji
- Remove the forward limit and the pinned chat limit through wa-js constants
- Confirm before a sticker from the picker is sent
- Recovered messages viewer in Options, Tools, with clear history
- Status media download and Copy caption in the native Status viewer menu
- Mark read button in the W panel for the active chat
- Reload WhatsApp button in the W panel
- View-once and video note download: a Save button is added to those message rows
- View again: saved view-once media is kept in IndexedDB and can be reopened after
  WhatsApp marks the original as opened
- Auto-download view-once: new view-once media is saved and stored as soon as it
  arrives, without opening it or sending the played receipt
- Edited message history: the previous text is captured before an edit and shown
  under the edited bubble, with a viewer in Options, Tools

## Not implemented yet

- Audio transcription
- Call features
- Automatic LID to phone-number resolution for per-contact privacy

## Per-contact privacy

The contact editor lives under Options > Privacy. Entries are keyed by a normalized JID: a bare
phone number becomes `number@s.whatsapp.net`, device suffixes are stripped, and groups or LIDs pass
through unchanged. The map is stored in `chrome.storage.local` under `wae.contactPrivacy` and pushed
into the page whenever it changes.

Each entry can override blue ticks, typing, recording and status view. Global deep switches still
apply first, so a contact override only ever adds blocking.

LID contacts may not match a phone number entry. Add the full `...@lid` JID for those.

## Media downloads

Status download is a **Save status** item in the native Status viewer menu. It saves only the
status currently on screen. The same menu also has **Copy caption** for the visible status text.
Bulk status download was removed from the W panel, popup, context menu and Options.

The viewer test ids changed in December 2026 and the viewer is lazy loaded, so the code looks for
the viewer through `data-animate-status-viewer` as well and takes the largest visible video or image
inside it.

View-once and video note rows get a Save button when `getMessageById` reports `isViewOnce`,
`type: "ptv"` or a `mediaData.type` of `ptv`. The deep layer posts the decrypted Blob to the content
script, which saves it with a temporary anchor.

For view-once media the Blob is also stored in IndexedDB under the `wae-media` database. A
**View again** button then appears on that row and opens the stored copy in a modal with image or
video playback, Download and Delete copy. The copy survives WhatsApp marking the original as opened,
and it survives page reloads. It is a local copy, not the original message.

With `tools.autoDownloadViewOnce` enabled, a new view-once message is downloaded and stored
automatically. It does not open the message and it does not send the played receipt. Some builds only
make the media available after the first open; if the automatic download fails, the Save button still
works.

Set `tools.mediaDownload` to false to disable the media paths and remove the Save buttons.

## The internals layer

`src/inject/wa-js.js` is a locally bundled copy of
[`@wppconnect/wa-js`](https://github.com/wppconnect-team/wa-js) 4.8.6, Apache-2.0. It exposes the
WhatsApp Web stores, receipt functions and presence calls. See `THIRD-PARTY.md` for attribution.

`src/inject/bridge.js` runs at `document_start` in the MAIN world and keeps a cheap watch for wa-js.
It does not load anything itself.

wa-js and `src/inject/deep.js` are **not in the manifest**. The content script watches for the chat
list (`#pane-side` / `data-testid="chat-list"`) and asks the service worker for an injection; the
service worker calls `chrome.scripting.executeScript({ world: "MAIN", files: [...] })` once per tab.
This keeps the QR screen usable, because wa-js forces WhatsApp Web's module loader to instantiate
every module while it searches for exports, and several of them never resolve before login.

`src/inject/deep.js` waits for `window.WPP`, then applies the privacy patches:

| Feature | Hook |
|---|---|
| Hide read receipts | wrap `WAWebSendReadReceiptJob` (`markChatRead`) |
| Read receipt after reply | allow the `markChatRead` bypass, then `WPP.chat.markIsRead(chatId)` on an outgoing message |
| Hide status view | patch `StatusV3Model.sendReadStatus` and, when present, `markStatusRead` (outgoing receipt only) |
| Hide played receipts | wrap `WAWebMarkPlayedMsgAction.markPlayed` for view-once and voice notes |
| Hide delivered receipts | wrap `WAWebSendDeliveryReceiptJob.sendDeliveryReceiptsAfterDecryption` |
| Remove forward limit | `WPP.conn.setLimit("maxShare", 999)` |
| Remove pinned chat limit | raise `WAWebPinChatLimits.MAX_PINNED_CHATS` |
| Sticker confirmation | capture clicks on `[data-testid="sticker-item"]` and re-dispatch after Send |
| Double-click react | `WPP.chat.sendReactionToMessage` with the configured emoji |
| Viewed toast | `chat.msg_ack_change` with ack 3 or 4 |
| Home profile | `WPP.profile.getMyProfileName` and `getMyStatus` |
| Chat badges | `ChatStore` metadata matched to row names |
| Mark read | `WPP.chat.getActiveChat()` then `WPP.chat.markIsRead(chatId)` through the receipt bypass |
| Hide typing | patch `ChatPresence.markComposing` and `markRecording` |
| Freeze last seen | patch `ChatPresence.sendPresenceAvailable` and `sendPresenceUnavailable` |
| Always online | block unavailable, refresh available on a 60s timer |
| Anti-disappearing | `ChatModel.removeMsg` and `MsgCollection.removeFromCollection` are blocked for ephemeral messages; `MsgModel.isExpired` when that method exists |
| Anti-revoke | listen to `chat.msg_revoke`, snapshot the message from `MsgStore` synchronously, keep a recent-message cache, and fall back to the revoked row's `protocolMessageKey` |
| Anti-revoke status | capture `StatusV3Model.revokeMsgs` before the status is removed |

The patches read the live settings object, so toggles apply without reloading the page. If wa-js is
disabled or WhatsApp Web changed its internals, the deep layer stays idle and the DOM features keep
working. Check the status under Options, Diagnostics.

Anti-disappearing is best effort. It stops the local expiration check and blocks the chat level
removal of ephemeral messages, but a server side purge or a direct database cleanup path can still
remove them. Normal message deletions are unaffected.

WhatsApp Web changes its module IDs often. Keep wa-js updated and re-run the load test after each
WhatsApp Web release.

## Project layout

```
manifest.json              MV3 manifest
assets/                    icons
src/background/index.js    service worker, context menus, commands
src/content/               isolated world feature modules
src/inject/bridge.js       MAIN world webpack hook
src/options/               full settings page
src/popup/                 toolbar popup
src/shared/                constants, storage and DOM helpers
scripts/lint.js            syntax and manifest checks
scripts/package.js         zip for the Web Store
```

## Mapping to the Android module

| Android | Web |
|---|---|
| `FeatureRegistry` | `WAE.registerFeature` in `src/content/*` |
| `Feature.doHook()` | `feature.init` / `feature.update` |
| `Unobfuscator` | `src/inject/bridge.js` webpack hook |
| `SharedPreferences` | `chrome.storage.sync` |
| Room deleted message DB | IndexedDB (planned) |
| `CustomView` CSS engine | `appearance.customCss` |
| Android settings fragments | `src/options` |
| AIDL bridge | not needed on web |

## Development

```
npm run lint       # node --check every JS file, validate manifest, check referenced files
npm test           # load test against a mock web.whatsapp.com
npm run test:live  # real web.whatsapp.com smoke test, login screen, no session needed
npm run package    # write dist/waenhancer-web-<version>.zip
```

The live smoke test uses Chromium because the branded Google Chrome build ignores
`--load-extension`. It confirms injection on the real site, the DOM features, the options page and
the recovered viewer, and that the QR screen stays responsive without wa-js. Set `FORCE_DEEP=1` to
also force the on demand injection and prove wa-js and the deep layer load.

```
HEADLESS=0 xvfb-run -a npm run test:live
HEADLESS=0 FORCE_DEEP=1 xvfb-run -a npm run test:live
```

### Logged-in verification

The live test runs on the login screen and cannot check a real session. To verify a logged-in
account:

1. Open `chrome://extensions`, enable Developer mode and load unpacked from `web/`.
2. Open `https://web.whatsapp.com/` in the same browser and log in.
3. Click the WaEnhancer icon, open Settings, Diagnostics, then Refresh and Copy report.
4. Confirm the deep block says `injected` and `live.bridge.deep.ready` and
   `live.bridge.deep.complete` are true.

`MsgModel.isExpired` is reported as missing on current WhatsApp Web builds. It is optional;
anti-disappearing uses `ChatModel.removeMsg` and `MsgCollection.removeFromCollection`.

The load test needs Chromium (the branded Google Chrome build ignores
`--load-extension`) and openssl. On a headless Linux box run it through xvfb:

```
HEADLESS=0 xvfb-run -a npm test
```

It verifies, against a local mock: content script injection, the MAIN world bridge, the options page,
the background worker, hiding navigation entries, timestamp reformatting, blur, the lock overlay and
unlock through the runtime message bus.

After editing, reload the extension from `chrome://extensions` and refresh the WhatsApp Web tab.

## Risks

- Meta can ban accounts for unofficial modifications. The Android module carries the same warning.
- WhatsApp Web DOM and webpack internals change regularly. Expect breakage.
- Chrome Web Store review is strict about remote code, data collection and affiliation. Keep all
  code bundled, disclose nothing is collected, and keep the disclaimer visible.
- The Android project is GPL-3.0. Anything ported from it stays GPL-3.0. `wa-js` is Apache-2.0
  and is compatible with GPLv3.
