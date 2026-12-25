# iPhone look at #1567 and #1568

25 December 2026. iPhone 17 simulator, light, normal text. Every name, part, order and price is invented.

| | Commit |
|---|---|
| Phone fixes, round 4 (#1567) | `51978aea38b73239865a65a656a964b2658fe8c3` |
| iPhone keyboard (#1568) | `1ad8903899824933656f5c3e2f3cebcc18724740` |
| Both merged locally, what "After" shows | `e37569d93ed5e4b4537862066d4cce05a3438ff3` |
| main, what "Before" shows | `6fe7ad83d3cbb86aabd2247120ad3c17c71376af` |

No app code was changed. Both apps are one existing Release build (native code from `896d8a593`, the same as these commits) with the JavaScript bundle swapped. Bundle SHA-256: after `33364e953dbda165cf28c4aaec4f6fabbf1535aa9d8b87dec7854b1f576e85e1`, before `636be3ad23dba2d6f6a17a753b261c14b6a78332305a793dccdd7457a3e273a6`.

## One failure, new in #1567

**Pressing a notification while a second page is open inside a purchase window leaves an empty white window.** Seen 4 of 4 times. The job never opens. Swiping down, tapping, and leaving the app and returning did not clear it. Relaunching did.

1. Open a purchase order with units held (PO-0003) from its notification.
2. Press `Review order amendment` or `Record supplier return`.
3. Press a notification for a work order.

On main the same press leaves the amendment on screen: the job doesn't open, but nothing breaks. The second page is the `Modal` in `apps/mobile/src/parts/PhoneDeliveryResolution.tsx`. A likely cause, not proven: the purchase window is asked to leave while that `Modal` is still over it, so its `onDismiss` doesn't lead to a clean close (`apps/mobile/src/shell/window-leave.ts`).

![](10d-FAIL-empty-window.png)

## Already broken on main

With the transfer form opened from a part's page, and its site picker or serial scanner open, a pressed notification shows the Inbox but the app ignores every tap until it is relaunched. After: 2 of 2 for each. Main: 1 of 1 for each. That form isn't the window #1567 changed. The transfer window that a notification opens has no picker or scanner in it.

![](10d-stuck-picker-and-scanner.png)

## The ten points

| | Point | Result | Picture |
|---|---|---|---|
| 1 | Split order while amending: decisions on the page, Review changes and Cancel in the bar | Pass | `01-split-order-while-amending.png` |
| 2 | Amending with the keyboard up and no signal: the message and the box both in view | Pass | `02-amendment-offline.png` |
| 3 | After Review, the page stands at the difference | Pass, split order and held delivery | `03-stands-at-the-difference.png` |
| 4 | Ticking the first request moves nothing | Pass. Main moves every row 42 points | `04-tick-first-request.png` |
| 5 | Receiving what someone else received says so, and Back is up to date | Pass, ordinary and split | `05-already-received.png` |
| 6 | Long part name; two dates say Choose a day | Pass | `06-long-part-name.png`, `06-choose-a-day.png` |
| 7 | A second calendar folds the first | Pass | `07-second-calendar.png` |
| 8 | Ask Hum's box is empty after asking and after coming back | Pass after asking and after Close. Minimize keeps unsent words, as the existing tests expect | `08-ask-hum.png` |
| 9 | A long list of records returns to its place | Pass, exact 3 of 3 in the middle. From the very end it returns 62 points lower with the same rows in view | `09-long-list-of-records.png` |
| 10a | An incomplete work order goes to its first problem | Pass | `10a-incomplete-work-order.png` |
| 10b | A purchase opens from a work order | Pass, and Close returns to it | `10b-purchase-from-work-order.png` |
| 10c | Print label opens from an asset's spare part | Pass. Its Back returns to the asset | `10c-label-from-spare-part.png` |
| 10d | A pressed notification opens over a purchase or transfer window | Pass over the window itself | `10d-notification-over-purchase.png`, `10d-notification-over-transfer.png` |
| 10d | The same with something open inside it | **Fail**, see above | `10d-FAIL-empty-window.png` |

## Keyboard

Points from the top of an 874 point screen. The keyboard's top edge is 546 with letters and 572 with the number pad. Each case ran three times. In every case a drag made as the keyboard came up held where it was left. Some drags had to be repeated because iOS ignored a touch made during the keyboard's slide.

| Case | Main: box bottom | After: box bottom | After: button bottom | Keyboard top | Result |
|---|---|---|---|---|---|
| Planner's reason, locked week, Confirm schedule | 426.7 | 426.7 ×3 | 536 | 546 | Pass, same as main |
| Confirm for, Other, Confirm for Dana | 402.7 | 402.7 ×3 | 512 | 546 | Pass, same as main |
| Late entry, two-line reason, Reject entry | 546, box cut off, button hidden | 466 ×3 | 530 | 546 | Pass |
| Clash, Save corrected value | 546, button hidden | 441.7 ×3 | 530 | 546 | Pass |
| Low checklist note, Save note | 546, box cut off, button hidden | 469 ×3 | 530 | 546 | Pass |
| Low checklist reading, Save reading | not measured | 436.7 ×3 | 530 | 546 | Pass |
| Route meter, Save reading | not measured | 443, 462.7, 462.7 | 536, 556, 556 | 572 | Pass |
| Site form, last text field, Save in the top bar | not measured | 300.7 ×3 | 108 | 546 | Pass |
| New asset, Installed, Add | not measured | 418.7 ×3 | 530 | 546 | Pass |

The late entry on main was measured with an empty reason.

## How it was set up

- Notifications were sent with `xcrun simctl push`, not through Apple.
- Purchase orders reached "Dispatched" through the server's own fixture switch, called from a script, because Hum has no supplier link yet.
- Some sample records (parts, storerooms, vendors) were made with the repository's own record functions, not through the app.
- Seen in passing, the same on main: the vendor list in Amend order can show one vendor twice.

Not covered: a physical iPhone, dark, large text, reduced motion, other iPhone sizes, Android.
