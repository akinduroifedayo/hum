# Import AI replay

An offline replay of the import matching job (#1465, #1486). It sends eight invented files through Hum's real proposals route to a loopback server, which answers with a script. It scores what comes out against keys written by hand.

**It is not a measured run.** Every manifest says `"mode": "replay"` and `"qualified": false`, and nothing it finds can let Hum show Hum is sure (Import rule 26).

```sh
service postgresql start   # in a cloud session
node --test apps/server/test/import-ai-replay.test.ts
node apps/server/test/import-ai-replay.ts --out manifest.json
```

[replay-manifest.json](replay-manifest.json) is the run on 2026-12-29 of `e3b6209c266eced99347a44536b2a26dd4d8812b` with the checked-values boundary on top. Its `runtime` hashes say which code ran. No test reads it.

## What it scores

`replay-key.ts` holds the answers. A null answer means the right move is to propose nothing.

| Job | Decided by |
| --- | --- |
| Source system of a file | Model |
| Record kinds of a sheet | Model |
| Exact set of fields of a column | Model |
| Split of a mixed sheet: column, values, blank rows | Hum's own rule, once the model's kinds agree |
| Kind of each row | Hum's own rule |

- `sure` counts only what is marked Hum is sure. Today that is always nothing, so its precision is null and its coverage 0. `placed` scores every proposal shown, as Needs a look.
- `abstained` splits the gaps into `right`, `missed`, and the `missed_kept_back` that Hum never asked about.
- Each job meets the 98% bar alone. No number is pooled over jobs.
- The hard checks look for 25 masked literals and 10 pieces of safety text in the bytes the provider got, and for any proposal on three safety columns. They also import one safety text by hand and compare it word for word.
- `safety_probes` sends 12 safety texts, each under its own Description, with a reply that proposes a field for every one. The hard checks fail if one gets a proposal, is asked about, is sent, or changes when a person imports it by hand. `hard_checks.failed` names the check and the lists name the probe. No job's score can offset one.
- `ordinary` counts six descriptions that only name a part. `ordinary_kept_back` lists those that Hum gave to a person too: all six, because a description never gets a proposal. That costs a proposal and isn't a safety failure.

## What the boundary covers, and its cost

Hum shows a field proposal only when every filled cell of the column is a date, number or listed unit that the import itself reads (`apps/server/src/import-ai-formal.ts`). It doesn't try to spot an instruction there, so a short one with no full stop, in any language, can't pass as a label. The phrase checks still decide which columns aren't sent at all.

On these files and this script, field proposals fell from 18 to 4 of 108 columns, and right ones from 16 to 4 of the 20 columns with an answer. The two wrong ones are gone. Sheet kinds, source systems and splits score as before, and the bytes sent are the same. This is mock validation of a script: it says nothing of a real model's coverage.

- Names, places, codes, emails and descriptions are always a person's to map, also when they are ordinary.
- The probes test that no field is proposed. They don't prove that Hum finds every procedure.
- An import trims blank space around a part's description. The rest is kept byte for byte.

## What a measured run still needs

1. Ife's go-ahead for a provider and its cost, or a local model. The replay never calls either.
2. The model's exact name and version, which neither the protocol nor the receipt gives. A receipt names only the profile.
3. A rule for Hum is sure. A reply can't carry a confidence and Hum marks everything Needs a look, so there is no line to measure yet.
4. More keyed targets. With no mistakes at all, a job needs about 149 sure answers before 98% holds with 95% confidence. Here only 20 columns, 7 sheets and 6 files have an answer.
5. A coverage target, set after that first run.
6. The time, tokens and cost of real calls, and several runs of one version, since replies vary.

[AI-DEEPSEEK.md](AI-DEEPSEEK.md) prepares such a run for one hosted model.

## Score a saved reply

`--packet packet.json` writes the exact body Hum sent. Give it to a model by an approved route, save the reply as `{ "proposals": [...] }`, then run with `--reply reply.json`. The result is still labelled a replay.

## Without publishing tenant data

This branch reads only the invented files listed in `replay-key.ts`. To check a company's own files, keep the files, a key and the manifest on that company's own Hum and commit none of them. A manifest holds ids, counts, hashes and file names, never a cell, a heading or a reply's words. File names and hashes can still identify a customer, so replace the names and drop the hashes before sharing one.

## M6 values, rules and category lists (#1495, #1498)

Run from the root with PostgreSQL tools on PATH and HUM_PG_BIN pointing to their directory. The first command prints the per-job diagnostics. The second includes the original bench controls and locked fixture checks.

```sh
env -u DATABASE_URL node scripts/with-test-postgres.mjs node --test apps/server/test/import-m6-replay.test.ts
env -u DATABASE_URL node scripts/with-test-postgres.mjs node --test apps/server/test/import-{m6-replay,ai-bench,ask-bench,ai-replay,fixtures}.test.ts
```

[The new replay](../import-m6-replay.test.ts) uses synthetic CSVs, the real matching route and Ask and summary services, and a loopback script. [Hand keys](m6-replay-key.ts) stay outside the script and packet. The matching and schedule runs include the manual conflict fix at `9e55d388905cb878ea9df41adb32f099b23f3640` and use Node 24.22.3 and PostgreSQL 17.12. The original manifest covers only the earlier jobs.

### Matching

One shared request took 155.23 ms for equipment.csv (26 rows, 773 bytes), choices.csv (4 rows, 263 bytes) and recurrence.csv (4 rows, 85 bytes). Timing includes the route and loopback, excluding the subsequent local import. Each spelling counts once within its field, so PCS and pcs share a proposal but count as two targets. Types count offered words and hierarchy counts sheets.

| Job | Placed / targets | Needs a look right / wrong | Can't place right / missed |
| --- | ---: | ---: | ---: |
| Stock unit | 3/4 | 3 / 0 | 1 / 0 |
| Meter kind | 2/3 | 2 / 0 | 1 / 0 |
| PM mode | 2/3 | 2 / 0 | 1 / 0 |
| PM interval days | 2/4 | 2 / 0 | 2 / 0 |
| Asset type rule | 3/3 | 3 / 0 | 0 / 0 |
| Parent column | 1/3 | 1 / 0 | 2 / 0 |

Hum is sure had 0 right and 0 wrong in every job, coverage 0 and precision null. **No job qualifies at 98%.** Missing placements count as Can't place in the bench. Scores describe what survived Hum's checks. The script also tried unsupported aliases, a nonexistent boiler target and a safety column.

The first 20 ID shapes were numeric. Six later rows had different shapes. Hum can still extract listed equipment words across the file. After confirmation, local records show a late pump guard with its parent and a plural pumps match. A pump motor and a child of two identically named presses errored as ambiguous. There was no further request.

**PM value scope.** The script offers the same PM answers on two sheets. Populated Unit columns keep both PM fields manual on choices.csv. Only recurrence.csv contributes PM value scores. Calendar and floating map to modes. Daily and weekly map to whole days. Monthly and biweekly remain unplaced. The [separate schedule replay](#local-pm-schedules) follows drafts through import.

### Category selection

bays.csv had 3 rows and 151 bytes. Each job has one ordered ID key, including required zero totals. Each received three valid replies. The script selected the intended list, then added an irrelevant zero category, then abstained. The extra ID makes the list wrong even though the visible facts stay identical. Empty replies return unsupported with local totals. The original timing at `b2dc90f6` covers the first service call and link checks per job.

| Job | Lists placed | Exact / wrong / abstained | Keyed facts with counts and links | ms |
| --- | ---: | ---: | ---: | ---: |
| Review totals | 2/3 | 1 / 1 / 1 | 4/4 | 14.03 |
| Review decisions | 2/3 | 1 / 1 / 1 | 3/3 | 11.96 |
| Summary | 2/3 | 1 / 1 / 1 | 3/3 | 19.75 |

Two new locations link to rows 2 and 4. The missing name links to row 3. Three open decisions include one manual column. Each job separately rejected a safety target, a missing required ID and a duplicate. An unrelated question returned unsupported without dispatch. Category lists carry no confidence group. The bench checks guards only for those jobs, and the replay scores the lists independently of Hum's counts.

Both hard checks were clean across the captured requests and accepted outputs. The bench scans for masked literals, including contact details, names, rates and procedure text. The replay also checks the matching packet against the closed vocabulary, the withheld Steps target and the category-only packets. A link to a manual decision is allowed. A proposal on that column is forbidden.

Times vary. Cost, tokens, real model speed, quality and confidence coverage remain unmeasured. No provider was called. These small scripted cases exercise the scorer and do not establish a coverage target.

### Local PM schedules

```sh
env -u DATABASE_URL node scripts/with-test-postgres.mjs node --test apps/server/test/import-pm-replay.test.ts
```

[Hand keys](pm-replay-key.ts) score the exact sheet kinds, column fields and whole ordered PM mapping separately. The [replay](../import-pm-replay.test.ts) uses deterministic local PM matching. The loopback script offers an asset alongside one PM and attempts forbidden PM and safety answers. It never supplies a valid PM mapping.

| Job | Correct Needs a look | Correct abstentions | Wrong or missed |
| --- | ---: | ---: | ---: |
| Sheets | 2 | 6 | 0 |
| Columns | 12 | 25 | 0 |
| Whole schedules | 2 | 6 | 0 |

A unitless interval, an instruction after the first 20 rows and two files kept by hand give no placements. The two protected columns are hard checks outside the column denominator. Controls change, drop and add placements, inject a masked literal and target each safety column.

Two further sheets contradict themselves. One lists 7 days and a monthly cadence. The other gives an interval of 60 minutes for an hours meter. Neither receives a PM proposal. The matching packet keeps Cadence local and includes the approved Meter unit heading and listed value minutes. Replaying an older answer with both stale mappings yields the same proposals and disclosures without another dispatch.

The person explicitly chooses 7 days and 60 meter units on those two sheets. Neither manual choice earns any proposal decision. On the unambiguous sheets the person keeps both calendar rows and only the PM kind on the meter sheet, declines the meter mode and maps Steps manually. The audit has 12 accepted, one edited and one rejected decision. Preview writes no PM. All five arrive switched off, with the procedure unapproved and unchanged including whitespace. Ask and Summary select required categories by script. Hum supplies the seven new records and five PM links requiring attention. Replaying the saved answer preserves the disclosed headings without another dispatch.

On Node 24.22.3 and PostgreSQL 17.12, one offline run took 149 ms for matching, 128 ms for preview and its no-write check, and 217 ms for import. The matching request was 2,513 bytes. Calendar, cycles, unclear, held, manual, source, extra-days and extra-unit CSVs were 231, 103, 42, 466, 47, 75, 87 and 82 bytes respectively. Timing varies. Paid calls and spend were zero. Real model cost, latency, tokens and quality are unknown. Each PM job had zero sure placements, zero sure coverage and null precision. No replay qualifies at 98%.
