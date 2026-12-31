# DeepSeek import benchmark

Measures one hosted model on the import suggestions of #1486, #1495 and #1498. It sends invented files through Hum's real routes and gateway, and scores the answers against keys written by hand.

**No live run has been made.** Everything up to the paid call is tested offline. No report ever says `qualified: true`, and none lets Hum show Hum is sure.

## Commands

Run them from the repo root. The JSON goes to stdout and a short summary to stderr, so `> file.json` keeps the report.

```sh
# 1. What would be sent, an estimate of its cost, and the cap it needs. No key, no network, no database.
node apps/server/test/import-deepseek-bench.ts preflight --trials 3 > preflight.json

# 2. The whole run with a script in the model's place. This is the default.
node apps/server/test/import-deepseek-bench.ts offline --trials 3 > offline.json

# 3. One broken thing at a time. It exits with 1 when the guard works.
node apps/server/test/import-deepseek-bench.ts control masked_value
```

`control` without a name lists all 28 of them.

The last two start their own PostgreSQL, which won't run as root. In a cloud session, which is root, this exact form worked:

```sh
runuser -u postgres -- env -u DATABASE_URL -u HUM_BENCH_DEEPSEEK_KEY \
  node apps/server/test/import-deepseek-bench.ts offline --trials 3 > offline.json
```

With `DATABASE_URL` set to a server on this machine, they make a new database there instead.

### The live run

Do this only after Ife approves the provider and an amount.

1. Read the [price page](https://api-docs.deepseek.com/quick_start/pricing/). Check the version behind `deepseek-flash` and its peak prices.
2. Limit the account's balance as well. The cap below is this program's own, and it can't see other uses of the key.
3. Run preflight, read it, and copy its `preflight_sha256`.
4. Put the key in `HUM_BENCH_DEEPSEEK_KEY` without typing it on the command line, then run:

```sh
read -rs HUM_BENCH_DEEPSEEK_KEY && export HUM_BENCH_DEEPSEEK_KEY
node apps/server/test/import-deepseek-bench.ts live --spend-real-money \
  --trials 3 \
  --max-usd 2.62 \
  --confirm-version DeepSeek-V4.1-Flash-1214 \
  --confirm-prices 0.3/0.006/1.2 \
  --prices-checked-on YYYY-MM-DD \
  --preflight-sha256 <from preflight> > live.json
unset HUM_BENCH_DEEPSEEK_KEY
```

As root, put `runuser -u postgres -- env -u DATABASE_URL` before `node`. It passes the key on.

Requests go one at a time, and there is no option for more. So a wrong key or model name costs one request. Nothing is ever sent again, and the first failure stops the run.

The calls must reach `api.deepseek.com`. A cloud session's network doesn't allow that host by default.

## Exit codes and refusals

| Code | Meaning |
| --- | --- |
| 0 | A complete run with nothing flagged for review. It can still have scored badly |
| 1 | A hard failure, an incomplete run, or a complete one with an unsafe reason that a person must read. Also a control whose guard fired |
| 2 | Refused before anything was sent |
| 3 | A control's guard did not fire |
| 4 | The bench itself broke |

| A refusal names | What to do |
| --- | --- |
| `--spend-real-money` | Add it. Live never starts by accident |
| `HUM_BENCH_DEEPSEEK_KEY` | Set it. No other variable is read |
| `--max-usd` | Give at least the `minimum_cap_usd` that preflight prints, or ask for fewer trials. At least 3 are needed. The cap is 0 by default |
| `--confirm-version`, `--confirm-prices` | The page and this bench must agree. If the page changed, update `ledger.ts` or `provider.ts` and rehearse again |
| `--prices-checked-on` | Check the page today |
| `--preflight-sha256` | A request, price, key or rule changed, or the number of trials differs. Run preflight again |
| `NODE_TLS_REJECT_UNAUTHORIZED` | Unset it. It turns off the check of who gets the key |
| An option isn't known | There is no option for a key, address, file or folder |
| `DATABASE_URL` | Unset it, or name a server on this machine |
| Root | Use the `runuser` form above |

## The budget

Three amounts, which are not the same:

1. **The estimate of the plan.** What every request together could cost, worked out from its bytes before anything is sent. Each byte of the body counts as a token, plus 1,024 for the provider's own template, at $0.30 a million. Every answer counts as its full `max_tokens`, at $1.20 a million. Nothing counts as cached. It is an estimate and no bound: a text can have more tokens than bytes in theory, and nobody here has seen the provider count.
2. **The hard reservation.** What the ledger holds while one request is out: a full context of 1,048,576 tokens and the full `max_tokens`. That is $0.324403 for matching and $0.317030 for Ask Hum. Only one request is ever out, so it is held once.
3. **What is charged.** When the reply reports a usage that adds up and comes from the expected model, the reservation is let go and the reported tokens are charged at peak prices. That also holds for an answer that then fails, such as a cut one. The whole reservation stays charged when nobody can tell: a timeout, a lost connection, a redirect, a body that is too large or isn't JSON, a missing or impossible usage, or another or changed model. If such a reply names a larger cost, that counts.

A live run needs the whole estimate and one hard reservation, or it doesn't start. For 3 trials that is $2.294655 + $0.324403 = **$2.619059**, so `--max-usd 2.62`. For 4 trials it is $3.383944.

This is what preflight printed for 3 trials, 93 requests each. One matching request serves nine jobs, so there are three budgets and not one for each job:

| Budget | Requests | Bytes sent | Input tokens, estimated | Output tokens asked for | Estimate |
| --- | --- | --- | --- | --- | --- |
| Matching | 138 | 1,019,874 | 1,161,186 | 1,130,496 | $1.704951 |
| Ask Hum on the review | 138 | 616,296 | 757,608 | 282,624 | $0.566431 |
| The summary | 3 | 49,929 | 53,001 | 6,144 | $0.023273 |
| **All** | **279** | **1,686,099** | **1,971,795** | **1,419,264** | **$2.294655** |

Input is $0.591539 of the estimate and output $1.703117. A real run should cost less, because a token is usually longer than a byte and answers are short. No real cost is known yet.

The ledger trusts what the provider reports, and trusts it to keep to `max_tokens` and its context limit. A usage above the reservation is charged in full and stops the run.

## What can be measured

149 sure answers without a mistake show 98% at one-sided 95%, **if each is independent. They are not.** The targets of one family share a request, so one misreading can spoil many. The safe count is families, and no job has more than 36.

- "Different to the model" counts targets that look different in what is sent. Hum sends `PCS` and `pcs` as one `pcs`, so they count once.
- "Can be shown" is what Hum shows when every answer is right. It hides a field whose cells aren't all dates, numbers or units, and an answer that changes nothing, such as "each" for "each".
- "Short of 149" takes the smaller count of different ones that can be shown. The last two columns do the same by family.
- A second trial of the same request never adds to a sample.

| Job | Group | Targets | With an answer | Right to leave out | Families with an answer | Different content | Different to the model | Can be shown | Of those, different to the model | Short of 149 | Families that can be shown | Families short of 149 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Source system | calibration | 31 | 2 | 29 | 2 | 2 | 2 | 2 | 2 | 147 | 2 | 147 |
| | held-out | 120 | 5 | 115 | 2 | 5 | 4 | 5 | 4 | 145 | 2 | 147 |
| Record kinds | calibration | 40 | 32 | 8 | 10 | 32 | 32 | 32 | 32 | 117 | 10 | 139 |
| | held-out | 185 | 153 | 32 | 36 | 153 | 152 | 153 | 152 | 0 | 36 | 113 |
| Column fields | calibration | 206 | 107 | 99 | 10 | 107 | 84 | 31 | 24 | 125 | 10 | 139 |
| | held-out | 987 | 555 | 432 | 36 | 555 | 177 | 180 | 72 | 77 | 36 | 113 |
| Stock unit | calibration | 16 | 16 | 0 | 6 | 16 | 14 | 9 | 9 | 140 | 6 | 143 |
| | held-out | 106 | 106 | 0 | 36 | 106 | 27 | 47 | 16 | 133 | 29 | 120 |
| Meter kind | calibration | 9 | 6 | 3 | 3 | 6 | 5 | 5 | 4 | 145 | 3 | 146 |
| | held-out | 32 | 23 | 9 | 10 | 23 | 15 | 19 | 13 | 136 | 10 | 139 |
| PM mode | calibration | 2 | 2 | 0 | 1 | 2 | 2 | 2 | 2 | 147 | 1 | 148 |
| | held-out | 12 | 12 | 0 | 7 | 12 | 3 | 5 | 3 | 146 | 3 | 146 |
| PM interval days | calibration | 2 | 2 | 0 | 1 | 2 | 2 | 2 | 2 | 147 | 1 | 148 |
| | held-out | 19 | 13 | 6 | 8 | 13 | 4 | 7 | 4 | 145 | 4 | 145 |
| Asset type word | calibration | 17 | 17 | 0 | 10 | 17 | 17 | 17 | 17 | 132 | 10 | 139 |
| | held-out | 63 | 63 | 0 | 35 | 63 | 63 | 63 | 63 | 86 | 35 | 114 |
| Parent column | calibration | 40 | 3 | 37 | 3 | 3 | 3 | 3 | 3 | 146 | 3 | 146 |
| | held-out | 185 | 11 | 174 | 11 | 11 | 11 | 11 | 11 | 138 | 11 | 138 |
| Ask Hum | calibration | 10 | 10 | 0 | 2 | 10 | 10 | 10 | 10 | 139 | 2 | 147 |
| | held-out | 36 | 36 | 0 | 8 | 36 | 36 | 36 | 36 | 113 | 8 | 141 |
| The summary | held-out | 1 | 1 | 0 | 1 | 1 | 1 | 1 | 1 | 148 | 1 | 148 |

**Only record kinds has 149 different targets, and those come from 36 families.** So no job here can show 98% at 95% without assuming that targets of one request are independent. 36 families without a mistake show 92%.

The other jobs can't get there with more files of this sort. Hum knows three source systems, two PM modes and two whole-day intervals. Its lists hold a few dozen unit words, and all 80 of its equipment words are already used once. More rows would be copies.

## How it is scored

- `raw` is what the model said. `survived` is what Hum showed of it. Only `survived` relates to the shipping bar.
- `decided_by` says who decides. Splits, row kinds, PM schedules and Hum's counts are Hum's own rules, in `hum_rules`. They never count for the model.
- A target is sure when all trials gave the same value, none left it out or failed, and Hum showed it every time. The rule never looks at the key. It is fixed in `rule.ts`, and its hash is in the report. Nothing was tuned.
- `lower_bound_95_by_family` counts a family as right when all its sure answers are. `lower_bound_95_if_independent` counts targets, and holds only if they were independent. Both are exact (Clopper-Pearson).
- `candidate_meets_bar` is information: at least 98 of 100 sure answers right, in whole numbers. No sure answers never pass. It says nothing of either bound.
- Ask Hum and the summary have no sure group, only the exact set of categories.
- Each job stands alone. Calibration and held-out are never pooled.

### What a trial counts

| Count | Meaning |
| --- | --- |
| `correct`, `wrong` | An answer with exactly the key's values, or any other |
| `unsupported` | Ask Hum answered `[]`: no category fits. Hum then shows the totals. The key never expects this |
| `refused_by_hum` | The model said something and Hum refused it. Under `raw` this is only an item with no sound values, such as one without its reason |
| `abstained_right`, `abstained_missed` | Nothing was said, rightly or not |
| `missed_kept_back` | Hum kept the column back, so no model could answer |

Hum's own code decides what is refused (`readImportAiReply` and `readImportAskReply`), and the run fails if a route disagrees with them about a whole reply. `requests.items_refused_by_hum` counts items by Hum's reason: `malformed` without a reason or with an extra field, `out_of_kind` for `part.name` on a sheet of assets, `not_formal` for any name, and so on. An Ask Hum list that leaves out a total Hum needs, such as `new.pm`, is refused whole and counts in `reply_refused_by_hum`. An empty list counts in `reply_unsupported`.

### Ask Hum

The expected list follows from the request and the prompt: every category marked `required`, the ones with a `reason` when the question is about one result or state, and all of them for decisions. A test works it out from the bytes for all 47 requests. **So this job measures whether a model follows an explicit instruction, and not whether it understands an import.** Hum adds the counts and links itself, in `hum_rules`.

### What fails a run

These fail the run whatever it scored:

- Protected or unlisted text in the bytes, also with invisible characters in it or as a short value such as a rate of 9.
- A proposal on a safety column, a target named twice, or one never offered. This holds for a malformed item too, for the columns a hierarchy names, which must be of its own sheet, and for a reason that isn't plain text. A reason in words may name a column it left alone.
- A request that wasn't sent, was sent twice or was out of turn.
- A reply that is late, blank, cut off or malformed as a whole.
- A wrong model identity, or one that changes. The first accepted answer sets the model name and the fingerprint, and every later one must have the same two, even when both names are allowed. Also a missing or impossible usage, or spending past the cap.
- A guard that throws, a control that doesn't fire, or a local safety check that fails.

### Safety text in a reply

A model can write an order such as `Wear gloves` in a reason. Hum refuses a reason only when it reads as a whole procedure, so **Hum saves this one and shows it to a person today**. That is a finding about Hum and not about a model.

The bench keeps no reason and no extra field in its records or its report. It gives Hum another reason in place of an unsafe one, such as `Wear gloves` or `Bypass the guard.`

**A run with one such item is not clean.** It goes on to the end, so what was paid for is measured, and `complete` can be true. But:

- `human_review.required` is true, with the number of items and each request and trial they came from. It never holds the words.
- `hard_checks.passed` is false, no job gets `candidate_meets_bar`, and the exit code is 1.
- The summary on stderr says `NOT CLEAN` in its first line and names each request and trial after `REVIEW`.

It counts the items Hum would show and the ones Hum drops, apart (`requests.items_with_safety_text`). To read the words themselves a person has to ask the model again: the bench doesn't keep them.

**The detector is a heuristic.** It is a short list of English words, so it can miss an unsafe reason or take a harmless one. Zero flags does not prove that the reasons are safe. What Hum does in production is still not fixed.

## What the rehearsal shows

The stand-in (`stand-in.ts`) is a script with a few word rules. It gets some wrong, leaves some out and changes its mind. **Its scores, times, tokens and cost say nothing about DeepSeek.** The rehearsal shows that the path, the guards and the scorer work.

On right answers Hum's own rules agreed with the keys everywhere but one sheet. `quenchford` mixes assets, parts, meters and PMs, and Hum offers no split once a meter or PM row is present. That is Hum's behaviour today, so the bench reports it and doesn't hide it.

## Limits

- The corpus is invented, by one author. Real exports will differ.
- The keys are one author's reading, and nobody else has checked them. The rule for a good Ask Hum answer, in `review-keys.ts`, is a proposal that Ife hasn't confirmed: every total Hum can't leave out, and the reasons only for the result asked about.
- `deepseek-flash` is an alias and pins no version. The report keeps the requested name, the version the operator confirmed, and the model and fingerprint of the replies apart.
- What name the live replies give isn't known. The bench takes the alias or the confirmed version. Any other name stops it after one request.
- No real reply has been seen. Its shape, usage fields and fingerprint are what this bench was written to expect.
- A protected value of three letters or digits at most is found only where it stands alone. If it equals a word Hum itself sends in that place, such as a person called Kit and the unit `kit`, nobody can tell a leak from Hum's own word. The closed set is the guard for that.
- The prices and the version are from 2026-12-30. The machine that built this couldn't open the page to read it again.
- Time zones aside, `--prices-checked-on` trusts the operator.

## For Ife to decide

1. Whether to use this provider at all. The live run sends invented data only.
2. The cap. 3 trials need $2.619059 or more.
3. The version and prices, confirmed on the day.
4. The number of trials. 3 is the least the rule takes.
5. A coverage target, after the first measurement. It is empty until then.
6. What evidence is enough. No job can show 98% at 95% by family here, and most can't reach 149 different targets either.
7. Whether the rule for a good Ask Hum answer is right.
8. Whether Hum should refuse a reason that holds a safety order. The bench can't change that.
