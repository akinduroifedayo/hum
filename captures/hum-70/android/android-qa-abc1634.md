# Hum #70 Android QA

Tested PR #212 at `abc163411d03eaf38bec9ec4c255e2b271383e50` on the Pixel 7 API 35 emulator, Expo Go 58.0.6, portrait, 1080 × 2400 px. Placement, offline recovery and the two tested text sizes passed. Both picker placeholders need correction. The warmed Assets tab had a brief visible wait at 10,000 assets in Expo Go. [PR #212](https://github.com/akinduroifedayo/hum/pull/212)

| Case | Result |
| --- | --- |
| Choose location and optional parent | **PASS.** In North Receiving, select Echo as the optional parent, then choose South Storage. The form clears the parent. Saving produces AST-0007 with South Storage and no parent in PostgreSQL. An independent save selected Atlas in the optional parent picker and produced AST-0008 under Atlas in North Receiving. [Reset](abc1634-location-change-clears-parent.png) · [Saved place](abc1634-south-storage-saved.png) · [SQL](abc1634-saved-assets-and-audit.txt) |
| Browse six levels | **PASS.** The six-level fixture was built on Android across the frozen snapshot and `4566737`. At `abc1634`, with Airplane mode on, local search opened Rlux (AST-0006) and showed the expanded North Receiving → Atlas → Bex → Coda → Delta → Echo path. Both location and asset parent appeared in the details. [Offline cached path](abc1634-offline-six-levels.png) · [Saved hierarchy](abc1634-saved-assets-and-audit.txt) |
| Type, nameplate, state and children | **PASS.** Atlas showed Actuator, In service, Make Nova and Actuation Electric. Supply pressure `0` rendered as `0 bar`. Offline entry of Model Zed appeared on Atlas and later in PostgreSQL. Scrolling revealed all three direct child rows on the final fixture. [Cached details](abc1634-offline-typed-asset.png) · [Offline edit](abc1634-offline-edit.png) · [Child rows at 200%](abc1634-details-scrolled-200.png) |
| Offline create, edit, force-stop and reconnect | **PASS.** With Airplane mode on and the guest API forward removed, add Oak under Atlas and edit Make to Ash. The device showed two queued changes and no code. I confirmed the old Expo Go process ended. After a cold relaunch with the API forward still absent, one Oak row retained Ash and the two changes remained queued. PostgreSQL still held zero Oak rows. Restore the API forward and turn Airplane mode off. With Oak open and no additional Hum interaction, it changed to AST-0009. PostgreSQL recorded one live row, one create audit entry, and one edit from empty Make to Ash. [Queued edit](abc1634-api-isolated-child-edited.png) · [Relaunched](abc1634-after-offline-relaunch-details.png) · [Synced](abc1634-oak-synced.png) · [SQL](abc1634-saved-assets-and-audit.txt) |
| Scroll, fade and add button clearance | **PASS at 100% and 200%.** The last child row scrolled fully above the floating Add button and bottom fade. Location, parent and children remained readable. Dark mode rendered the asset details and typed values at 200%. [100%](abc1634-details-scrolled-100.png) · [200%](abc1634-details-scrolled-200.png) · [Dark](abc1634-dark-detail-200.png) |
| Viewer read-only | **PASS for the Android UI preview.** The developer Viewer override could browse the location and Atlas. Create and edit controls were hidden. An actual Viewer sign-in remains **UNVERIFIED** on Android. [Preview role](abc1634-viewer-preview-role.png) · [Preview detail](abc1634-viewer-preview-detail.png) |
| Placement picker text | **FAIL.** The location and parent pickers show “Find a choose location” and “Find a choose parent asset” on open. [Location](abc1634-location-picker.png) · [Parent](abc1634-parent-picker.png) |

The first Airplane-only relaunch could still reach the API through Android's USB port forward. I isolated the API during the repeat, leaving only Metro available through USB for Expo Go to load the development bundle. The offline acceptance result uses the repeated run.

## 10,000-asset fixture

PostgreSQL confirmed 10,000 live assets and distinct codes in Q70 Android Load Yard. It held 1,000 typed pumps and 9,000 children in Load Test Bay. The phone showed 10,000 assets, the location rendered 1,000 direct rows, and Pump 0001 displayed the seeded nameplate. I warmed the site, location and detail before three recorded runs at 100% text. [SQL count](abc1634-load-readback.txt) · [Site](abc1634-load-root.png) · [Location](abc1634-load-location.png) · [Detail](abc1634-load-detail.png)

The values below are conservative upper bounds from the host's click call to the first matching Android screen capture. The capture median was 132 ms. The sample compares the displayed section and first row or nameplate to a known rendered frame.

| Warmed path | Run 1 | Run 2 | Run 3 | Median |
| --- | ---: | ---: | ---: | ---: |
| Inbox → Assets root | 904 ms | 511 ms | 547 ms | 547 ms |
| Assets root → populated location | 491 ms | 433 ms | 410 ms | 433 ms |
| Location → populated asset details | 475 ms | 453 ms | 423 ms | 453 ms |

**Performance gap on the emulator.** In a separate visual sample the pressed Assets tab briefly left Inbox on screen before the tree appeared. The samples showed no spinner. The strict no-visible-wait check did not pass for the tab transition in this development runtime. Native release-build and physical-phone timing remain unverified. [Tap trace](native-timing-confirmation-actions.json) · [200 sampled frames](native-timing-confirmation.jsonl)

The [main baseline](android-location-contents-before.png) is `8f06407`. The [final after](abc1634-location-contents-after-200.png) uses the same location, emulator and 200% text. The initial [snapshot after](android-location-contents-after.png) belongs to the frozen candidate with source fingerprint `f9e9cdb2da2bda486b14bcf03df5d48193082ab4351df40e2026c2468e9b9ea1`.

Final-head lint, typecheck, build, application and package tests (1,023), and `git diff --check` passed locally. The full repository gate passed in CI. The local frozen snapshot had lint and typecheck failures before the web wiring and lacked the proof's local dependency link. Expo Go showed a development-only Asset Types import-cycle warning on the final head. No iOS simulator, connected iPhone, TalkBack package or physical Android handset was available in this run. I restored light mode, 200% text and Airplane mode off, and stopped the Android test services and emulator. The invented fixture database, archives and logs remain on Expansion. [Exact-head CI](https://github.com/akinduroifedayo/hum/actions/runs/47173073035/job/144491433430)
