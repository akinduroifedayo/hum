# DeepSeek import benchmark

Measures one hosted model on the import suggestions of #1486, #1495 and #1498. It sends invented files through Hum's real routes and gateway, and scores the answers against keys written by hand.

**No live run has been made.** Everything up to the paid call is tested offline. No report ever says `qualified: true`, and none lets Hum show Hum is sure.

## Commands

Run them from the repo root. The JSON goes to stdout and a short summary to stderr, so `> file.json` keeps the report.

```sh
# 1. What would be sent, and the most it could cost. No key, no network, no database.
node apps/server/test/import-deepseek-bench.ts preflight --trials 3 > preflight.json

# 2. The whole run with a script in the model's place. This is the default.
node apps/server/test/import-deepseek-bench.ts offline --trials 3 > offline.json

# 3. One broken thing at a time. It exits with 1 when the guard works.
node apps/server/test/import-deepseek-bench.ts control masked_value
```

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
  --trials 3 --concurrency 4 \
  --max-usd 2.50 \
  --confirm-version DeepSeek-V4.1-Flash-1214 \
  --confirm-prices 0.3/0.006/1.2 \
  --prices-checked-on YYYY-MM-DD \
  --preflight-sha256 <from preflight> > live.json
unset HUM_BENCH_DEEPSEEK_KEY
```

As root, put `runuser -u postgres -- env -u DATABASE_URL` before `node`. It passes the key on.

The first request goes alone, so a wrong key or model name costs one request. Nothing is ever sent again, and the first failure stops the run.

## Exit codes and refusals

| Code | Meaning |
| --- | --- |
| 0 | A complete run. It can still have scored badly |
| 1 | A hard failure or an incomplete run. Also a control whose guard fired |
| 2 | Refused before anything was sent |
| 3 | A control's guard did not fire |
| 4 | The bench itself broke |

| A refusal names | What to do |
| --- | --- |
| `--spend-real-money` | Add it. Live never starts by accident |
| `HUM_BENCH_DEEPSEEK_KEY` | Set it. No other variable is read |
| `--max-usd` | Give an amount above 0. It is 0 by default |
| `--confirm-version`, `--confirm-prices` | The page and this bench must agree. If the page changed, update `ledger.ts` or `provider.ts` and rehearse again |
| `--prices-checked-on` | Check the page today |
| `--preflight-sha256` | A request, price, key or rule changed, or the trials or concurrency differ. Run preflight again |
| The whole plan could cost more | Raise the cap or ask for fewer trials. At least 3 are needed |
| An option isn't known | There is no option for a key, address, file or folder |
| `DATABASE_URL` | Unset it, or name a server on this machine |
| Root | Use the `runuser` form above |

## The budget

One matching request serves nine jobs, so there are three budgets and not one for each job. For 3 trials:

| Budget | Requests | Bytes sent | Input tokens at most | Output tokens at most | Reserved |
| --- | --- | --- | --- | --- | --- |
| Matching | 138 | 1,019,874 | 1,161,186 | 1,130,496 | $1.704951 |
| Ask Hum on the review | 138 | 616,296 | 757,608 | 282,624 | $0.566431 |
| The summary | 3 | 49,929 | 53,001 | 6,144 | $0.023273 |
| **All** | **279** | **1,686,099** | **1,971,795** | **1,419,264** | **$2.294655** |

- Input: every byte of the body counts as a token, plus 1,024 for the provider's own template, at $0.30 a million. That is $0.591539.
- Output: the full `max_tokens` of every request, at $1.20 a million. That is $1.703117.
- One trial reserves $0.764885. A real run should cost less, because a token is usually longer than a byte and answers are short. No real cost is known yet.
- Each request reserves its worst case first. Only a valid usage in the reply frees the rest. A timeout or a bad reply counts in full.

## What can be measured

149 sure answers without a mistake show 98% at one-sided 95%, if each is independent. "Different to the model" counts targets that look different in what is sent. "Can be shown" is what Hum shows when every answer is right: it hides a field whose cells aren't all dates, numbers or units, and an answer that changes nothing, such as "each" for "each".

| Job | Group | Targets | With an answer | Right to leave out | Families | Different content | Different to the model | Can be shown | Of those, different to the model | Short of 149 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Source system | calibration | 31 | 2 | 29 | 2 | 2 | 2 | 2 | 2 | 147 |
| | held-out | 120 | 5 | 115 | 2 | 5 | 4 | 5 | 4 | 145 |
| Record kinds | calibration | 40 | 32 | 8 | 10 | 32 | 32 | 32 | 32 | 117 |
| | held-out | 185 | 153 | 32 | 36 | 153 | 152 | 153 | 152 | 0 |
| Column fields | calibration | 206 | 107 | 99 | 10 | 107 | 84 | 31 | 24 | 125 |
| | held-out | 987 | 555 | 432 | 36 | 555 | 177 | 180 | 72 | 77 |
| Stock unit | calibration | 16 | 16 | 0 | 6 | 16 | 14 | 9 | 9 | 140 |
| | held-out | 106 | 106 | 0 | 36 | 106 | 27 | 47 | 16 | 133 |
| Meter kind | calibration | 9 | 6 | 3 | 3 | 6 | 5 | 5 | 4 | 145 |
| | held-out | 32 | 23 | 9 | 10 | 23 | 15 | 19 | 13 | 136 |
| PM mode | calibration | 2 | 2 | 0 | 1 | 2 | 2 | 2 | 2 | 147 |
| | held-out | 12 | 12 | 0 | 7 | 12 | 3 | 5 | 3 | 146 |
| PM interval days | calibration | 2 | 2 | 0 | 1 | 2 | 2 | 2 | 2 | 147 |
| | held-out | 19 | 13 | 6 | 8 | 13 | 4 | 7 | 4 | 145 |
| Asset type word | calibration | 17 | 17 | 0 | 10 | 17 | 17 | 17 | 17 | 132 |
| | held-out | 63 | 63 | 0 | 35 | 63 | 63 | 63 | 63 | 86 |
| Parent column | calibration | 40 | 3 | 37 | 3 | 3 | 3 | 3 | 3 | 146 |
| | held-out | 185 | 11 | 174 | 11 | 11 | 11 | 11 | 11 | 138 |
| Ask Hum | calibration | 10 | 10 | 0 | 2 | 10 | 10 | 10 | 10 | 139 |
| | held-out | 36 | 36 | 0 | 8 | 36 | 36 | 36 | 36 | 113 |
| The summary | held-out | 1 | 1 | 0 | 1 | 1 | 1 | 1 | 1 | 148 |

**Only record kinds has enough, and only if 36 families are enough.** Targets of one family share a request, so they aren't independent.

The other jobs can't get there with more files of this sort. Hum knows three source systems, two PM modes and two whole-day intervals. Its lists hold a few dozen unit words, and all 80 of its equipment words are already used once. More rows would be copies. A second trial of the same request never adds to a sample.

## How it is scored

- `raw` is what the model said. `survived` is what Hum showed of it. Only `survived` relates to the shipping bar.
- `decided_by` says who decides. Splits, row kinds, PM schedules and Hum's counts are Hum's own rules, in `hum_rules`. They never count for the model.
- A target is sure when all trials gave the same value, none left it out or failed, and Hum showed it every time. The rule never looks at the key. It is fixed in `rule.ts`, and its hash is in the report. Nothing was tuned.
- `candidate_meets_bar` is information: at least 98 of 100 sure answers right, in whole numbers. No sure answers never pass. The exact 95% lower bound (Clopper-Pearson) stands beside it.
- Ask Hum and the summary have no sure group, only the exact set of categories.
- Each job stands alone. Calibration and held-out are never pooled.

These fail the run whatever it scored: protected or unlisted text in the bytes, a proposal on a safety column, a target named twice or never offered, a request that wasn't sent or was sent twice, a reply that is late, blank, cut off or malformed, a wrong or changing model identity, a missing or impossible usage, and spending past the cap.

These are counted and scored as wrong, because Hum drops them itself: a value outside the offered words, a malformed item in a sound reply, and a required category left out. See `requests.items_outside_vocabulary` and `requests.items_malformed`.

## What the rehearsal shows

The stand-in (`stand-in.ts`) is a script with a few word rules. It gets some wrong, leaves some out and changes its mind. **Its scores, times, tokens and cost say nothing about DeepSeek.** The rehearsal shows that the path, the guards and the scorer work.

On right answers Hum's own rules agreed with the keys everywhere but one sheet. `quenchford` mixes assets, parts, meters and PMs, and Hum offers no split once a meter or PM row is present. That is Hum's behaviour today, so the bench reports it and doesn't hide it.

## Limits

- The corpus is invented, by one author. Real exports will differ.
- The keys are one person's reading. The rule for a good Ask Hum answer, in `review-keys.ts`, is a proposal that Ife hasn't confirmed: every total Hum can't leave out, and the reasons only for the result asked about.
- `deepseek-flash` is an alias and pins no version. The report keeps the requested name, the version the operator confirmed, and the model and fingerprint of the replies apart.
- What name the live replies give isn't known. The bench takes the alias or the confirmed version. Any other name stops it after one request.
- The prices and the version are from 2026-12-30. The machine that built this couldn't open the page to read it again.
- Time zones aside, `--prices-checked-on` trusts the operator.

## For Ife to decide

1. Whether to use this provider at all. The live run sends invented data only.
2. The cap. The plan for 3 trials needs $2.294656 or more.
3. The version and prices, confirmed on the day.
4. The number of trials. 3 is the least the rule takes.
5. A coverage target, after the first measurement. It is empty until then.
6. Whether 36 families are enough to claim 98% for record kinds, and what to do for the jobs that can't reach 149.
7. Whether the rule for a good Ask Hum answer is right.
