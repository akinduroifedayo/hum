# #1734 Android: a stop's windows clear the system bars

Covers `aaa1db667`, `8eb99842c` and the final head `0f7dc0b3d`. Invented sample data.

Android 15 emulator in software (cloud, no hardware acceleration), Hum's release app, 1080 x 2400, tall-cutout emulation: status bar 126 px, three-button bar about 130 px. No physical phone.

## Folders

| Folder | App | JS bundle sha256 |
| --- | --- | --- |
| `before/` | `b6b59b4fd` phone source | `dc4b6ea458942d53cc8afe1e376d49951da01a846c1087784b4fb28d7e829021` |
| `round-a/` | `aaa1db667` | `f8301a2be1aa9c1b37a04a38d09ac5953532d7d5175fb8923a3201d16b151710` |
| `round-b/` | `0f7dc0b3d` | `de174d112e77c0f136ca21976b3002d830b9f6209d4feed1fce16aa61873833a` |

## Seen live

- **Before.** Restart, correct, unlink and Link opened from a stop sat under both bars. A tap on X did nothing and a tap on Save went to the launcher. At 320 dp the restart date broke letter by letter.
- **Round A.** From the asset page all four clear both bars. X closes, Save answers, a real restart saved, and the last of 13 work orders in Link can be reached and picked. The keyboard, calendar and leave prompt are clear. Gesture navigation: correct and Link. Dates stack whole at 320 dp. At exactly 400 dp they stacked too, which was wrong: `8eb99842c` fixed it.
- **Round B.** Custom report > Records > a stop with no work order. Correct and Link clear both bars. Save asks for the missing reason and X closes. Back closes the form or list, then the stop, and leaves the same Records. `direct-400.png` shows the pairs side by side at 400 dp (taken before the window finished growing, so the tab bar still shows below it).

## Regression tests

`apps/mobile/test/stop-forms-layout-1734.test.ts`

| Round | Old source | New source |
| --- | --- | --- |
| A, bars and stacking | 92 of 210 fail | 210 pass |
| A, exactly 400 wide | 16 of 234 fail | 234 pass |
| B, Records ancestry (at `8eb99842c`) | 21 of 293 fail: 8 where 60 is needed, 16 where 48 is, 16 where 64 is, and the app's wiring | 293 pass |

Final head: 74 focused phone test files, 2,488 pass, 0 fail. Lint and typecheck pass.

## Not run live

- A real Android phone or an iPhone. Render tests hold the iPhone's tree and padding unchanged.
- In round B: restart and unlink from Records (Records' unlinked stop had already restarted), the work order page's panel, gesture navigation, and no-bar insets. Render tests cover these.
