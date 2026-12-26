# Restore, quiet shortages and settling, on the merged tree (#1487)

Product `090cb516ec195cf34dcf97079098f3c6a01c7e2a`: the phone commit `ab623f861c1b840afabced21d959b0f1f62b4130` with
`77d43dac6b6662ec1fb05a7a97d469fc1bcb8fd0` merged in. No conflicts. The merge brings `pms.ts`, `stock-replenishment.ts`, one test file and
`docs/full-export.md`. Invented data only. Nothing here reached a real mail, push or AI service.

## How it was run

`quiet-combined.mjs` fills a Hum, exports it, restores the package with Hum's own `checkRestore` and `loadRestore` into an empty PostgreSQL 16
database, and starts Hum's own server on it with this commit's web build. The sweeps are the server's own, at its own one-minute interval.
`trace.mjs` notes each sweep as it runs, so "two rounds" means all 11 minute sweeps ran twice more.

**Real:** the restore, server, database, sweeps, web screens, stock counts and issues (the routes the screens call), and the second export,
made by Hum and downloaded from it.
**Fake, on this machine only:** the mail servers, push relay and AI provider. They keep recipient, kind and time (`fakes-*.json`), and no text,
address or token. The mail fake reads the kind from the subject; the push fake looks it up from the wake's own notification.
**Set up in the database, not on a screen:** the source's stock, crews and notification choices (stock alerts are inbox-only until someone
chooses more).

The source holds nine parts below their minimum, or about to be:

| Part | At the export |
| --- | --- |
| Old news | below; told in the source, with two mails and a push still waiting |
| Low A, Low B, Low still, Kiln low | below; no sweep had seen it yet |
| Quiet A, Quiet B, Quiet still, Kiln quiet | above; an overdue PM's order takes it below |
| High | above (the tenth part) |

Kiln End's mail has no sign-in, so it stays on through a restore. Silence there can't be explained by mail being off. Two people are entitled
at Eastmill (Oda with mail and push, Bo with mail) and one at Kiln End (Oda). Nia, a Technician who chose the same, must never be told.

## Result

| | Shown | Result |
| --- | --- | --- |
| a | Orders made, every shortage in Hum, no event, inbox item, mail or push | pass |
| b | Mail, AI, an agent key, an invitation, two passwords and a phone settled in the web, list closed; no backlog | pass |
| c | Recovery tells nobody; the new fall makes one event and one message per person and channel, with a sweep between and without | pass |
| d | A first fall after the restore tells once | pass |
| e | Exported and restored again: silent stays silent, told isn't told again, a real recovery and fall tells once, the list and Open show both restores | pass |
| f | Never restored: tells as usual, once each | pass |

Each check, with what was seen, is in `never.txt` (f) and `restores.txt` (a to e).

Mail the settling itself caused in b, all expected: one invitation, to Ines. AI got its setup check and nothing else.
The export in e told Ada that it was ready, which is expected too. Every other message in `fakes-restores.json` is a new fall: 28 in all.

No service fault found.

## Checks on this commit, clean tree

| Check | Exit code | |
| --- | --- | --- |
| lint | 0 |  |
| typecheck | 0 |  |
| build | 0 |  |
| service-tests | 0 | 70 tests, 0 failed |
| web-and-phone-ai | 0 | 1349 tests, 0 failed |
| test-changed | 0 | 2839 tests, 0 failed |
| touches | 0 |  |

`service-tests` is the five named files. The other restore, stock and PM files the merge affects ran in `test-changed`, against `ab623f8`.

`--touches` names `apps/server/src/pms.ts`. What the service commit c70f5f08c says: "Sync model: no effect. The PM's schedule, work order,
outcomes and stops are written as before; the alert is one more row in the same transaction, and no model holds stock." 77d43dac6 makes no
claim. The model was not changed or run.

Not repeated, and belonging to `08d3bb493e10636d2c5cf57e80a4ceeefd253840` (round 4), not this commit: the full run from `551b19f73` (20,672 tests) and the earlier browser
drivers (`evidence/` round 4). The phone results in `evidence/1487-phone-ai/` belong to `ab623f8`.

## Gaps

- Nothing was seen on a phone, simulator or emulator. The phone here is a registered device token.
- The fakes accept everything, so a mail or push that fails and is retried after a restore isn't covered.
- One run at the real interval. Earlier trial runs, with a shorter interval, led to fixes in the driver's own expectations, not in Hum.
- Work already due keeps quiet only for its shift; the runs stay inside one shift, so the next shift's usual reminder isn't seen here.
