# Push presentation checks for #414

The iOS tests in `push-placeholders.test.ts` compile the real notification extension with controlled notification, network, and Keychain calls. Run them on macOS to exercise the callback orderings. The device check still needs a signed app and extension with a shared Keychain group.

## Android native slot

Use a build that includes the `expo-notifications` patch, with the Hum channel enabled at high importance and a device that can play notification sounds. Exercise the normal FCM wake path or call `scheduleNotificationAsync` from the running app with these request shapes. Use distinct UUIDs for A, B, and C.

| Request | Identifier | Content data | Sound |
| --- | --- | --- | --- |
| Placeholder A or B | `hum-placeholder` | `{ hum_wake: wakeId }` | `"default"` |
| Late text for A | `hum-placeholder` | `{ hum_wake: A, hum_notification: "a", hum_record_table: "work_order", hum_record_id: "example" }` | `false` |
| In-time text for C | C | The same text shape using C | `"default"` |

Set `trigger: { channelId: "hum" }` for these requests. Use the ordinary placeholder words for A and B and distinct titles for text A and C. Check these outcomes in the shade and with sound enabled.

1. Start with an empty shade. Submit A then B without a tray read between them. For a controlled run, keep the native `activeNotifications` result empty for B at the slot lookup in a scratch debug build while leaving Android's notification manager running normally. Verify one alert, one slot showing B, and `FLAG_ONLY_ALERT_ONCE` (`0x8`) on both native posts. Verify the scheduling promise resolves after the slot's native `notify` call.
2. Tap the placeholder. It opens Inbox. A new placeholder alerts. Repeat after swiping one away.
3. Post A and wait until visible. Post late text for A. Its slot stays in place, stays silent, and its tap opens the record. Repeat, leaving the late text in the shade, then post B immediately after the late-text call resolves. Check that A moves silently to its own row, B alerts, and both taps still work. Repeat with the native slot lookup for B still showing A's placeholder to cover a lagging late-text update.
4. Post B before late text for A, and try again after dismissing A. Verify A's late text does not appear in either case. Post in-time text for C beside the slot and verify C stays independent through subsequent slot changes. Verify an ordinary Expo notification keeps its usual behavior.

Inspect tags and flags with `adb shell dumpsys notification`. Use audible alerts or device vibration to verify what the user experiences.
