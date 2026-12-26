# Evidence for #1464, part 2: older clients and Activity

- Old web app: built with `pnpm --filter "@hum/web..." build` at `82f440b6b3adf3a02795714703859521c19f9378`
- Server before: `3fe7c942232e661d5aeb57ddb2e1f7ac76b68212`
- Server after: `786085fbb672d81460a83e8e28e48f598f3e9646`, with `main` at `ca53620b1` merged in
- Viewport: 1280 x 800 at scale 2

For `08` to `10` both servers ran on one database, so before and after show the same records. All data is invented. **The rule and import entries were written by a script, because nothing in Hum creates them yet.**

| File | What it shows |
| --- | --- |
| `08-old-tab-before.png`, `08-old-tab-after.png` | The old web app, Ada Admin, Audit trail. After, an integration reads `Agent` and its name, and the rule reads `Hum` |
| `09-old-activity-before.png`, `09-old-activity-after.png` | The old web app, Priya Nair, all Activity on WO-0005 |
| `10-short-activity-before.png`, `10-short-activity-after.png` | The web app of each server, the same work order's short Activity: a decided proposal now names its integration |
| `01-activity-after-2.png` | `01-activity-after.png` retaken: `main` now calls the status `To plan` |
| `compat-readback.json` | The new server's answers with and without `x-hum-audit-sources`: rows, counts and each source filter's total, for the trail and WO-0005's Activity. `400` is a source the client hasn't said it can read. `examples` holds one of each entry, the counts and an export job for both clients |

The export job shown in `08` and in `examples` came from the same server code with its background limit set to 0, so a small file became a job.

The CSV didn't change: the file for the same records was identical from `3fe7c9422` and from `c3dd8dd53` (this change before `main` was merged), and with and without the header. The other pictures, `02` to `07`, were retaken and still match.

No password, token or whole key is here. Some pictures show the last characters of a throwaway key, as Hum's own screens do.
