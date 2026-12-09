# WhatsApp Web UI and UX Study

Date: 2026-12-06. Scope: design the Chrome extension around the real WhatsApp Web surfaces, with
personal use in mind and no Chrome Web Store dependency.

## Method and evidence

- Logged-in Google Chrome 158, dedicated test profile, Chrome DevTools Protocol on localhost.
- Inspected at 1440x900, the desktop layout.
- Surfaces captured: home and chat list, Status drawer, Channels drawer, Communities drawer,
  Settings/You drawer. The rail, headers, actions and drawers were recorded.
- Only UI landmarks were collected: roles, test ids, aria labels, SVG icon titles, rectangles and
  visible actions. No message text, names or phone numbers were read.
- Not yet captured: an open conversation, the Status viewer, a media viewer, a call screen and
  contact info. These need one more pass with a chat and a status open.

## Key finding

WhatsApp Web is a WDS (WhatsApp Design System) single page app. The stable hooks are:

- `data-testid` values for drawers, lists and settings rows.
- `aria-label` on rail buttons and icon buttons.
- SVG `<title>` values such as `wds-ic-channels`, `wds-ic-status`, `wds-ic-communities`.
- A 64px left rail with 40x40 buttons at x=12.
- `#side` starts at x=65, so the navigation rail is outside `#side`.

Localized text and hashed class names are unreliable. Icon titles and test ids are the durable
hooks.

## Surface map

| Surface | Stable selectors | Notes |
|---|---|---|
| App shell | `#app`, `[data-testid="wa-web-main-screen"]`, `[data-testid="navbar-primary-section"]`, `[data-testid="navbar-footer-section"]` | Rail is outside `#side`. |
| Primary rail | `button[aria-label="Chats"]`, `Status`, `Channels`, `Communities`, `Meta AI`; icons `wds-ic-*` | 40x40, x=12. Icon title is language independent. |
| Footer rail | `[data-testid="navbar-footer-section"]`, `aria-label="Media"`, `aria-label="You"` | Media and profile/settings. |
| Chat list | `#side`, `#pane-side`, `[data-testid="chat-list"]`, `chatlist-header`, `chat-list-search-container`, `chat_list_filters_row`, `cell-frame-container`, `list-item-*` | Filters and search live here. |
| Home intro | `[data-testid="intro-panel"]`, `intro-panel-content`, `intro-panel-empty-state-action-tile-group` | Right pane when no chat is open. |
| Conversation | `#main` | Not captured yet. |
| Status drawer | `status-drawer`, `status-header`, `status-list-drawer`, `status-tab-drawer`, `status-row-cell`, `status-thumbnail`, `status-text`, `status-new-indication`, `status-list-viewed-section`, `my-status`, `status-plus-badge` | Buttons: `Status menu`, `Add status`. |
| Channels drawer | `newsletter-drawer`, `newsletter-tab-drawer`, `newsletter-tab-channel-list`, `newsletter-recommended-item`, `newsletter-recommended-unit`, `newsletter-recommended-block-heading` | Button: `Menu`. |
| Communities drawer | `community-drawer`, `community-tab-drawer` | Button: `Create new community`. |
| Settings/You | `me-tab-drawer`, `li-profile`, `li-account`, `li-chats`, `li-notifications`, `li-help`, `li-keyboard-shortcuts`, `li-logout`, `settings-drawer-item-privacy`, `dropdown` | The natural place for a link to the extension settings, not a full injected page. |
| Conversation | `#main`, `conversation-header`, `conversation-info-header-button`, `conversation-info-header-chat-title`, `conversation-panel-body`, `conversation-compose-box-input` | Header is 64px, composer 64px, message panel between them. |
| Conversation header | `button[aria-label="Search"]`, `button[aria-label="Menu"]`, `conversation-info-header-button` | Search and Menu are 40x40 on the right. |
| Composer | `[data-testid="conversation-compose-box-input"]`, `aria-label="Attach"`, sticker icon, `aria-label="Voice message"` | Mic becomes Send when text is present. |
| Message rows | `div[data-id^="conv-msg-"]`, `msg-container`, `msg-meta`, `selectable-text`, `tail-in`, `tail-out`, `chat-msg-symbol`, `quoted-message`, `system_message` | `data-id` is the message key. The test id is `conv-msg-<id>`. |
| Conversation header menu | `[role="menu"]` | Items: Contact info, Search, Select messages, Mute notifications, Disappearing messages, Chat theme, Add to favourites, Add to list, Export chat, Close chat, Report, Block, Clear chat, Delete chat. Icons use `ic-*`. |
| Message action menu | `[role="menu"]` with `[role="menuitem"]` | Items: Reply, Copy, React, Forward, Pin, Ask Meta AI, Star, Report, Delete. Icons: `ic-reply`, `ic-content-copy`, `ic-mood`, `ic-fast-forward`, `ic-push-pin`, `wds-ic-logo-meta-ai`, `ic-grade`, `ic-thumb-down`, `ic-delete`. No test ids. |
| Reaction picker | A second `[role="menu"]` | Contains reaction buttons. It has no stable test ids and should be ignored. Detect the action menu by the presence of a `Reply` or `Copy` menu item. |

## UX principles for the port

1. Put actions where the content is. Status download belongs in the Status surface, not in the
   floating WaEnhancer panel. Media save belongs on the media row. Per-contact privacy belongs on
   the chat or contact.
2. Use the extension Options page for configuration and the WhatsApp surfaces for actions.
3. Use icon titles and test ids, not English text. The UI is localized.
4. Keep the floating W panel small: global toggles, recovered messages, settings and diagnostics.
   No bulk content actions.
5. Prefer native WhatsApp menus when injecting an item is safe. Use a floating action only when
   the native menu is unstable.
6. Use shadow DOM for overlays, and match WhatsApp's 40x40 rail buttons, spacing and colors.
7. Scope observers to the rail, the open drawer or the conversation. Avoid whole-page scans on
   every mutation.
8. Default to no bulk operations. A bulk action needs an explicit confirmation and a clear count.

## Feature to surface mapping

### Navigation and home

| Features | Surface | Approach |
|---|---|---|
| Hide Channels, Status tab, Communities | Primary rail | Hide by icon title `wds-ic-*` and `aria-label` in `navbar-primary-section`. |
| Hide archived, show name/bio, DND button, separate groups, filters, wallpaper, list animations, show online | Chat list, header, intro | DOM and CSS, scoped to `#side`, `chatlist-header`, `chat_list_filters_row`. |
| Disable channels, remove channel recommendations | Channels drawer | Hide rail entry and optionally `newsletter-drawer` content. |
| New chat, new list | Chat list header | Leave native. |

### Privacy, global

| Features | Surface | Approach |
|---|---|---|
| Hide blue ticks, hide status view, hide typing and recording | Options and popup | Deep wa-js patches, already working. |
| Freeze last seen, always online, ghost mode | Options, popup, W panel | Deep wa-js presence patches. |
| Anti-disappearing | Options | Best effort through removal paths. |
| Anti-revoke, edit history | Conversation and viewers | Inline recovery and history, plus archive viewer. |
| View once, audio seen | Media rows and viewer | Per-message Save button. |
| Call privacy, DND, blocklist | Calls and settings | Needs call surface study. |
| Custom privacy per contact | Conversation header menu, contact info, Options | Add a WaEnhancer privacy entry to the header menu or contact info. Keep the full editor in Options. |

### Conversation and messages

| Features | Surface | Approach |
|---|---|---|
| Copy, translate, delete for everyone, forward limit, pin limit | Native message action menu | Add one WaEnhancer entry after Copy. Native items already cover Reply, Copy, React, Forward, Pin, Star, Report and Delete. |
| Anti-revoke, edit history | Message row and archive viewer | Already implemented; add a message-level menu entry. |
| Seen ticks, show edited message, jump to first, stickers | Message row and composer | DOM with scoped observers. |
| Group admin, new chat, contact verify | Chat header, contact info | Contextual buttons. |
| Toast on delete, viewed, online | Global | Small toast, no layout shift. |
| Tasker automation | Not applicable | Replace with webhooks or `chrome.runtime` events. |

### Media

| Features | Surface | Approach |
|---|---|---|
| Status download | Status viewer and Status row | Per-status Save button, not bulk. |
| View-once and video note download | Media row and viewer | Save button on the row, already implemented. |
| HD image/video, 60fps, size limit | Options and upload flow | wa-js upload parameters and DOM checks. |
| Audio speed, voice note quality, transcription | Audio player and Options | Playback rate, wa-js media, external transcription API. |
| Media preview, custom download folder | Media row and Options | Overlay and anchor or `chrome.downloads` if needed. |

### Calls and non-portable features

| Features | Surface | Approach |
|---|---|---|
| Call recording, call privacy, call type, call info | Call screen | Needs a call UI study; WebRTC recording is fragile. |
| Capture device, proximity sensor, bootloader spoofer | Not portable | Android only. |
| Force restore cloud backup, backup restore | Not portable | Android backup pipeline. |
| Root storage, AIDL, launcher icon hiding | Not portable | Android only. |

## Current extension audit

What is right:

- The Options page mirrors the Android fragments.
- The popup and floating panel are useful for global toggles.
- Per-message media buttons, anti-revoke recovery, edit history and the recovered viewer are
  contextual enough.
- The deep layer is verified on the logged-in account.

Fixed in 0.3.0:

- The rail selectors now target `navbar-primary-section`, `aria-label` and `wds-ic-*` icon titles.
- Bulk status download was removed from the W panel, popup, context menu and Options.
- The Status viewer menu now gets a `Save status` item for the current status only.
- Version and build are visible in the popup, menu, Options and diagnostics.
- Test keys and browser profiles no longer live inside the extension folder.

What still needs to change:

- Per-contact privacy is only in Options. Add an entry from the chat row, header menu or contact
  info.
- The global tick still scans more of the page than necessary. Scope observers to the rail, the open
  drawer and the conversation.
- Some selectors still rely on localized text. Move them to icon titles and test ids.
- The floating panel still carries recovered messages and global toggles. That is acceptable, but
  it should not grow further.

## Native menu integration

The message action menu is the best place for message-level commands. There are two menus on
right-click: the reaction picker and the action menu. The action menu is the one that contains
`Reply` and `Copy`. Ignore the reaction picker.

Recommended pattern:

1. Track the last right-clicked message row from `#main [data-id^="conv-msg-"]`.
2. Observe `[role="menu"]` additions.
3. If the new menu contains a `menuitem` with `aria-label="Reply"` or `Copy`, it is the action menu.
4. Append one `WaEnhancer` menu item, not a list of many items.
5. Clicking it opens a contextual panel for that message: Translate, Save media, Edit history,
   Recovered info, Per-contact privacy.

The header menu is the place for chat-level privacy. Add a `WaEnhancer privacy` entry next to
`Disappearing messages`, or add the toggles directly in the contact info panel. Do not inject a
full settings page into WhatsApp.

## Recommended UX architecture

- **Options page**: full configuration, grouped as Privacy, Appearance, Media, Tools, Advanced,
  Diagnostics. This is the Android settings equivalent.
- **Popup**: quick global toggles and a link to the relevant archive. No bulk content actions.
- **Floating W panel**: theme, blur, lock, ghost mode, recovered messages, settings, diagnostics.
- **Contextual controls**:
  - Status viewer and Status row: Save this status.
  - Media row and viewer: Save view-once or video note.
  - Chat row menu: per-contact privacy, hide chat, filter.
  - Message menu: copy, translate, media save, edit history, anti-revoke info.
  - Contact info: per-contact privacy toggles.
- **Settings link**: add a small "WaEnhancer" item to the You drawer if it can be injected without
  breaking the list, otherwise keep the toolbar popup as the entry point.

## Recommended roadmap

Phase 1, stabilise the current build:

1. Done: rail selectors target `navbar-primary-section` and icon titles.
2. Done: all bulk Status download paths removed.
3. Done: the Status viewer menu gets a `Save status` item for the current status.
4. Next: scope observers and reduce global scans.
5. Done: version and diagnostics are visible everywhere.

Phase 2, conversation:

1. Done: conversation header, composer, message rows, message menu and Status viewer captured.
2. Next: capture the contact info panel, then add per-contact privacy from the header menu or
   contact info.
3. Next: add one WaEnhancer entry to the native message action menu.
4. Next: verify anti-revoke and edit history with real messages.

Phase 3, media and advanced:

1. Status viewer menu and status row actions.
2. Media quality, audio speed and transcription.
3. Call surface study, then decide what is feasible.

## Open data needed

To finish the map, one snapshot is needed for each:

1. The Status viewer: progress bar, menu, media element, reply bar.
2. A contact info panel: per-contact actions.
3. A media viewer, including view-once.

These can be captured with the test Chrome without sending messages. Opening a chat may mark it
read, so use a chat that is already read. Opening a status marks it viewed, so use a status you do
not mind marking.

## Decision

For personal use, stay with the Chrome extension. It is already built, has the options page, popup,
floating panel and tests, and the store is not involved. A userscript would not fix DOM selectors
and would require rebuilding the UI. Add a userscript build later only if cross-browser use or
auto-update becomes important.
