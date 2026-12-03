# Hum #70 Android retest at 7573e5b

**Picker labels passed.** On Pixel 7 API 35, Expo Go 58.0.6, the development bundle showed **Find a location** and **Find a parent asset** at 200% text. Android exposed the same strings as both the visible text and accessible name of each editable field. The test opened both pickers from an unsaved New asset form. [Location picker](7573e5b/location.png) · [Parent picker](7573e5b/parent.png)

I verified PR #212 at `7573e5b81058ab5564d1659be77b6ad2dba14577`. The only changes from `abc1634` were the two strings and how the shared picker uses them. The three changed source files in the test archive match the GitHub blob hashes.

## Cached navigation at 100% text

Each route ran five times after opening it once to warm the local data. Q70 had 10,000 live assets and Q09 had nine, of which eight were in North Receiving. Both sites shared the same local server and emulator. The production JavaScript ran inside Expo Go. The fixture had to give the bundle a fresh cache key because Expo Go was reopening the previous production bundle. A host-only manifest proxy logged the phone’s successful 3,561,539-byte bundle fetch with `dev=false&minify=true` before either timing series. The app kept its existing signed-in fixture and displayed a fresh synced status. No feature-checkout edits were needed. [Bundle fetch](7573e5b/fixture-manifest.log)

| Warm route | Q70, 10,000 assets | Q09, nine assets |
| --- | --- | --- |
| Inbox → selected Assets tab, header and location row | 680 ms (506–1,023) | 1,052 ms (948–1,151) |
| Assets → location header and first asset row | 515 ms (417–612) | 647 ms (560–790) |
| Location → asset header and nameplate | 442 ms (344–509) | 632 ms (570–814) |

Values are medians and ranges of **upper bounds** from the start of the host click call to return of the first matching Android capture. Header or selected tab and content first appeared in the same sampled frame in all 30 checks. The previous Inbox screen was still present in samples showing the tab press. All destinations populated normally. [Frame indices and timings for every run](7573e5b/bounds.csv) · [10,000-asset first Assets frame](7573e5b/large/0062.png) · [Nine-asset first Assets frame](7573e5b/small/0046.png)

**The site-size comparison is inconclusive.** Median capture time rose from 149 ms during Q70 to 281 ms during the later Q09 series. The host dispatch and capture overhead stayed in the reported bounds. This can mask a short gap between header and content and prevents attributing the apparent timing difference to dataset size. Installed Android release timing and physical hardware remain unverified.

I restored 200% text and stopped the dedicated Android app environment, Metro, the manifest proxy and the test server. The seeded emulator and database were retained. Expo Go’s camera permission stayed denied after dismissing its QR scanner prompt. The source archive, raw captures, logs and test helper remain on Expansion.
