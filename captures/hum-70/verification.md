# Hum #70 verification

Feature head `abc163411d03eaf38bec9ec4c255e2b271383e50`. Before captures use main `8f06407` at the same sample location. The desktop and compact web captures use light mode. Phone-width web uses dark mode. All records are invented.

| Acceptance check | Observed evidence |
| --- | --- |
| Assets in a location and under other assets | Created a Pump in Line 3, then created five child assets under successive parents in the browser. [Web tree and paths](browse-web-final.txt) |
| Six levels on web and phone | The browser opened each level from its parent's child table. The phone client built all six while disconnected in the Postgres and SQLite integration test. Native Android checks are recorded separately. |
| Extra fields | Pump selection displayed Flow rate, Head, Seal type and Fluid. Stored Mechanical and 35.25 L/min on create. Edited the sixth asset to Pump, model P-411 and 48.5 L/min and read it back. Also picked a parent on New asset, confirmed it cleared on location change, and verified the corrected name no longer showed an error. [Picker and asset readback](web-picker-readback.txt) · [Create form](desktop-form.png) |
| Asset page and both paths | Verified nameplate, state, catalog fields, six direct child assets, full location path and full asset path. [Desktop detail](desktop-detail.png) · [Deep detail](desktop-deep.png) |
| Create and edit audit | Confirmed an initial null before-value, exact before and after field values on edit, actor and timestamp. Retrying the create did not add an entry. [Real HTTP audit observations](api-audit.json) |
| Offline phone reads and writes | The integration test opened a saved type catalog, created and edited six assets offline, restarted before upload, retried a lost reply, assigned codes and checked all 12 exact audit entries. It also checked Viewer and late Retired edit refusals. |
| 10,000 assets | Verified 10,000 live rows and 10,000 distinct server codes in one location. The production web build opened the location contents in a median of 31 ms (23–83 ms) and a full asset detail in a median of 81 ms (54–356 ms), five runs each. [Browser samples](web-timing.json) · [HTTP samples](api-timing.json) |
| Scope and design | At 412 px, the displayed asset names wrap without clipping. [Narrow row measurements](compact-row-readback.json) Design and native QA verdicts are recorded separately. |

The browser timings start after the site index is present and end two animation frames after the requested content appears. Localhost Chromium used a production frontend build and local PostgreSQL. Each reload fetched the 2.76 MB uncompressed index. The five trials ran while test jobs shared the host. One detail click took 356 ms. These are local timings, not hosted-network or physical-iPhone timings.

The exact checkout passed lint, type checking, build, all project tests and diff whitespace checks. Both iOS and Android Expo bundles exported. iOS runtime was unavailable.
