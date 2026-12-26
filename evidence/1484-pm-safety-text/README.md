# Approving a PM's imported safety text (#1484): evidence

Evidence only, not for merging. All people, plants, PMs and steps are invented.

## Commits

| What | SHA |
| --- | --- |
| Base | `b2f6abe208e61bd8557d37543208dc9852804b95` |
| Product at the first integration run | `5a79de3dc4f0c69558e4d502af9167ffdadf722c` |
| Product at the browser run and the second integration run | `b23920cc5458d4c935b3a9084627d0a9d6bcf1bc` |
| PM branch, first run | `f0f8afcf2a5cf59b914b46a0b53f59f142400aa9` |
| PM branch, second run | `7a0e408dca91568fa5a1b4dea98d8b6cca2938ae` |
| `main`, migration 0178 | added by `f3a8302408c1ed5f9541013dd8b7df36bb10e9c9` |
| `main`, migration 0185 | added by `0b3fbba4bc2b9f54a0145097f5369dd14c1c178c`, which holds both files |

In the first run the files came from `main` at `9e30f36564caae56f7a260d1c4200fcceed99055`; their bytes are the same.

## Files

- `00-before-*`, `00-after-*`: the invented PM "Drive chain service" as Sam Kim, a Supervisor, at 1440 and 390 px. Before is the base: download only, "Upload this procedure as a PDF or image to approve it." After is `b23920cc5`: the full text and `Approve v1`. The two were seeded by one script into separate databases.
- `01-approved-390.png`: "Vacuum cups" reopened after a Manager approved it at 390 px.
- `02-damaged-refused-*`: "Guard walkdown", open while its stored bytes were changed in PostgreSQL. Approve got a 409.
- `03-damaged-reopened-*`: the same file opened again. The 390 px one was taken while the page faded in, so the page behind shows faintly.
- `04-technician-*`: "Infeed belt" opened by a Technician from its issued work order. Hum offers only a download.
- `browser-output/`: what the browser scripts printed at `b23920cc5`. `desktop` is 1440 px. The scripts aren't kept here.
- `integration.test.ts.txt`: the integration test, byte for byte. It is the PM branch's `import-pm-approval.test.ts` at `f0f8afcf2`, with approvals going through the real route and three `INTEGRATION` tests added. The comment above its `approve` helper is left over from the original and is out of date.
- `inputs.mjs`: the safety cells and PM records that test imports. `node inputs.mjs` prints each one's name, byte length and SHA-256.

The test is not deterministic. It makes random ids (`randomUUID`, `gen_random_uuid`), signs people in with fresh tokens, and the approval route and database use the real clock. It sorts versions by random id, so which of three cells a "lost text" case damages varies. Its PM dates come from a fixed test clock. `inputs.mjs` leaves out the PDF, the meter, the hand-made PM and the damaged bytes that the test writes itself.

## Rebuild the combined tree and run it

This needs Node, pnpm, and PostgreSQL as `AGENTS.md` (Testing) describes. Start with a clean checkout. Push nothing.

```sh
git fetch origin main cloud/1484-pm-safety-text-approval cloud/1484-import-pms
git fetch origin evidence/1484-pm-safety-text-approval:refs/remotes/origin/evidence/1484-pm-safety-text-approval
git switch --detach b23920cc5458d4c935b3a9084627d0a9d6bcf1bc
git merge --no-edit 7a0e408dca91568fa5a1b4dea98d8b6cca2938ae
MAIN=0b3fbba4bc2b9f54a0145097f5369dd14c1c178c
for m in 0178_sync_epoch_base 0185_sync_era; do
  git show $MAIN:packages/db/migrations/$m.sql > packages/db/migrations/$m.sql
done
git show origin/evidence/1484-pm-safety-text-approval:evidence/1484-pm-safety-text/integration.test.ts.txt \
  > apps/server/test/integration-1484.test.ts
git add packages/db/migrations apps/server/test/integration-1484.test.ts
git commit -m "local only: combined tree"
pnpm install --frozen-lockfile
cd apps/server
for t in integration-1484 import-pm-approval import-pm-writes import-pm-safety-approval; do
  node --test test/$t.test.ts
done
```

The commit stays on the detached HEAD, so `git switch <branch>` goes back without discarding anything.

## Results, all on 2026-12-26

| Suite | Run 1: `5a79de3` + `f0f8afcf2` | Run 1 with 0178 and 0185 | Run 2: `b23920cc5` + `7a0e408dc` with 0178 and 0185 |
| --- | --- | --- | --- |
| integration | not run | 21 of 21 pass | 21 of 21 pass |
| import-pm-approval | 0 of 18 pass | 18 of 18 pass | 19 of 19 pass |
| import-pm-writes | 1 pass, 7 fail, then hung to a 10-minute limit | 8 of 8 pass | 8 of 8 pass |
| import-pm-safety-approval | 16 of 16 pass | 16 of 16 pass | 16 of 16 pass |

- Every failure in run 1 was `function hum_sync_era(bigint) does not exist`. Migration 0185 creates it, and 0185 reads `sync_epoch.base_seq` from 0178.
- The integration test's first try in run 1 passed 20 of 21: a Technician's approval was refused with the route's `403 not_allowed`, and the test expected the database's wording. The kept file has the corrected expectation.
- Run 2 used the steps above, except that dependencies were already installed, the test was copied from the working tree, and the suites ran three at a time. Its combined tree was `03bf144cdfa528c22cb31445fc57b4b344a1472b`.

## Gaps

- Nothing ran on a phone.
- The browser run was on `b23920cc5` alone, not on the combined tree.
- `main` was not merged as a whole: it conflicts with both branches, for example in `AGENTS.md`. Only 0178 and 0185 were added.
- A Technician can only download the approved text from an issued work order.
- A cell holding only spaces shows as a blank page that can be approved.

## SHA-256

```text
3f1bbbc9b9a51b74cc413545cdcd854a41612cbf44c2f9283c91d9b12f59dfb3  00-after-1440.png
adbb71434849cf3446897360db0c46450c760f2d65a358150e54d3299f630d67  00-after-390.png
b404c0d490469bfafe5068169957870edb3a8942eafbedcfbd10e2f9fd4d016b  00-before-1440.png
575ec58db2a34945c3b87fcdc63a2ec1ecc1872cc6579356c35e8af9adda0f5d  00-before-390.png
95583626d83c94af5eb736716c899e067f6fb41fb6f4cbf36b5b27041ec3e4e6  01-approved-390.png
9ac3eecc4cefa610184dd347fb2b44ed938fa06d9347921355ecfcd8a1c16a7d  02-damaged-refused-1440.png
3e13f6576b4c46addd8d9d746daf068efdc045cb260cda03749df14eae7a3bf4  02-damaged-refused-390.png
cede8dc3205d0f62088a2d348106fc7646489fb95b5383525efe6d50bb74155f  03-damaged-reopened-1440.png
de8816477a751a3862df2bd2bf07ec7b00360f0852a7471e9ac0bb9f001e2e01  03-damaged-reopened-390.png
bfe5243edbbe1ddbff1d951a85c0205ea0a4676f460cdfe25aa5b29a2b3c4b0f  04-technician-1440.png
bce963dfd50d565f427621d404a390575893f60eb84955666fef925ae03fbd7d  04-technician-390.png
b7add4288a894737d8a6fe6ba891a387b1d0527dbb1ff1e28031a909b4ad13d4  browser-output/after.txt
05960342ba12b60470e1b305352cc4022f009cbe099989b1f9bb53376b6d0f93  browser-output/approve.txt
7bb8d2817aeb9f02b9b92b6d3c259112d427201300519de91c5877eb5fd0dc48  browser-output/audit.txt
bbab7cfc693022d245ef523cf57f803b5b6a7e963c223a7807ac6707aa6c465b  browser-output/bytes.txt
6962c76ce78c0ee844dd39336cb393abcb06a4e3dba76d8d2124bf53bc82332e  browser-output/damage.txt
669db44d1243a055cc28550e0cf006a99989fd4568afe1301099e4975b2ca00e  browser-output/offline.txt
5d9e924de20827127e2a42e5880aa0699a2973be5e2200c61ac0416215774ddc  browser-output/own.txt
4389c5e6297a2b7f83c95aa709794286a0431186f26f3dd9f8ef018309be5728  browser-output/replace.txt
3d6ba28c212e7efd209a624f3f708d779161deaa22fc7d38109b826b5dda7e64  browser-output/revoke.txt
8107cba5976e13bd1131c0e175a81013a34d47fa4d0c22e1f45597869755b79c  browser-output/roles.txt
d9ae4ff890d8f06b31fa23e23ad58ebf1d58f892766c2fd806fd28751b079bb7  browser-output/twice.txt
5b21eef5f5037467b5833c21065526c91dbfbb9adda3c6e3e0a11aaab9751dfb  inputs.mjs
1776dc05c56ef286d81cfbe5f79835e981c14a14f2971cb74e09082b38265c5d  integration.test.ts.txt
```
