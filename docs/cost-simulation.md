# Cost and waiting-time simulator

Compares what HumAI might cost, and how long people might wait, at a small, a medium and a large installation ([#1825](https://github.com/akinduroifedayo/hum/issues/1825)).

**Every number is simulated.** The usage, times and rates are invented. No AI is called, nothing was measured and nothing is sent out. Cost units are made up: they are not money, match no provider's rates and set no price. Use it to see how the parts push on each other, not to forecast a bill or promise a speed.

The code and fixtures are in `apps/server/test/cost-simulation/`, and the test is `apps/server/test/cost-simulation-1825.test.ts`. It needs no database or network.

## Use it

| To | Run |
| --- | --- |
| Compare the three sizes | `pnpm eval:costs compare` |
| Compare some of them | `pnpm eval:costs compare --size small --size large` |
| Compare your own copy with the original | `pnpm eval:costs compare --size small --fixture my-plant.json` |
| See what happens when something goes wrong | `pnpm eval:costs cases [--case fallback-refused]` |
| Get the results as JSON | `pnpm --silent eval:costs compare --json` |

To try a change, copy `fixtures/small.json`, edit it and pass it with `--fixture`. A file with a negative or endless number, a rate outside 0 to 1, or a missing or unknown setting is refused. The message names every problem, and the exit code is 1. The same input always gives the same output, byte for byte, on the same Node version.

## What a fixture sets

| Setting | Meaning |
| --- | --- |
| `seed` | Picks the random numbers. Each kind of work has its own run of them, so editing one leaves the others alone. |
| `aiEnabled` | `false` is a month with AI off. |
| `monthlyLimit` | In cost units, or `null` for none. |
| `priority` | The five priorities, most important first. |
| `rates` | Cost units for a block of text, a minute of speech, a page, a lookup, a gigabyte kept for a month, and the fixed cost of a month. |
| `manual` | Work people do by hand, and how long it takes. |
| `tasksPerMonth`, `perAttempt` | How many tasks are asked for, and what each try uses. |
| `seconds` | Median and 95th percentile of one try. |
| `busyRate` | Share of tries turned away before any work was done. Only these are tried again. |
| `lostRate` | Share cut off part way. Nobody knows if they were done, so they are never sent again. |
| `unusableRate` | Share whose answer fails Hum's checks. Never sent again. |
| `retries` | How many extra tries (10 at most), and the first wait. Each later wait is twice as long. |
| `fallback` | Another route, used once after the last try is turned away, and only if it is `qualified`. `null` for none. |
| `stored` | Megabytes kept for each task, and for how many months. |

The kinds of work are simple questions, answers from documents, recordings, lookups, investigations, watching for problems, reading new documents, suggesting categories, and evaluations. Storage is a cost of each, and has no waiting time.

## How the numbers are worked out

- **Time for a task** is every try, plus every wait between tries, plus the fallback if it was used. It ends at an answer or at being told it failed. Failed tasks count, because people wait for those too.
- **One try's time** is drawn from a lognormal spread with the median and 95th percentile the fixture gives.
- **Median and 95th percentile** are nearest rank: the smallest time with at least 50% or 95% of the started tasks at or under it.
- **Few tasks give rough times.** The small installation has 25 investigations a month, so its 95th percentile is its second slowest one. Don't read a difference between sizes into that.
- **Cost of a task** is every try at full cost, whether it worked or not, plus the fallback and storage. A real provider may not charge for a try it turned away, so this leans high.
- **Storage** is a steady month: a month's tasks, times megabytes, times months kept. 1,000 megabytes make a gigabyte.
- **Cost per successful task** is all of that kind's cost over the tasks that succeeded. For the month as a whole it also includes the fixed cost. With no successes it says `not available`.
- **Cost by purpose** shows storage and fixed costs on their own lines, so the lines add up to the total.

The targets come from the [roadmap](../specs/hum-ai-roadmap.md#release-evidence) and are provisional: under 1 second for lookups, 3 for simple questions and 8 for answers from documents. The roadmap sets none for the rest. Its target of showing progress within 3 seconds isn't simulated.

## When money is short

This shows the order decided in [#1796](https://github.com/akinduroifedayo/hum/issues/1796). It doesn't enforce a budget in Hum; that is #1815.

Work runs in priority order, and kinds of work with the same priority take turns. A task starts only if the most it could cost, with every retry and the fallback, still fits. The first one that doesn't fit stops all new work, so the limit is never passed by tasks. The fixed cost is owed whatever the limit. The report says which alerts (50, 75 and 90%) were reached, what was held back and why.

A real month arrives in time order, not priority order. This shows who loses out, not on which day.

## Operations

| Work | Operations |
| --- | --- |
| Simple questions | OP-088, OP-089 |
| Answers from documents | OP-022, OP-024 |
| Recordings | OP-041, OP-037, OP-038 |
| Lookups | OP-091, OP-116 |
| Investigations | OP-019, OP-020 |
| Watching for problems | OP-095, OP-193 |
| Reading new documents | OP-027, OP-251 |
| Suggesting causes and categories | OP-111, OP-014 |
| Evaluations | None in the register |
| An admin's controls | OP-223, OP-229, OP-230 |
| The same work by hand | OP-142, OP-117, OP-044 |

These say which operations each kind of work stands for. The simulator runs none of them, so their status in the register doesn't change. The test checks each ID against the register.

## What it can't show

- **Roles.** The simulator has no people in it. Who may ask, and who may change AI settings, is checked in `ask-1259.test.ts`, `ai-settings.test.ts` and `phone-ai-settings.test.ts`.
- **Work by hand with AI off.** Here it is the same with AI on or off because the calculation keeps them apart. That is an assumption, not proof. `evaluation-site-1808.test.ts` shows it in Hum's server: with AI off, a Planner raises work and a Viewer is refused.
- **Web, iOS and Android.** No app was run, and the times leave out screens, networks and phones.
- **Busy hours.** Tasks don't queue behind each other, so many people asking at once isn't simulated.
- **Real quality, prices or speed.** Those need measured use and a separate approval to spend.
