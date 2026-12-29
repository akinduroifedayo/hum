---
name: verify-hum
description: "Launch, doctor, drive and tear down a real Hum (CMMS) instance to prove behavior the way a user does: the web app in a browser, the phone app on an iPhone 17 Simulator or a Pixel 7 Emulator, with screenshots, installed-JS receipts and read-only server and audit readbacks. Use when verifying a Hum PR or ticket, reproducing a bug, or when asked to show a Hum journey working end to end."
---

# Verify Hum

Hum is a pnpm monorepo: a Hono + PostgreSQL server, a React (Vite) web app and an Expo phone app. One verification run owns one scratch checkout, its own `.hum/` database, three ports you choose, and an evidence directory outside the checkout. The helper `scripts/hum-verify.mjs` (Node 22.18+, no extra dependencies) wraps the repo's own `pnpm dev` and `pnpm dev:fixture`; it adds the preflight, readiness check, receipt and teardown, nothing else.

Paths below are relative to this skill's folder unless they start with `<checkout>`.

```mermaid
flowchart TD
    A["0. Scratch checkout<br/>clone, detach at the revision"] --> B["1. Launch<br/>hum-verify.mjs start"]
    B -->|"HUM_VERIFY_READY &lt;evidence&gt;/run.json"| C["2. Doctor<br/>read-only, exit 0"]
    B -->|"preflight or readiness fails"| F["Read logs/, fix, start again at 0<br/>with a new evidence directory"]
    C -->|"exit 1"| R["Resolve the reported issue"]
    R --> C
    C --> D{"3. Drive one surface at a time"}
    D --> W["Web<br/>browser"]
    D --> I["iPhone 17 Simulator<br/>references/ios.md"]
    D --> P["Pixel 7 Emulator<br/>references/android.md"]
    W & I & P --> E["4. Evidence<br/>screenshots, server and audit readbacks"]
    E --> G["5. Cleanup<br/>SIGINT the launcher, stop owned devices, check ports"]
    G --> H["run.json state: stopped or failed<br/>cleanup.txt kept"]
```

For any new or materially changed interface or interaction, read [visual review](references/visual-review.md) before setup. Capture the baseline before changing the state.

## 0. Scratch checkout

Never verify in someone's working tree or a previous run's checkout. Set `HUM_VERIFY_PARENT` to an existing scratch parent on a disk with room. Run these commands from the source Hum checkout. Set `HUM_VERIFY_REVISION` if you need a revision other than its current HEAD. Keep the host's pnpm store and caches where they already live.

```sh
REPO="$(git rev-parse --show-toplevel)"
REVISION="${HUM_VERIFY_REVISION:-$(git rev-parse HEAD)}"
ROOT="$(mktemp -d "${HUM_VERIFY_PARENT:?Set HUM_VERIFY_PARENT to a scratch parent on a disk with room}/hum-verify.XXXXXX")"
git clone --no-hardlinks "$REPO" "$ROOT/checkout"
git -C "$ROOT/checkout" checkout --detach "$REVISION"
cd "$ROOT/checkout"
```

Prerequisites: Node 22.18+, pnpm matching `packageManager` in `package.json`, PostgreSQL `initdb`/`pg_ctl` (found like `scripts/postgres.mjs` does, or `HUM_PG_BIN`), `git`, `ps` and `lsof`. Phone runs add the tooling in [references/ios.md](references/ios.md) or [references/android.md](references/android.md). Don't install unrelated packages or sign in to anything to get there; report what is missing. Phone steps run only when the brief asks for them ([Verdict](#verdict)). In a cloud container, follow [references/cloud.md](references/cloud.md) for this setup and the launch: it covers web, the server API and the Android app.

## 1. Launch

On Ife's Mac, every bot shares the machine ([machine load limits](</Users/ifedayoakinduro/OpenBot/Shared/Agent Operations/MACHINE-LOAD.md>)). The launcher runs an install and a dev server, so run it as medium work: put `SLOT_WHAT="verify-hum <PR> launch" /Users/ifedayoakinduro/OpenBot/Shared/tools/slot run medium --` in front of the `node` command below. Headless captures are medium too. Every iPhone or Pixel session is heavy work that also holds the device slot (below).

Pick three ports nobody else uses and an evidence directory that doesn't exist yet, outside the checkout:

```sh
node .agents/skills/verify-hum/scripts/hum-verify.mjs start \
  --evidence "$ROOT/evidence" --web-port 5867 --server-port 4867 --pg-port 54867
```

Keep the launcher in its terminal or as a live job in your agent harness. Wait for ready with a blocking command in your own turn, never a background notice that needs a later turn to wake you. Start driving within 5 minutes of ready; if you can't, stop the session (Ctrl+C or the stop file) and report the reason. Preflight requires a fresh `<checkout>/.hum` path, a new evidence directory outside the checkout, free ports and the required tools. The launcher runs `pnpm install --frozen-lockfile` and the `pnpm dev` entry point, `node scripts/dev.mjs`, on the chosen ports. The repo starts Postgres in `<checkout>/.hum`, runs migrations as the database's owner (`hum_owner`) and starts the API as `hum_app` alongside Vite and the process that restores an export. Once the launcher verifies the listeners belong to this run and `/api/setup` says `new`, it runs `pnpm dev:fixture` against this run. Install has a 10-minute limit and seeding has a 2-minute limit.

**Ready** is the line `HUM_VERIFY_READY <evidence>/run.json`, printed only after: API `/health` and the web proxy `/api/health` say `ok` with the database `reachable`, web `/` answers 200, `/api/setup` is `ready`, and a read-only query finds the fixture (Northfield Foods, site Dallas Plant 02 `D02`, Packaging Hall › Line 3 and Dock 1, four assets, five `@example.test` logins, eight work sub-types). A fresh install takes a few minutes; anything else is a failure with the reason in `logs/`.

The fixture people are Ada Admin (company Admin, `ada.admin@example.test`), Priya Nair (Planner), Sam Kim (Supervisor), Dana Reyes (Technician), Luis Ortega (Storekeeper), all `firstname.lastname@example.test`. Their shared synthetic password is the `const password` line in `<checkout>/scripts/dev-fixture.mjs`; read it from there when typing it. It is never written to the receipt or logs.

## 2. Doctor

Run before driving and whenever anything looks off:

```sh
node .agents/skills/verify-hum/scripts/hum-verify.mjs doctor --evidence "$ROOT/evidence"
#   add --ios or --android to also check that platform's tooling
```

Doctor reads the receipt, Git and process state, then checks the same readiness criteria with loopback HTTP GETs and a PostgreSQL transaction that rolls back. It writes no receipt or log. It first requires a `ready` receipt from this checkout, the same HEAD and tracked diff, the original launcher and its live dev child, and listeners belonging to that child or `<checkout>/.hum/pgdata`. It checks Node, pnpm and PostgreSQL tooling, then confirms source and ownership again before reporting ready. If it exits 1, resolve the reported issue before driving. A proof covers the recorded revision and tracked diff. Use a clean checkout to claim the exact PR head, and review untracked files separately.

## 3. Drive

One surface at a time, and one phone at a time. Act through what a person sees: accessible names, roles and visible text from the app's copy files, never coordinates or internal setters. Mapped journeys, their routes and end states live in [./features/README.md](./features/README.md); a proof is incomplete if it drives one convenient entry point when the map lists others.

**Web.** Use the host's browser tool. If a check needs native browser controls, use an approved desktop browser with this run's local fixture. For a 200% zoom check, set page zoom to 200% in the browser's own controls. Open the receipt's `endpoints.web`. Enter the fixture credentials in **Email** and **Password**, then select **Sign in**. Use the accessibility snapshot to find controls when one is available.

**Phones.** For [visual review](references/visual-review.md), check every affected native platform, including both iOS and Android for shared phone UI. In T3, use the device tools. For engineering verification, run the phone steps only when the brief asks for them: a milestone's work check, or a PR whose change shows only on the phone. Otherwise verify on web and the server API. [references/ios.md](references/ios.md) (iPhone 17 Simulator through `simctl` and an AX command-line driver) and [references/android.md](references/android.md) (Pixel 7 Emulator through `adb` and `uiautomator`). Both run headless, in device sets and SDK homes the run owns, against this run's server.

Phones are shared across every task on Ife's Mac, and each phone session is heavy work. Run the whole session (create, boot, drive and clean up one phone) as one script inside one heavy slot:

```sh
SLOT_WHAT="verify-hum <PR> iPhone" /Users/ifedayoakinduro/OpenBot/Shared/tools/slot run heavy --device -- <script>   # or Pixel
```

The slot waits its turn and holds it until the script ends, cleanup included. To drive step by step, the script can boot the device, wait until a stop file appears, then clean up. The iPhone Simulator and the Pixel emulator never run together: `--device` holds the one machine-wide device slot, so a second phone session waits until the first ends.

**Shared example.** Follow [Assets](features/assets.md) for the same seeded asset on web, iPhone and Pixel. Use the record IDs and codes Hum actually returns.

## 4. Evidence

Everything goes under the evidence directory, which cleanup never touches. The receipt's fields are in [references/run-receipt.md](references/run-receipt.md).

```
run.json          the run receipt
logs/             install.log, dev.log, fixture.log (password redacted), optional doctor output saved by the verifier
web/ ios/ android/  NN-step.png screenshots, with the AX tree or snapshot beside each as .txt/.json
server/           read-only API and database readbacks (.json)
cleanup.txt       dev exit and listener status
```

Proof standards:

- Drive the real user path. No test-only endpoints, direct database writes, or internal setters to reach a state.
- Capture the action and the resulting state (before, during where it matters, after), not only the final screen. Optional screen recordings: `xcrun simctl io <udid> recordVideo`, `adb shell screenrecord`.
- Verify side effects with the signed-in `GET` listed in the [feature map](features/README.md) and save the JSON response. For exact audit metadata, the loopback-only recipe below reads one asset's rows from the synthetic fixture database.
- Name `source.revision` and any `source.tracked_diff_sha256` for each proof. Phone proofs also record the installed JavaScript and whether the native shell was Debug or Release. See the platform reference for the installed-JS receipt.
- Never put a password, session cookie or bearer token in evidence.

For the launch example above, set `ASSET_ID` to the UUID returned by the signed-in Assets `GET`. If you chose another PostgreSQL port, substitute the port you chose in the literal loopback URI.

```sh
node .agents/skills/verify-hum/scripts/hum-verify.mjs doctor --evidence "$ROOT/evidence" &&
  mkdir -p "$ROOT/evidence/server" &&
  psql -X -qAt -v ON_ERROR_STOP=1 -v asset_id="${ASSET_ID:?Set ASSET_ID from the Assets GET}" \
    'postgresql://hum@127.0.0.1:54867/hum_dev' > "$ROOT/evidence/server/asset-audit.json" <<'SQL'
BEGIN READ ONLY;
SELECT coalesce(jsonb_agg(to_jsonb(entry) ORDER BY entry.id), '[]'::jsonb)
FROM (
  SELECT id, action, created_by, created_at
  FROM audit_entry
  WHERE table_name = 'asset' AND record_id = :'asset_id'::uuid
) AS entry;
ROLLBACK;
SQL
```

## 5. Cleanup

Press Ctrl+C in the launcher terminal. In an agent harness, deliver SIGINT or SIGTERM to the original live launcher job. The launcher cancels any active install or seed command it spawned, signals its dev child and waits for the repo to stop the API, Vite and PostgreSQL. Read `cleanup.txt` and `run.json` for the result. A failed teardown records remaining resources and any listener checks it could not verify. If the launcher was forcibly terminated, the repo stops the API, Vite and PostgreSQL by itself within about 15 seconds, without a `cleanup.txt`. Check the ports below, and inspect process ownership before stopping anything still there.

Shut down and delete only the device and Metro resources you started, following the platform reference. Keep the evidence directory. Check the three chosen ports and confirm the receipt and cleanup log still exist.

```sh
for port in 5867 4867 54867; do
  lsof -nP -iTCP:"$port" -sTCP:LISTEN
done
test -s "$ROOT/evidence/run.json" && test -s "$ROOT/evidence/cleanup.txt"
```

## Verdict

Post `PASS`, `PASS+NOTES` or `FAIL` on the PR, naming the exact head SHA, the model that ran the verification, and each surface you ran (web, server API, iPhone, Pixel) with its result.

The following opt-in applies only to engineering verification. The separate visual gate requires every affected platform, including iOS and Android for shared phone UI. An ordinary PR is verified on the surface it changes (web or the server API), and a phone step it didn't run is not a finding. When the brief asks for the phone steps (a milestone's work check, or a PR whose change shows only on the phone), run the iPhone Simulator and the Pixel steps on the exact head. One that runs and doesn't pass makes the verdict `FAIL`. One this machine can't run is `not run`: say what is missing and what that leaves unproven, and give the verdict on the surfaces you did run. A missing visual PASS still blocks the merge.

## Helpers

| Command | What it does |
| --- | --- |
| `hum-verify.mjs start --evidence <dir> --web-port N --server-port N --pg-port N` | Launch, seed, print `HUM_VERIFY_READY` and wait in the foreground |
| `hum-verify.mjs doctor --evidence <dir> [--ios] [--android]` | Check source, ownership, health and fixture read-only. Exit 0 or 1 |
| `metro-release-proxy.mjs --listen N --metro N` | Serve release-mode JS to a Debug Android shell. See the Android reference |
