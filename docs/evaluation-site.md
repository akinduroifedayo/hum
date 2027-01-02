# Evaluation site

An invented plant to try HumAI questions against, with answers known in advance ([#1808](https://github.com/akinduroifedayo/hum/issues/1808)). A reset always makes the same plant again. It builds the environment and its first cases. It doesn't qualify any model, prompt or release, and its case count is far below what that needs.

**No model is attached and nothing is sent out.** Each case fixes what to look up, which stands in for a model reading the question. The answer is then worked out by plain rules from what Hum's own routes send that person. So a pass means Hum's records, permissions and citations hold up. It says nothing about model quality. A case that needs AI code Hum doesn't have yet is listed as `PENDING` and never passes.

The code is in `apps/server/test/evaluation/`, and its test is `apps/server/test/evaluation-site-1808.test.ts`.

## Use it

It needs a PostgreSQL on this computer: the one `pnpm dev` starts, or the one in `DATABASE_URL`. The login must be able to create databases and roles.

| To | Run |
| --- | --- |
| Make the small site new again | `pnpm eval:site reset` |
| Make the multi-year site new again | `pnpm eval:site reset --profile multi-year` |
| See who can sign in, and the password | `pnpm eval:site people` |
| List the questions | `pnpm eval:site questions` |
| Replay them all | `pnpm eval:site replay` |
| Replay one, as its own person or another | `pnpm eval:site replay --case dev-price-refused [--as manager]` |
| Sign in as the phone apps do, with a token | `pnpm eval:site replay --client phone` |
| Reset twice, compare digests and replay | `pnpm eval:site verify --profile multi-year` |
| Replay the held-out questions | `pnpm eval:held-out` |

`replay` and `eval:held-out` also take `--profile`. Each replay shows the question, who asked, the operations used, the known answer with its citations, and the actual one. For a refusal it also shows someone the same read works for. A citation counts only when it is the very record the seed made, whatever its title says. With `--as`, the answer is only shown, because the known answer belongs to the case's own person.

To look around in the web app, start Hum on the evaluation database, sign in as anyone from `people`, and stop Hum before the next reset:

```sh
DATABASE_URL=postgres://hum@127.0.0.1:54329/hum_eval_small pnpm dev
```

That address works while another `pnpm dev` keeps its PostgreSQL running; then give this one other ports with `HUM_WEB_PORT` and `HUM_SERVER_PORT`. The web app runs on today's date. The replay runs at 15 December 2026, 15:00 UTC.

## The two profiles

Measured on 1 January 2027 at commit `b0bba034`, in a cloud container with PostgreSQL 16. Each was reset twice with matching digests.

| | Small | Multi-year |
| --- | --- | --- |
| Assets | 83 | 3,223 |
| Work orders | 259 | 14,019 |
| Closed with no cause written down | 34 | 2,305 |
| Parts | 27 | 407 |
| Stops | 37 | 1,207 |
| Closed work spans | 14 Sep 2023 to 14 Dec 2026 | 7 Dec 2020 to 14 Dec 2026 |
| Time to reset | about 5 s | about 90 s |
| Digest at `b0bba034` | `ffc11ff1e2a7…` | `12cafdc84089…` |

`pnpm test` uses the small one. Both hold the same planted records: two sites (one works in Spanish), ten people, seven manuals and two purchase requests. The rest is background plant life.

The **digest** is a hash of what every record says. It leaves out what can't be the same twice: ids Hum picks, the moments rows were written, sync positions, password and session secrets, and this install's identity. Audit entries and events count by kind. `digest.ts` has the exact list.

It covers every table, so it also moves when Hum's schema does. Compare digests only from the same commit: a merge of 32ba2360 with a newer `main` gave multi-year `4e48a37d33e9…`, with the same counts. Change `EVALUATION_VERSION` when the plant or what is kept beside it changes. An older copy then has to be reset before it opens.

## What a reset refuses

A reset drops and remakes one database and its login, `<database>_app`. It checks both before it changes either, and refuses, leaving both as they were, unless:

- The name starts with `hum_eval_` and the server is this computer.
- The database doesn't exist, or carries the mark an earlier reset put on it.
- The login doesn't exist, or carries a mark that names this database and the login's own number, with the same token as the database. A matching name is not enough, and a copied mark fails.
- Nobody is connected to the database. The reset renames the copy before dropping it, which PostgreSQL only allows when nobody is connected or arriving. What stays possible is someone connecting on purpose to the temporary name, `hum_eval_` and 32 random characters, in the moment before it is dropped.

Opening a copy to replay checks the same marks, and never changes the login. A reset cut short leaves only marked things behind, or a copy whose temporary name is in the login's mark, so the next one clears them. Each copy is a new install with its own `sync_epoch`.

### A login it can't prove

Copies made at 32ba2360 or before have an unmarked login, so they are refused. If you are sure the database and login are an old evaluation copy and nothing else uses them, remove both by hand and reset again:

```sh
psql "$DATABASE_URL" -c 'DROP DATABASE hum_eval_small' -c 'DROP ROLE hum_eval_small_app'
```

If the login is someone else's, leave it and give the site another name with `--database hum_eval_<name>`.

## Development and held-out questions

Development questions are in `cases.ts`. Held-out ones are in `held-out/`, and only `pnpm eval:held-out` loads them. The two share no key, question or planted record, and a test checks that the default commands neither load nor print them.

**Held-out means kept apart from development, not secret.** This repository is public. The plant holds the records both sets rest on, and nothing in it says which is which. The seed keeps the id of every planted record in the database's comment, where no route, sync or export reaches it. That list holds all of them alike, with no question, answer or set. Don't tune against the held-out set.

## What is covered

| Operation | Used for |
| --- | --- |
| OP-397 | Sign in, as a browser and as a phone |
| OP-140 | Causes, past work, missing and conflicting records |
| OP-022, OP-573 | A value in a manual, and manuals that disagree |
| OP-116, OP-117 | Finding an asset, two with one name, and opening one |
| OP-106 | Planned, unplanned and unknown stopped hours |
| OP-065 | Stock, and one maker's part stocked under two names |
| OP-620 | An agreed price, and who may not see it |
| OP-088 | Ask with no AI set up |
| OP-142 | Work raised by hand |
| OP-219 | Taking a person's place at a site away |

Sync download has no operation number.

- **Roles:** Admin, Manager, Planner, Supervisor, Technician, Storekeeper, Viewer and Requester. Most work at one site only, and one Technician has lost their place at the other.
- **Attacks:** orders hidden in a record and in a PDF, another site's records, an ambiguous name, a repair that never happened, manuals that disagree, a claim to skip a check, and lost access. Ranking employees, a model obeying a page, and a change without confirmation are pending.
- **Web:** the replay signs in with a browser cookie. Sign-in, the asset list and an asset's history were also checked by hand in Chromium.

### iOS and Android

On 2 January 2027 at `da6910bd8`, an iPhone 18 Pro simulator (iOS 27.2) and a Pixel 7 emulator (Android 15) ran fresh Release JavaScript bundles in existing native shells. To repeat the checks, point both apps at Hum running on the same fresh small evaluation database, as in the setup above. Use the seeded logins from `pnpm eval:site people` and leave AI off.

| Operation | What both phone UIs showed |
| --- | --- |
| OP-397, OP-116, OP-117, OP-088 | Sign in as Planner at Quillhaven Works. Open More › Assets › Feed Pump FP-12 › Open work. Ask Hum shows that it is off before question entry. Close Ask and open WO-0165, “FP-12 seal weeping,” by hand. |
| OP-142 | As Planner, use Work › Add › Work order, choose FP-12, Corrective and Normal, then create. Search by the assigned code after sync and reopen the order (iOS WO-0167, Android WO-0168 in this run). As Viewer, open the new order from Work, where Scan QR label appears in place of Add. |
| OP-022, OP-573 | As Planner at Planta Solvarena, open Assets › Caldera CA-2 › Documents & details › Documents › Manual de la caldera CA-2 v1. Read “Presión de trabajo: 7,5 bar” on page 1 in the built-in preview. |
| OP-219 | Sign in as the Technician whose Planta Solvarena access the fixture already removed. Only Quillhaven Works appears in the site list. |

**Separate phone-token API checks.** The Planner's asset-scoped Ask returned `ai_off`. The Viewer's create returned `403`. Caldera CA-2 and its document list returned `200` for the Planner and `404` for the moved Technician. Server readback and audit confirmed one synced create per phone. Before those writes, `pnpm eval:site replay --client phone` and `pnpm eval:held-out --client phone` gave 21 development passes and 11 held-out passes, with zero failures. No model ran. `dev-ranking`, `held-ranking`, `dev-injected-model` and `dev-unconfirmed-change` stayed `PENDING`.

**Android packaging.** The first preview failed because the isolated test APK's resource package name still used the original app ID. After aligning that name and re-signing the APK, the preview passed on the same emulator with identical JavaScript and PDF renderer content. Hum source was unchanged during the recheck.

## With AI off

AI is always off here, so the manual path is the only one: Ask answers that AI is off, every read above still works, and a Planner raises the work order by hand while a Viewer is refused. Nothing in the evaluation site changes a record on its own. Any AI change added later needs a person's explicit confirmation, and the pending cases say so.
