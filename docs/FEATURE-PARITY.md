# Android to Web feature parity

This document compares the original WaEnhancer Android module with the Chrome
extension in `web/`. It is the working plan for bringing every option that can
exist on WhatsApp Web to the extension.

Sources used for the Android side:

- `app/src/main/java/com/wmods/wppenhacer/utils/FeatureCatalog.kt` (128 features)
- `app/src/main/res/xml/fragment_privacy.xml` and the other preference XML files
- `app/src/main/java/com/wmods/wppenhacer/xposed/features/privacy/HideSeen.kt`
- `app/src/main/java/com/wmods/wppenhacer/xposed/features/general/SeenTick.kt`
- `app/src/main/java/com/wmods/wppenhacer/xposed/features/privacy/CustomPrivacy.kt`

Legend:

- **Ported**: available in the Chrome extension now.
- **Partial**: some behavior is available, or only a simplified version.
- **Feasible**: can be implemented on WhatsApp Web, not done yet.
- **Not feasible**: tied to Android, root, calls, sensors, notifications, or the
  native media pipeline, with no Web equivalent.

## Available in 0.4.0

Some rows are partial. The control column says what is actually covered.

| Android key | Android feature | Web control |
| --- | --- | --- |
| `hideread` | Hide Blue Ticks | Privacy > Hide read receipts |
| `blueonreply` | Send Blue Ticks upon Reply | Privacy > Read receipts only after reply |
| `ghostmode` | Ghost Mode | Privacy > Ghost mode |
| `ghostmode_t` | Hide Typing | Privacy > Hide typing and recording |
| `ghostmode_r` | Hide Recording Audio | Privacy > Hide typing and recording |
| `hidestatusview` | Hide Status View | Privacy > Hide status view, plus per contact |
| `freezelastseen` | Freeze Last Seen | Privacy > Freeze last seen |
| `always_online` | Always Online | Privacy > Always online |
| `antirevoke` | Anti Revoke Message | Tools > Anti-revoke |
| `antidisappearing` | Anti Disappearing Messages | Privacy > Anti-disappearing messages |
| `antieditmessages` | Show Edited Message History | Tools > Edit history |
| `custom_privacy_type` | Custom Privacy per contact | Options > Privacy > Per-contact privacy |
| `typearchive` | Hide Archived Chats | Appearance > Hide archived |
| `channels` | Disable Channels | Appearance > Hide channels |
| `downloadstatus` | Download and Share Status | Native Status viewer menu > Save status |
| `downloadviewonce` | Download View Once | In-chat media save button |
| `downloadvideonote` | Download Video Notes | In-chat media save button |
| `ampm` | Time in 12-Hour Format | Timestamps > 24-hour format |
| `segundos` | Seconds on Timestamp | Timestamps > Seconds |
| `enablelogs` | Enable Verbose Logs for Debugger | Advanced > Debug |
| `show_freezeLastSeen` | Show Freeze Last Seen Button | W panel toggle |
| `hideread_group` | Hide Blue Tick in Groups | Hide read receipts applies to groups too |
| `hideonceseen` | Hide View Once Seen | Privacy > Hide view-once seen |
| `hideaudioseen` | Hide audio seen | Privacy > Hide voice-note seen |
| `seentick` | Show Button to send blue tick | Mark read button in the W panel |
| `antirevokestatus` | Anti Delete Status | Tools > Anti-revoke statuses, text and caption capture |
| `copystatus` | Copy Status | Copy caption in the native Status viewer menu |
| `viewonce` | Unlimited View Once | Save plus IndexedDB copy with a View again viewer, and optional auto-download. Local copy, not native unlimited |
| `text_color` | Text Color | Appearance colors and custom CSS |
| `download_local` | Local Download | Browser download prompt |
| `toastdeleted_sources` | Show the toast for | Chat toasts now, status later |
| `google_translate` | Google Translate | Copy and translate selection |
| `changecolor` | Customize your colors | Appearance > Theme colors |
| `primary_color` | Primary Color | Appearance > Primary |
| `background_color` | Background Color | Appearance > Background |
| `bubble_color` | Change Bubble Colors | Appearance > Bubble colors |
| `wallpaper` | Wallpaper in home screen | Appearance > Wallpaper |
| `custom_filters` | Custom Appearance | Appearance > Custom CSS |
| `export_config` | Export | Options > Export settings |
| `import_config` | Import | Options > Import settings |
| `reset_config` | Reset Settings | Options > Reset to defaults |
| `open_wae` | Enable Wa Enhancer Button | Floating W panel |
| `toastdeleted` | Toast on delete message | Anti-revoke toast |
| `hidetag` | Hide Forwarded Tag | Appearance > Hide Forwarded tag |
| `metaai` | Disable Meta AI | Appearance > Hide Meta AI |
| `removechannel_rec` | Remove Channel Recommendations | Appearance > Hide channel recommendations |
| `toast_viewed_message` | Toast when your message is viewed | Tools > Toast when message is viewed |
| `toast_viewed_status` | Toast when your status is viewed | Tools > Toast when status is viewed |
| `reboot_wpp` | Restart WhatsApp | W panel > Reload WhatsApp || `dotonline` | Online dot in conversation list | Appearance > Online dot |
| `showonlinetext` | Online and last seen in list | Appearance > Online text |
| `showonline` | Toast on contact online | Appearance > Online toast |
| `disable_profile_status` | Disable Status ring in profile photo | Appearance > Hide profile status ring |
| `shownamehome` | Show Name | Appearance > Show name on home |
| `showbiohome` | Show Bio | Appearance > Show bio on home |
| `broadcast_tag` | Broadcast icon in chat | Appearance > Broadcast badge |
| `admin_grp` | Admin group icon | Appearance > Admin group badge |
| `audio_speed_control` | Audio speed control | Tools > Audio speed |
| `voicenote_speed` | Voice note speed | Tools > Audio speed |
| `secondstotime` | Text next to Timestamp | Timestamps > Text next to time |
| `filtergroups` | Group filter UI | Appearance > Chat filter > Groups |
| `filterseen` | Filter chats by type | Appearance > Chat filter > Unread |
| `removeseemore` | Remove See More Button | Appearance > Remove See more |
| `hidetabs` | Hide Tabs on Home | Appearance > Hide Status, Channels, Communities |
| `stamp_copied_message` | Stamp copied messages | Tools > Stamp copied messages |
| `thememode` | Theme Mode Selection | Appearance > WhatsApp theme |
| `hidereceipt` | Hide Delivered | Privacy > Hide delivered receipts |
| `removeforwardlimit` | Remove Forward Limit | Tools > Remove forward limit |
| `doubletap2like` | Double click to react | Tools > Double-click to react |
| `doubletap2like_emoji` | Custom Reaction | Tools > Reaction emoji |
| `pinnedlimit` | Disable Pinned Chats Limit | Tools > Remove pinned chat limit |
| `alertsticker` | Confirmation before sending sticker | Tools > Confirm before sending sticker |

## Requested option: receipts only after reply

`blueonreply` in Android keeps the blue ticks hidden while you read, records the
messages whose receipts were blocked, and sends those receipts when you send a
message in that chat.

The Web version uses the same idea:

1. `markChatRead` is blocked while `hideReadReceipts`, `readReceiptOnReply`,
   Ghost mode, or a per-contact `hideSeen` flag is active.
2. A `chat.new_message` event with `fromMe` opens a short receipt bypass.
3. `WPP.chat.markIsRead(chatId)` sends the receipt for that chat.
4. The bypass closes after 1.5 seconds.

Caveats:

- Enabling it alone is enough. It also hides the ticks when you open a chat.
- It applies to the chat where you reply, not to every unread chat.
- If you reply in a group, the group receipt is sent to the group.
- If WhatsApp changes the send path, the explicit `markIsRead` call still works
  because it uses the public wa-js API.
- It does not mark statuses as seen. That remains controlled by Hide status view.

## Feasible next

These have a practical WhatsApp Web implementation. They are ordered by value
and risk.

| Android key | Feature | Web approach |
| --- | --- | --- |
| `autonext_status` | Disable Auto Skip Status | Stop the viewer timer or pause auto-advance |
| `separategroups` | Separate Groups | Partial: the Groups chat filter exists, a real separate section does not |
| `hide_seen_view` | View seen tick | Indicator when a read receipt was sent |
| `hidereceipt_unknown` | Hide Delivered for unknown numbers | Delivery guard with a saved-contact check |

## Not feasible on WhatsApp Web

These depend on Android hooks, root, the call stack, sensors, notification
actions, or the native media encoder. There is no equivalent API in a Chrome
content script.

- **Android and root**: `bootloader_spoofer_custom`, `bypass_version_check`,
  `disable_expiration`, `force_restore_backup_feature`, `force_english`,
  `tasker`, `update_check`.
- **Calls**: `call_recording_enable`, `call_recording_path`,
  `call_recording_toast`, `call_info`, `call_privacy`, `calltype`,
  `call_type`, `call_block_notification_enabled`.
- **Device and notifications**: `show_dndmode`, `newchat`, `restartbutton`,
  `disable_sensor_proximity`, `proximity_audios`, `media_preview`.
- **Media encoder**: `imagequality`, `videoquality`, `video_limit_size`,
  `video_real_resolution`, `video_maxfps`, `voice_note_high_quality`,
  `voice_note_noise_level`, `audio_type`, `disable_document_scanner`,
  `audio_transcription`, `transcription_provider`, `restore_stickers`.
- **Server side**: `status_expiration_time`, `revokeallmessages`.
- **Android UI replacement**: `native_floating_navigation`, `bottom_bar_mode`,
  `novaconfig`, `menuwicon`, `status_style`, `oldstatus`, `statuscomposer`,
  `animation_list`, `igstatus`, `native_igstatus`, `lockedchats_enhancer`,
  `animation_emojis`.
- **Other**: `chatfilter`, `verify_blocked_contact`, `disable_defemojis`,
  `floatingmenu`, `buttonaction`.

## Order of work

1. Receipts after reply, anti-revoke capture race, status receipt guard. Done in
   0.4.0.
2. Hide view-once and voice-note played receipts, manual mark read. Done in 0.5.0.
3. Status revoke recovery, copy status caption. Done in 0.5.0.
4. View again: IndexedDB copy of saved view-once media and a local viewer. Done in
   0.6.0.
5. Auto-download view-once. Done in 0.7.0.
6. Hide Meta AI, hide Forwarded tag, online dot, online text and online toast.
   Done in 0.8.0.
7. Hide delivered receipts, remove forward limit, double-click react. Done in
   0.9.0.
8. Remove pinned chat limit and sticker send confirmation. Done in 0.10.0.
9. Hide channel recommendations, toast when a message is viewed, reload button.
   Done in 0.11.0.
10. Home name and bio, profile status ring, chat badges, audio speed. Done in
    0.12.0.
11. Hide Communities, chat filters, Remove See more, timestamp text, stamp copied.
    Done in 0.13.0.
12. WhatsApp theme mode. Done in 0.14.0.
13. Toast when your status is viewed. Done in 0.15.0.
14. Chat id mapping, LID resolution, one scheduler, stored media manager. Done in
    0.16.0.
15. Direct chat id attributes, shared chat metadata, native message menu,
    per-contact privacy in the chat header, stored media cap, diagnostics health.
    Done in 0.17.0.
16. Stop status auto-advance and the remaining feasible items.

Every batch bumps the version and adds a mock test case so the behavior is
checked without a live WhatsApp session.
