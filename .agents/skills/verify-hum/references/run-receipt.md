# Run receipt (`<evidence>/run.json`)

The foreground launcher writes and updates this receipt. Doctor reads it to confirm the same checkout and live run. The database URL uses the synthetic loopback cluster’s trust login. The fixture password stays in `scripts/dev-fixture.mjs`. Process IDs describe the run for diagnosis.

The launcher moves `state` like this:

```mermaid
stateDiagram-v2
    [*] --> starting: preflight passed, receipt written
    starting --> ready: health, setup and fixture checks pass
    starting --> stopping: error or stop signal
    ready --> stopping: Ctrl+C, SIGTERM, dev exited or error
    stopping --> stopped: teardown confirmed, no error
    stopping --> failed: any error, or teardown not confirmed
    stopped --> [*]
    failed --> [*]
```

| Field | Meaning |
| --- | --- |
| `schema` | `hum-verify-run/1` |
| `state` | `starting`, `ready`, `stopping`, `stopped` (clean teardown) or `failed` (see `error`) |
| `source` | `checkout` (real path), `revision` (`git rev-parse HEAD`), `tracked_changes` and `tracked_diff_sha256` (whether there is a tracked diff from HEAD and its SHA-256 fingerprint) |
| `launcher` | `pid`, `parent`, `command`, `started` (process identity from `ps`), `node`, `pnpm` |
| `dev` | Process identity of the launcher’s `node scripts/dev.mjs` child |
| `endpoints` | `web`, `api` (base URLs on 127.0.0.1), `database` (admin URL of the checkout's cluster), `ports` |
| `owned` | `server_pid`, `web_pid` (the processes listening on the run's ports), `postgres_pid` and `postgres_data` (`<checkout>/.hum/pgdata`) |
| `fixture` | `ready`, `organisation`, `site`, `site_code`, `people` (name, email, roles), `locations` and `assets` (name and server-given code), `password_source`, `checked_at` |
| `evidence` | `dir`, `receipt`, `logs` (install, dev, fixture) |
| `stopped` | `at`, `reason`, `cleanup` (dev exit and listener status), or null |
| `error` | why a run failed, or null |

Proofs cite `source.revision`, the receipt path and the tracked diff fingerprint if `tracked_changes` is true. The fingerprint covers Git’s tracked diff, so account for any untracked inputs before making an exact-source claim. Phone runs add `ios-installed.txt` or `android-installed.txt` beside it (platform references).
