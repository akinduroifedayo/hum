# hum

Hum: an open-source CMMS (maintenance management). Private while in early development.

Right now the repo is a skeleton: a server, a web page and a phone app that only report whether the server and database are reachable. The product spec is in `specs/hum-v1.md`, and the design system is in `DESIGN.md`.

## Prerequisites

- Node.js 22.18 or newer
- pnpm 10 (`corepack enable` picks up the pinned version)
- PostgreSQL 16, from Homebrew (`brew install postgresql@16`) or Docker
- For the phone app on a real phone: the free Expo Go app from the App Store or Google Play (it runs Expo SDK 58). Nothing else to install on the computer.
- Only for a simulator: Xcode for the iOS Simulator, Android Studio for the Android Emulator

## Run Hum locally

```sh
pnpm dev
```

This one command installs dependencies if they are missing, starts PostgreSQL, the server and the web app, and prints the URLs:

- Web: http://127.0.0.1:5173 opens first run on a new database (your organisation, your admin login and the first site), then sign-in. Delete `.hum/` to start again from first run.
- Server health: http://127.0.0.1:4000/health

Ctrl+C stops everything it started, including PostgreSQL.

How it finds a database, in order:

1. `DATABASE_URL`, if it is set and reachable.
2. A cluster under `.hum/pgdata` on port 54329 (override with `HUM_PG_PORT`), created on first run from the local PostgreSQL install. Set `HUM_PG_BIN` if the binaries are somewhere unusual.
3. `docker compose up postgres`, if no local PostgreSQL is installed and Docker is running.

To start everything, check it answers, and stop again: `pnpm dev --check`.

The server runs as a separate login, `hum_app`, that `pnpm dev` creates and grants on each start, because the server refuses to run as a superuser.

To try reading a nameplate photo with no AI provider, start with `HUM_DEV_FAKE_AI=1 pnpm dev`. The server then reads nameplates with an in-process fake (`apps/server/dev/fake-nameplate.ts`), with no key and no network: a photo under 400px wide is out of focus, 400 to 599px has no plate, and a wider one reads a sample motor plate after `HUM_DEV_FAKE_AI_DELAY_MS` (default 1500). The server loads it only when run from source and not with `NODE_ENV=production`; a build never has it.

## Host Hum yourself

Hum uses two PostgreSQL logins. The owner creates and migrates the tables. The app login is what the server runs as: it is not a superuser and owns nothing, so it cannot switch off the triggers that write the audit trail.

As a superuser, once (in `psql`; pick your own passwords):

```sql
CREATE ROLE hum_owner LOGIN PASSWORD 'owner-password';
CREATE ROLE hum_app LOGIN PASSWORD 'app-password';
CREATE DATABASE hum OWNER hum_owner;
\c hum
GRANT USAGE ON SCHEMA public TO hum_app;
ALTER DEFAULT PRIVILEGES FOR ROLE hum_owner IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE ON TABLES TO hum_app;
ALTER DEFAULT PRIVILEGES FOR ROLE hum_owner IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO hum_app;
```

The last two lines give the app login the tables and sequences each migration creates, so later migrations need nothing more.

Migrate as the owner, then build and start the server as the app login:

```sh
DATABASE_URL=postgres://hum_owner:owner-password@db-host/hum pnpm db:migrate
pnpm build
DATABASE_URL=postgres://hum_app:app-password@db-host/hum HOST=0.0.0.0 PORT=4000 pnpm --filter @hum/server start
```

The server checks its login before it starts. If the login is a superuser, owns the schema, a table or a function, can create roles, or may set `session_replication_role`, it prints what to change and exits.

Anyone who scans a QR label can send a request. Hum allows at most 30 of them an hour from one network address at a site, and reads that address from the connection. When Hum runs behind exactly one reverse proxy that appends the client's address to `X-Forwarded-For`, set `HUM_TRUSTED_PROXY=1` so Hum reads the last address the proxy added. Leave it unset otherwise: anyone can write that header.

To push notifications to phones, set `HUM_PUSH_RELAY_URL` to the Hum push relay and `HUM_PUSH_RELAY_KEY` to this install's relay key. Without both, Hum sends no pushes and the inbox works as before. The relay sees only a phone's push token and a random wake ID: the phone fetches the words from this server. A company Admin can switch to sealed text, which travels encrypted to a key only that phone holds, or turn push off, with `PUT /api/push/mode` (there is no screen for it yet).

### Restart Hum when it exits

Hum exits on purpose when it can't reach its database at start, because it can't confirm its login is safe. It prints one line saying why: the database at host:port didn't answer, refused the password or the login, has no database by that name, or is still starting up. The line never shows the password or the full `DATABASE_URL`. Run Hum under a host that restarts it after a pause, so it comes up once the database does.

With systemd, after the build above, keep `DATABASE_URL` in a file only root can read (`/etc/hum/hum.env`, mode `600`) and add `/etc/systemd/system/hum.service` (fix the paths and user for your machine; `command -v pnpm` gives the pnpm path):

```ini
[Unit]
Description=Hum server
After=network-online.target postgresql.service
Wants=network-online.target

[Service]
User=hum
WorkingDirectory=/opt/hum
EnvironmentFile=/etc/hum/hum.env
Environment=HOST=0.0.0.0 PORT=4000
ExecStart=/usr/local/bin/pnpm --filter @hum/server start
Restart=on-failure
RestartSec=5s
# systemd 254 and later: wait longer after each failed start, up to a minute.
RestartSteps=5
RestartMaxDelaySec=60s

[Install]
WantedBy=multi-user.target
```

Then `sudo systemctl daemon-reload && sudo systemctl enable --now hum`, and `journalctl -u hum` shows why it stopped. Older systemd ignores the two `Restart...` back-off lines with a warning and keeps a steady 5 seconds.

With Docker, give the Hum container `restart: unless-stopped` in Compose (or `docker run --restart unless-stopped`). Docker doubles its wait after each failed start. In Compose, also start Hum once the database's healthcheck passes (the `postgres` service needs one, like the one in `docker-compose.yml`):

```yaml
services:
  hum:
    restart: unless-stopped
    depends_on:
      postgres:
        condition: service_healthy
```

### Connect AI (optional)

AI is off by default on self-host and on by default on Hum Cloud. Every feature works by hand. To offer AI, list the destinations sites may use in a JSON file and start the server with `HUM_AI_CONFIG=/etc/hum/ai.json`. A site Admin picks one in Settings › AI settings.

```json
{
  "install": "self_host",
  "providers": [
    { "id": "sample-ai", "label": "Sample AI", "base_url": "https://api.provider.example/v1",
      "check_path": "/models", "request_path": "/hum", "no_training": true }
  ],
  "agents": [],
  "local_servers": [
    { "id": "plant-model", "label": "Plant model server", "base_url": "http://10.0.0.20:8080",
      "check_path": "/health", "request_path": "/hum", "no_training": true }
  ]
}
```

- List only destinations that never use customer data for training, and mark each `"no_training": true`. Hum refuses to start on a profile without it, on a remote address that isn't https, or on an unknown key.
- On Hum Cloud, set `"install": "cloud"`. Add a `managed` profile and set `HUM_AI_MANAGED_KEY` when Hum has a managed provider. The cloud default shows unavailable and sends no feature data until then.
- `local_servers` are for self-host only. Point them to a loopback or private network address. Use HTTPS for a model server on your local network when it supports TLS.
- Set `HUM_AI_SECRET_KEY` to 32 random bytes in base64 (`openssl rand -base64 32`). Hum encrypts each site's key or token with it. Keep it with `DATABASE_URL`; losing it means each site enters its key again.
- `check_path` gets a GET with no body when an Admin opens AI settings or saves a provider. Hum sends the credential as `Authorization: Bearer` when configured. Answer 2xx when the connection works. Hum never follows a redirect.
- Each feature POSTs `{ "feature": "...", "data": { ... } }` to `request_path`, with only the fields Settings › AI lists for that feature.
- **Nameplate reading** (`"feature": "nameplate_reading"`) sends `data.photo`, a base64 JPEG of about 1 MB at most, and `data.asset_types`, one JSON text per live asset type: `{ "id", "name", "fields": [{ "id", "label", "kind", "unit"?, "options"? }] }`, where `kind` is `text`, `number`, `date`, `choice` or `boolean`, `unit` is a Number field's unit and `options` a Choice field's offered labels. Answer 2xx with one of:
  - `{ "outcome": "unreadable", "reason": "out_of_focus" | "glare" | "no_plate" | "cut_off" }`
  - `{ "outcome": "read", "asset_type_id"?: "<id>", "fields": [{ "key", "value", "box" }], "not_read": [{ "key", "reason", "box"? }], "also_on_plate": ["<text>"] }`. A `key` is `make`, `model`, `serial_number` or `field:<field id>` of the proposed type, each at most once across `fields` and `not_read`. `value` is the plate text (a Choice field's option label; `yes` or `no`; a date as `YYYY-MM-DD`). `box` is `{ "x", "y", "w", "h" }`, each a fraction of the photo from 0 to 1. A `not_read` reason is `glare`, `out_of_focus`, `cut_off`, `worn` or `covered`.

  Hum refuses any other shape, an unknown key or a non-2xx status. It suggests a value only when it fits its field. Text without a matching field or valid value moves to `also_on_plate`. Hum never stores the photo or the unconfirmed reading. Setting `HUM_AI_SECRET_KEY` also lets Hum validate a draft after a server restart. Without it, reopen the photo and read it again after a restart.
- **Structured close-out** (`"feature": "structured_close_out"`) is sent once a work order's recording is verified, and again when a technician taps Try again. It sends `data.recording`, the base64 audio (AAC in MP4) of up to 10 MB; `data.photos`, a list with the newest close-out photo (base64 JPEG, about 1 MB at most) when there is one; `data.work_type`; `data.asset`, the asset's name and type, or its location; `data.pick_lists`, JSON text `{ "problem": [{ "key", "name" }], "cause": [...], "remedy": [...] }` of the site's live entries for that work type; `data.language`, the site's language (`en`, `es`, `fr`, `de`, `pt`, `it`, `nl` or `pl`); and `data.typed`, JSON text of the close-out fields already typed, which Hum keeps whatever the answer; and `data.comments`, the current work order and carried request comments as one JSON text per source, `{ "id", "author", "made_at", "body" }`. Use their IDs as source references. Answer 2xx with exactly `{ "transcript", "spoken_language", "problem", "cause", "remedy", "parts_used", "follow_up" }`:
  - `transcript` is the note in the language spoken (1 to 20,000 characters) and `spoken_language` its BCP 47 tag, such as `es` or `pt-BR`.
  - `problem`, `cause` and `remedy` are each `null`, `{ "key" }` naming a live entry from `pick_lists`, or `{ "key": "other", "text" }` with up to 200 characters, in the site's language.
  - `parts_used` is `null` (not said), `[]` (no parts used) or `[{ "name", "quantity" }]`, a quantity above 0 with at most three decimals.
  - `follow_up` is `null` or `{ "title" }` (up to 200 characters), raised as a Corrective work order if the technician keeps it.

  Never draft time worked: it comes from people's timers. Hum refuses any other shape, an unknown key, an entry not on the list or a non-2xx status, and the technician types the fields instead. Hum keeps the draft and its transcript on the work order, written as Hum, until someone confirms or dismisses it.

## Run the phone app

### On your own phone, with Expo Go

The free Expo Go app runs the app on an iPhone or an Android phone, with no paid account, no store listing and no Xcode or Android Studio.

1. Install Expo Go from the App Store (iPhone) or Google Play (Android).
2. Put the phone on the same Wi-Fi as the computer.
3. Start the server so the phone can reach it. It listens on 127.0.0.1 by default, so open it to the network:

   ```sh
   HOST=0.0.0.0 pnpm dev
   ```

   The phone sends its session token over plain HTTP here, so do this only on a network you trust.

4. In another terminal, start the phone app with your computer's LAN address. On a Mac this finds it from the interface that carries the default route, whatever that interface is called:

   ```sh
   EXPO_PUBLIC_API_URL="http://$(ipconfig getifaddr "$(route -n get default | awk '/interface:/{print $2}')"):4000" pnpm dev:mobile
   ```

   Elsewhere, put the address in by hand: `EXPO_PUBLIC_API_URL=http://192.168.1.20:4000 pnpm dev:mobile`.

   It may warn that the iOS Simulator or Android tools are missing. A real phone doesn't need them.

   If another program holds port 8081, Expo offers 8082 instead, and the QR code follows it. You can also pick the port yourself by adding `--port 8082` to the command.

5. Scan the QR code it prints. On an iPhone use the Camera app. On Android use the scanner in Expo Go.

The site & account sheet's `Development` group shows whether the phone reaches the server and whether its local store opened.

Expo Go from the stores runs only the newest Expo SDK, and Hum is on SDK 58. When Expo Go moves to a newer SDK, the app stops opening in it until the repo moves too. Make that one deliberate SDK upgrade of every Expo dependency together, from `apps/mobile`:

```sh
pnpm exec expo install expo@^<new SDK>.0.0 --fix
pnpm exec expo install --fix
pnpm dlx expo-doctor@latest
```

Then fix what breaks, and update the SDK number here and in `AGENTS.md`.

### In a simulator

With `pnpm dev` running in another terminal:

```sh
pnpm dev:mobile          # Expo dev server; press i or a to open a simulator
pnpm dev:mobile:ios      # opens the iOS Simulator
pnpm dev:mobile:android  # opens the Android Emulator
```

In a simulator the app calls `http://127.0.0.1:4000` on iOS and `http://10.0.2.2:4000` on Android, so no extra setup is needed.

## Checks

```sh
pnpm lint         # Biome lint and format check
pnpm format       # apply Biome fixes
pnpm typecheck    # tsc across apps/server, apps/web, apps/mobile
pnpm build        # server to apps/server/dist, web to apps/web/dist
pnpm test         # app tests, then the four proofs under proofs/
```

CI runs the same commands on every pull request.
