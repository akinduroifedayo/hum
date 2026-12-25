# Android look at #1567 and #1568

25 December 2026. Cloud emulator, Android 15, 1080x2400, normal text, release build. Every name, part, order and price is invented.

| | Commit |
|---|---|
| #1567 | `c75c235dea079149c8df897efc6f5eaf15e967f7` |
| #1568 | `6a1facb59ed261b05845f175c8f9ee2c2866c174` |
| Both merged locally, what was looked at | `7850b34779138c73b5d3dcf6baad9251150edf8a` |
| main before either pull request, what "before" shows | `6fe7ad83d3cbb86aabd2247120ad3c17c71376af` |

Both pull requests merged during the look. #1567 merged at a later head (`9c58c86`), which was not run here.

| | Point | Result | Picture |
|---|---|---|---|
| 1 | Incomplete work order: Create goes to the first problem, title on its own row | Pass, light and dark | `1-work-order-first-problem.png` |
| 2 | Purchase from a work order, Back returns to the same place | Pass, light and dark | `2-purchase-from-work-order.png`, `2-purchase-from-work-order-dark.png` |
| 3 | Print label from an asset's spare part | **Fail**, 3 of 3, already on main | `3-FAIL-label-opens-behind-part.png`, `3-FAIL-before-the-pull-requests.png` |
| 4 | Split order while amending: decisions on the page | Pass, light and dark | `4-split-order-while-amending.png` |
| 5 | Late entry's reject reason with the keyboard up | **Fail**, already on main | `5-FAIL-late-entry-reason.png`, `5-FAIL-before-the-pull-requests.png` |
| 5 | Checklist note with the keyboard up | **Fail**, already on main | `5-FAIL-checklist-note.png`, `5-FAIL-before-the-pull-requests.png` |
| 5 | New site form, last text field | Pass, light and dark. The whole form fits above the keyboard, so nothing had to scroll | `5-site-form.png` |
| 5 | Settings, Notifications search | Pass, light only | `5-notifications-search.png` |
| 6 | Spare part's whole name (first picture is before) | Pass, light and dark | `6-spare-part-whole-name.png` |
| 6 | Empty date says Choose a day | Pass, light only | `6-choose-a-day.png` |
| 7 | Ask Hum's box is empty after a question and after reopening | Pass, light and dark | `7-ask-hum-box-empty.png` |

## The label opens behind the part

Assets, Drive Motor, Spare parts, open the part, press QR label. Android's window list shows the label's window open on top, then the part's window closed and opened again over it within a few seconds. The person sees the part and nothing else. Back closes the part and the label is under it. Why the part's window is made again was not found.

## The keyboard covers the box

The page does not move when the keyboard comes up, so the box is under it. On the late entry a drag brings the box just above the keyboard, but Reject entry stays covered until the keyboard is closed. The app draws edge to edge (`edgeToEdgeEnabled=true`), and these pages have the same height with the keyboard up. The comment in `DetentSheet.tsx` says Android scrolls such a page by itself; here it did not. The Ask Hum sheet does make room.

## Setup and limits

Purchases came from the server's own service functions, called from a script. Parts, vendors, the checklist and the retired asset's meter were made with the repository's record functions. The late entry was a real reading sent after the asset was retired. No real phone, large text, gestures or animation. The emulator is slow and shows one picture about every 10 seconds, so a brief jump could be missed.
