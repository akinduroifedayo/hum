# Visual replay for PR #1778 (preventive coverage)

For independent web, iPhone and Android reviewers. All data is invented and lives in a throwaway database on your machine. Nothing here is a verdict.

This PR builds no screen. Three existing places show new words:

| Where | Web | iPhone and Android |
| :-- | :-- | :-- |
| Undo dialog of an import | yes | not on phones |
| Manage › Audit trail: the list, and one entry opened | yes | yes, `AuditTrailScreen.tsx` with `EntryRow` and `EntryScreen` in `audit/ui.tsx` |
| Assets › a machine › Activity tab, and one entry opened | yes | yes, `AssetsTab.tsx` with `ActivityPanel` in `audit/ui.tsx` |

Who sees them: a machine's Activity is for every role except Requester, the site's Audit trail is for Managers and Admins, and import Undo is for Admins. This PR changes none of that.

## People and machines

`scripts/dev-fixture.mjs` makes company Northfield Foods, site Dallas Plant 02 (`D02`) and its people. They share one made-up password: the `const password` line of that file.

| Sign in as | Role | Use |
| :-- | :-- | :-- |
| `ada.admin@example.test` | Admin for the company | import, Undo, Audit trail; refused an exception |
| `mei.tanaka@example.test` | Manager at D02 | refused an exception |
| `sam.kim@example.test` | Supervisor at D02 | adds, changes and withdraws |
| `dana.reyes@example.test` | Technician at D02 | reads a machine's Activity |

`coverage-fixture.mjs` then makes, through Hum's API only:

- Import 1, `machines.csv`: **Depanner DP-7** and **Shrink Wrapper SW-2**, both on Line 3.
- An exception on Depanner DP-7, added, then its reason changed. It stands, so it holds the undo back.
- An exception on Shrink Wrapper SW-2, added, then withdrawn.

## Start

Use a new database each time. From a checkout of the PR head, start Hum as [cloud.md](https://github.com/akinduroifedayo/hum/blob/main/.agents/skills/verify-hum/references/cloud.md) (Linux) or [SKILL.md](https://github.com/akinduroifedayo/hum/blob/main/.agents/skills/verify-hum/SKILL.md) (Mac) says, with these ports:

```sh
node .agents/skills/verify-hum/scripts/hum-verify.mjs start \
  --evidence "$ROOT/evidence" --web-port 5867 --server-port 4867 --pg-port 54867
```

After `HUM_VERIFY_READY`, in a second terminal at the root of the same checkout:

```sh
curl -fsSL -o /tmp/coverage-fixture.mjs \
  https://raw.githubusercontent.com/akinduroifedayo/hum/evidence/pr-1778-replay/.pr-1778/coverage-fixture.mjs
node /tmp/coverage-fixture.mjs
```

It prints each call and its answer, and stops on any it doesn't expect:

```
Import made, number 1
Undo of the import: ready []
Ada (Admin) adds an exception -> 403 role_refused
Mei (Manager) adds an exception -> 403 role_refused
Sam adds an exception on Depanner DP-7 -> 200
Sam changes its reason -> 200
Sam adds an exception on Shrink Wrapper SW-2 -> 200
Sam withdraws the exception on Shrink Wrapper SW-2 -> 200
Undo of the import: blocked [{"kind":"pm_coverage_exception","count":1,"on":1,"records":[{"id":"<id>","code":"AST-0005","name":"Depanner DP-7"}]}]
```

The calls it makes, for doing one by hand (`$S` is `/api/sites/<site id>`; send `authorization: Bearer <token>` from `POST /api/auth/sign-in`):

| Call | Body |
| :-- | :-- |
| `POST $S/imports/preview`, then `POST $S/imports` | the file; then the same with `id` and the preview's `digest` |
| `GET $S/pm-coverage` | |
| `POST $S/pm-coverage/exceptions` | `{"id": "<new uuid>", "asset_id": "<machine>", "reason": "…"}` |
| `PUT $S/pm-coverage/exceptions/<id>` | `{"version": 1, "reason": "…"}` |
| `POST $S/pm-coverage/exceptions/<id>/withdraw` | `{"version": 2}` |
| `GET $S/imports/<id>/undo` | |

## Web, http://127.0.0.1:5867

1. As Ada: Manage › Import › Import 1 › **Undo Import 1**. The dialog says `Import 1 can’t be undone`, `These were made since and depend on it.`, `1 PM coverage exception` and `On 1 imported asset`. The row opens to list Depanner DP-7. The only button is `Close`.
2. Manage › Audit trail. Newest first, all by Sam Kim, Supervisor:

   | Record | Change | Before → After |
   | :-- | :-- | :-- |
   | AST-0006 Shrink Wrapper SW-2 | PM coverage exception withdrawn | No → Yes |
   | AST-0006 Shrink Wrapper SW-2 | PM coverage exception added | Runs only for the winter order |
   | AST-0005 Depanner DP-7 | PM coverage exception reason changed | Leased; the vendor services it → Leased until March; the vendor services it monthly |
   | AST-0005 Depanner DP-7 | PM coverage exception added | Leased; the vendor services it |

   Open each. The rail repeats the change, the machine, who, when, and `Was` / `Now`. The web leaves a single value's label out; `Why no PM covers it` is in `Export CSV`. A withdrawal's value is Hum's usual `Removed`: No, then Yes.
3. Assets › Depanner DP-7 › Open asset › **Activity · 3**: reason changed, added, and the import that brought it in. Repeat as Sam or Dana.
4. Check long words at a narrow width: `PM coverage exception reason changed` is the longest title.

## iPhone and Android

Sign in as Ada. Launch as [ios.md](https://github.com/akinduroifedayo/hum/blob/main/.agents/skills/verify-hum/references/ios.md), [android.md](https://github.com/akinduroifedayo/hum/blob/main/.agents/skills/verify-hum/references/android.md) or cloud.md says.

1. Site sheet › Manage › Audit trail: the same four rows as on the web, with the same words.
2. Open one. The full-screen `Entry` shows the title, the machine, who, when, then the value under its label: `Why no PM covers it` for added and reason changed, `Removed` for withdrawn.
3. Assets › Depanner DP-7 › Activity · 3: the same entries without the machine's name. Open one: the same `Entry` screen. Repeat as Dana.
4. Repeat 1 to 3 at the largest text size.

## The undo comes back

```sh
node /tmp/coverage-fixture.mjs off
```

```
Sam withdraws the exception on Depanner DP-7 -> 200
Undo of the import: ready []
```

Reopen the web's Undo dialog: it now asks `Undo Import 1?`. The Audit trail has one more `PM coverage exception withdrawn`, on Depanner DP-7. Choose `Keep it`.

## What was run

The start, both fixture steps, and web steps 1 to 3 with the reopened dialog were run by the author at `58fd5b8f398dae156842114d9bfd8b2906aae132` in a cloud container, from a clean clone. The phone words come from the phone code and the audit answer it draws. **No phone was launched**, and narrow width and large text were not checked. Those are the reviewers'.
