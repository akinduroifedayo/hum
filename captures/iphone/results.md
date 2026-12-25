# iPhone looks at #1567, #1568, #1571 and #1572

## #1572: a notification pressed with something open over a form, 25 December 2026

| | Commit | Bundle SHA-256 |
|---|---|---|
| First version | `7838d0b13861cc135b8e04abae791d33af623952` | `d9b957648674953a9cacdf7ea934bc6b7ccd88b1d823e0c12f61ac310bc7160c` |
| Repair | `e7e8dc992f442a8f0ddff6a6d89213755d322882` | `077dd07c5ddf03722cac99692316efc3a52c7c799cedb99bd22dac0eb50ea197` |
| main | `8e1758068eaf040bc69d399b2abc76d4afc62d35` | `9013af3f932545ef7e15f6763693ffa8f8f311dd49b360abaa63a85b0f781958` |

Both versions already contain that main. Same iPhone 17 simulator, invented data, native code unchanged.

"Stays" means everything readable on screen was the same before and after the press, the typed words were still there once the top window was closed, and a new press then opened the job, which took taps.

| Open when the notification was pressed | 7838d0b1 | e7e8dc99 |
|---|---|---|
| Report a problem, its camera page over it | **Fails 4 of 4**: no freeze, but the report closes, its words are lost and no job opens | Stays, 3 of 3 |
| New asset type (Manage), its extra fields list over it | **Fails 3 of 3**: the same | Stays, 3 of 3 |
| Transfer stock, site list over it | Stays, 3 of 3 | Stays, 1 of 1 |
| Transfer stock, serial scanner over it | Stays, 3 of 3 | Stays, 1 of 1 |
| New work order, asset list over it | Stays, 3 of 3 | Stays, 1 of 1 |
| Edit asset, type list over it | Stays, 3 of 3 | Stays, 1 of 1 |
| Purchase, a comment being written | Words stay and typing goes on, 3 of 3 | The same, 1 of 1 |
| A list straight from a part page | Job opens, 3 of 3 | not repeated |
| A purchase opened from a work order | Job opens, 3 of 3 | not repeated |

Opened and closed once each on e7e8dc99: Change status (Work), Asset state (Assets), Add bin (Parts), Schedule state and New PM (PMs), Add person (Manage), Ask Hum. The Settings page itself has no sheet, so Add person stands in for it. All fine.

### For information, not caused by #1572

- **Report a problem alone, no camera:** the press opens the job. Its typed words are gone when the report is reopened, 3 of 3 on e7e8dc99.
- **One press in nine did nothing** with only the report open. No picture was kept, so it is not known whether the tap missed the banner. The next five, each pictured, all opened.
- **The iPhone's own photo library** still breaks: New asset, Choose from Photos, then a press leaves a blank window and no taps work. One run on e7e8dc99 and one on main, the same. Leaving the app and swiping the window down did not help. Report a problem has no photo library button, so New asset was used.
- **The serial scanner's X** sits under the clock and does not answer taps, the same on main. `Type code` closes the scanner.

The simulator has no camera, so the camera page is the one that asks to allow it.

![](press-over-report-camera.png)
![](press-over-manage-form.png)
![](press-over-photo-library.png)

## #1571: Save changes above the keyboard, 25 December 2026

| | Commit |
|---|---|
| #1571 | `7ba707f3d39429199d4d1ca0d8a0c94110db0ff3` |
| main, "Before" | `f9b327aa9e00ff0e667122df0fc20b5edc0897ea` |
| Both merged locally, "After" | `6c446fe509f619202b98dfdea0217eab386ab3a9` |

Same iPhone 17 simulator setup, invented data, native code unchanged. Bundle SHA-256: after `cfe5a256dff9fcf6f46e0a62868b6f5eaa807a0a16269f5232258bd5e4fc8543`, before `82af8d14bfeafeb059dddf26b0ab9e33cb5248e8632132959a2388f2193277b2`.

Settings, Notifications. Points from the top of an 874 point screen. The keyboard's top edge is 546 with its suggestion bar and about 572 without.

| Check | Main | After | Result |
|---|---|---|---|
| Last field, `To` in Quiet hours: `Save changes` | 808 to 864, behind the keyboard | 480 to 536 | Pass 3 of 3 |
| First field, `Find an event`: `Save changes` | 808 to 864, behind the keyboard | 507 to 563 | Pass 3 of 3 |
| The field being typed in | in view | in view | Pass 6 of 6 |
| `Save changes` pressed with the keyboard up | not reachable | saves on one tap | Pass 3 of 3, from `To` |
| Keyboard closed: page and `Save changes` go back to the bottom | not checked | 774 to 830, no gap | Pass 6 of 6 |
| Page dragged with the keyboard up, then a switch flipped | not checked | moved 0 points | Pass 3 of 3 |
| Page dragged while typing in `To`, then typed on | not checked | moved 0 points | Pass, one run |
| AI settings, `Days kept` | box 404.7 to 452.7, Save 506 to 562 | the same | No change |
| Labour and cost, `Find a person` | box 350.7 to 390.7 | the same | No change |

![](save-above-keyboard-last-field.png)
![](save-above-keyboard-first-field.png)
![](save-above-keyboard-other-pages.png)

### The older freeze: which forms have it

Same build (`6c446fe5`), one run each, a work order notification pressed. "Frozen" means the Inbox is drawn, nothing on it can be read by the accessibility tree, a tap on Home does nothing, and leaving the app and coming back does not help.

| Open when the notification was pressed | Result |
|---|---|
| New work order, with its Asset list over it | Frozen |
| Edit asset, with its Asset type list over it | Frozen |
| Report a problem, with its camera page over it (this form has no list) | Frozen |
| Edit asset alone, nothing over it | Job opens, taps work |
| Stock movements list straight from a part page, no form under it | Job opens, taps work |

These were not run on main, so this does not show when the freeze began.

## #1567 and #1568: recheck of the fixes, 25 December 2026, afternoon

| | Commit |
|---|---|
| Phone fixes (#1567) | `97247eeeebb69323b4b0ae38cb0bfe217a1d6cae` |
| iPhone keyboard (#1568) | `6a1facb59ed261b05845f175c8f9ee2c2866c174` |
| Both merged locally, "Fixed build" | `e4ecd226c7bcb5cd4f28a1732395cc85ef3400b3` |
| "Earlier build", the first look below | `e37569d93ed5e4b4537862066d4cce05a3438ff3` |
| "Main" | `6fe7ad83d3cbb86aabd2247120ad3c17c71376af` |

Same iPhone 17 simulator setup, with new invented data. The native code is unchanged. Fixed bundle SHA-256: `63d004cdd3b5ddb403b8d585b19d3366812ec7b12e0e85c2994a30aeb67c6313`. Commits added to #1567 after `97247eee` are not covered.

| | Check | Result | Picture |
|---|---|---|---|
| 1 | Notification over `Review order amendment`: the page stays and works; close it, press again, the job opens | Pass 3 of 3 | `recheck-1-review.png` |
| 1 | The same over `Record supplier return` | Pass 3 of 3 | `recheck-1-supplier-return.png` |
| 2 | Notification over New request with its list of nine parts open: both stay; close the list, press again, the job opens | Pass 3 of 3 | `recheck-2-new-request-list.png` |
| 2 | The press lands as the list slides away | Pass 5 of 5. One was filmed, and the press landed mid-slide | the same |
| 3 | Transfer stock from a part, site picker open | **Fail 3 of 3**, same as main | `recheck-3-FAIL-transfer-picker.png` |
| 3 | The same with the serial scanner open | **Fail 3 of 3**, same as main | `recheck-3-FAIL-transfer-scanner.png` |
| 4 | Settings, Notifications: search, drag well down with the keyboard up, flip a switch | Pass 3 of 3, moved 0 points. The earlier build jumped 809 points | `recheck-4-page-stays-where-dragged.png` |
| 5 | Notification over a plain purchase window; a purchase opened from a work order | Pass, one run each | `recheck-5-purchases.png` |
| 5 | Keyboard: checklist note, late entry, clash | Pass. Box bottoms 469, 466 and 441.7, buttons 530, the same as the first look | `recheck-5-keyboard.png` |
| 6 | Notification over a comment being written: the words stay and typing goes on; close it, press again, the job opens | Pass 3 of 3 | `recheck-6-comment.png` |

Checks 2 and 6 also ran once on the earlier build. Both left the empty white window there.

**The failure in 3.** The Inbox shows, but the app ignores every tap, also after leaving and returning, until it is relaunched. With nothing open over the form, the press works. From reading the code: the shell only asks the purchase and transfer windows opened by a notification to make way (`PhoneShell.tsx`, `notice`). This form is `TransferSheet`, opened by the part's page, so the check for an open sheet is never made.

![](recheck-3-FAIL-transfer-picker.png)

Seen in passing: in Settings, Notifications, `Save changes` sits behind the keyboard until the keyboard closes. The earlier build does the same. Main was not checked for this.

## #1567 and #1568: first look, 25 December 2026, morning

What follows is the first look, at older commits. The empty white window it reports is fixed above.

25 December 2026. iPhone 17 simulator, light, normal text. Every name, part, order and price is invented.

| | Commit |
|---|---|
| Phone fixes, round 4 (#1567) | `51978aea38b73239865a65a656a964b2658fe8c3` |
| iPhone keyboard (#1568) | `1ad8903899824933656f5c3e2f3cebcc18724740` |
| Both merged locally, what "After" shows | `e37569d93ed5e4b4537862066d4cce05a3438ff3` |
| main, what "Before" shows | `6fe7ad83d3cbb86aabd2247120ad3c17c71376af` |

No app code was changed. Both apps are one existing Release build (native code from `896d8a593`, the same as these commits) with the JavaScript bundle swapped. Bundle SHA-256: after `33364e953dbda165cf28c4aaec4f6fabbf1535aa9d8b87dec7854b1f576e85e1`, before `636be3ad23dba2d6f6a17a753b261c14b6a78332305a793dccdd7457a3e273a6`.

### One failure, new in #1567

**Pressing a notification while a second page is open inside a purchase window leaves an empty white window.** Seen 4 of 4 times. The job never opens. Swiping down, tapping, and leaving the app and returning did not clear it. Relaunching did.

1. Open a purchase order with units held (PO-0003) from its notification.
2. Press `Review order amendment` or `Record supplier return`.
3. Press a notification for a work order.

On main the same press leaves the amendment on screen: the job doesn't open, but nothing breaks. The second page is the `Modal` in `apps/mobile/src/parts/PhoneDeliveryResolution.tsx`. A likely cause, not proven: the purchase window is asked to leave while that `Modal` is still over it, so its `onDismiss` doesn't lead to a clean close (`apps/mobile/src/shell/window-leave.ts`).

![](10d-FAIL-empty-window.png)

### Already broken on main

With the transfer form opened from a part's page, and its site picker or serial scanner open, a pressed notification shows the Inbox but the app ignores every tap until it is relaunched. After: 2 of 2 for each. Main: 1 of 1 for each. That form isn't the window #1567 changed. The transfer window that a notification opens has no picker or scanner in it.

![](10d-stuck-picker-and-scanner.png)

### The ten points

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

### Keyboard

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

### How it was set up

- Notifications were sent with `xcrun simctl push`, not through Apple.
- Purchase orders reached "Dispatched" through the server's own fixture switch, called from a script, because Hum has no supplier link yet.
- Some sample records (parts, storerooms, vendors) were made with the repository's own record functions, not through the app.
- Seen in passing, the same on main: the vendor list in Amend order can show one vendor twice.

Not covered: a physical iPhone, dark, large text, reduced motion, other iPhone sizes, Android.
