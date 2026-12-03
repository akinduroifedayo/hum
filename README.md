# hum

Hum: an open-source CMMS (maintenance management). Private while in early development.

Right now the repo is a skeleton: a server, a web page and a phone app that only report whether the server and database are reachable. The product spec is in `specs/hum-v1.md`, and the design system is in `DESIGN.md`.

## Prerequisites

- Node.js 22.18 or newer
- pnpm 10 (`corepack enable` picks up the pinned version)
- PostgreSQL 16, from Homebrew (`brew install postgresql@16`) or Docker
- For the phone app: Xcode for the iOS Simulator, Android Studio for the Android Emulator

## Run Hum locally

```sh
pnpm dev
```

This one command installs dependencies if they are missing, starts PostgreSQL, the server and the web app, and prints the URLs:

- Web: http://127.0.0.1:5173 shows whether the server and database are reachable
- Server health: http://127.0.0.1:4000/health

Ctrl+C stops everything it started, including PostgreSQL.

How it finds a database, in order:

1. `DATABASE_URL`, if it is set and reachable.
2. A cluster under `.hum/pgdata` on port 54329 (override with `HUM_PG_PORT`), created on first run from the local PostgreSQL install. Set `HUM_PG_BIN` if the binaries are somewhere unusual.
3. `docker compose up postgres`, if no local PostgreSQL is installed and Docker is running.

To start everything, check it answers, and stop again: `pnpm dev --check`.

## Run the phone app

With `pnpm dev` running in another terminal:

```sh
pnpm dev:mobile          # Expo dev server; press i or a to open a simulator
pnpm dev:mobile:ios      # opens the iOS Simulator
pnpm dev:mobile:android  # opens the Android Emulator
```

The app calls `http://127.0.0.1:4000` on iOS and `http://10.0.2.2:4000` on Android. To use a physical phone, set `EXPO_PUBLIC_API_URL` to your computer's LAN address, for example `EXPO_PUBLIC_API_URL=http://192.168.1.20:4000 pnpm dev:mobile`. The server only listens on 127.0.0.1 by default, so start it with `HOST=0.0.0.0 pnpm dev`.

To open it on your own phone, with no paid account and no store listing, use the free Expo Go app. Expo Go must match the app's Expo SDK (53):

- **Android:** install the SDK 53 build from [expo.dev/go](https://expo.dev/go), run `pnpm dev:mobile`, and scan the QR code. The phone and computer must be on the same network.
- **iPhone:** not yet. The App Store only has the newest Expo Go, and an iPhone can't install an older one. This works after the SDK upgrade (#106).

## Checks

```sh
pnpm lint         # Biome lint and format check
pnpm format       # apply Biome fixes
pnpm typecheck    # tsc across apps/server, apps/web, apps/mobile
pnpm build        # server to apps/server/dist, web to apps/web/dist
pnpm test         # app tests, then the four proofs under proofs/
```

CI runs the same commands on every pull request.
