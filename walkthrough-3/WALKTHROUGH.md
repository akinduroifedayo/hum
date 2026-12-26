# Webhooks: a walkthrough for the independent visual review

This prepares the review that `.agents/skills/verify-hum/references/visual-review.md` asks for. It gives no verdict.

| | |
| --- | --- |
| Head | `73580f4edc8a1a8bd8ec41e16a0608e39f8e4775` on `claude/1490-1499-webhook-integration` |
| Base | `dbe3572966ca63fe3748c7dc9a1ca8b7d19bccda` on `main` |
| Data | Hum's own invented fixture (Northfield Foods, Dallas Plant 02) and `example.test` addresses. Nothing leaves the machine |

**The task.** An Admin of a site can add a webhook, prove that it works, see what it missed while it was off, and send that by hand. When an answer gets lost, they know whether to try again.

**Design references.** `DESIGN.md` at the head: *Webhooks (#1459)* 6023 to 6117, *Delivery log (Notifications rule 11)*, with its narrow layout at 6009, *Errors*, *A save that can't be pressed* and *Dialogs* 886 to 890, *Error* state 3254. There is no Paper board for this section: it says so itself (6027). The shipped screens that use the same parts are `Settings › Mail service`, `Delivery log` and `Agents and integrations`.

## Platforms

| Platform | Affected | Why |
| --- | --- | --- |
| Web | Yes | A new settings page, side sheet and log, one new line in the settings menu, and one new kind of row in the inbox |
| iOS and Android | Yes, one inbox row | When Hum switches a webhook off it files a notice for every Admin of that site, and the phone's Inbox reads the same feed. The `inbox` journey checks that the notice is in the feed a phone client gets. The row says who, what and when, and a tap opens nothing, because phones have no webhooks page. No other phone screen changed |

`walkthrough.mjs` drives the web only. A narrow browser says nothing about a phone, so the phone row needs its own look on each system:

1. Run the `inbox` journey below and leave Hum running.
2. Sign in on the phone as `ada.admin@example.test` and open `Inbox`.
3. Expected: `Paint line board`, `Webhook switched off after 3 days of failed deliveries` and `Hum · <time>` with the alert icon, above a person's comment, a program's comment with its `Integration` badge, and a program's mention. A tap on the webhook row opens nothing.

## Run it

It needs Node 22.18 or newer, `ffmpeg`, `openssl`, Google Chrome, a `playwright-core` folder (1.48 or newer; run here with 1.63.0), and what `verify-hum` needs to start Hum. Nothing is installed except the checkout's own packages, by `verify-hum`.

There are three files. `start-hum.mjs` starts a throwaway Hum with the repo's own launcher. `loopback.mjs` is loaded into that server only: it answers DNS for `*.example.test` and dials the receiver on `127.0.0.1`. Hum's own address rules and certificate checks run unchanged, and the certificate is made for each run and trusted by that server alone. `walkthrough.mjs` seeds, receives, drives, checks and records.

Use a new checkout and new folders each time.

```sh
RUN="$(mktemp -d)"; KIT=<the folder with these files>
git clone --no-hardlinks <your checkout> "$RUN/checkout"
git -C "$RUN/checkout" checkout --detach 73580f4edc8a1a8bd8ec41e16a0608e39f8e4775

# Terminal 1. Wait for WALKTHROUGH_READY. Ctrl+C stops it.
node "$KIT/start-hum.mjs" --checkout "$RUN/checkout" --run "$RUN/run"

# Terminal 2
node "$KIT/walkthrough.mjs" --url http://127.0.0.1:5867 --run "$RUN/run" \
  --out "$RUN/after" --playwright <folder of playwright-core>
```

For the inbox's Before, do the same from a second checkout at the base commit, with other ports, and add `--inbox before`, which runs that one journey:

```sh
node "$KIT/start-hum.mjs" --checkout "$RUN/before-checkout" --run "$RUN/before-run" \
  --web-port 5877 --server-port 4877 --pg-port 54877 --receiver-port 5453
node "$KIT/walkthrough.mjs" --url http://127.0.0.1:5877 --run "$RUN/before-run" \
  --out "$RUN/before" --playwright <folder of playwright-core> --inbox before
```

- `--chrome <path>` names another Chrome. Without it, the installed Google Chrome is used.
- `--only skipped,off` runs some journeys. `inbox` is best run on a fresh Hum, because each run adds its notices again.
- In a Linux container running as root, start `start-hum.mjs` as another user, as `references/cloud.md` shows, with `HUM_PG_BIN` set.
- The script refuses a Hum that isn't on this machine. It blocks every other request from the page, and one attempt fails the run. It exits 1 when any check fails, and writes `checks.txt`. A journey that stops leaves `failed-<journey>` as a picture.
- The page only ever receives `whsec_EXAMPLE_NOT_A_SECRET` in place of a secret, so no picture or recording can hold one.
- A full run took about four minutes here: 134 checks, 85 pictures and 19 recordings. `--inbox before` has 14 checks, 3 pictures and 3 recordings.
- Recordings come from Chrome's own screencast frames, joined by `ffmpeg`. The frames stay in the system's temporary folder.
- **The repo is public. Keep the pictures and recordings out of it.**

## What to look at

Files are named `<step>-<width>-<theme>.png`. Each journey has one recording, `<journey>-<width>-<theme>.mp4`, from opening Hum's page to the last step. Unless the table says otherwise they are 1440 by 900 and light, which ends in `-1440-light`.

Only the inbox has a Before. Everything else is **Preview**: `main` has no such screen.

### `add`: the first webhook, by keyboard alone

| Step | State | Expected |
| --- | --- | --- |
| `add-01-loading` | Loading | Still skeleton rows under the title |
| `add-02-empty` | Empty | `No webhooks yet`. `Add webhook` is the only filled button, beside the outlined `Webhook delivery log` |
| `add-03-missing` | Save with nothing typed | `Give the webhook a name.`, `Add an address.`, `Choose what it runs as.`, each under its field. Focus is on `Name` |
| `add-04-filled` | Filled | `A new one for this webhook`, `Planner`, and `Locations` ticked with Space, `2 chosen` |
| `add-05-secret` | The secret, once | `Copy Line board's signing secret now. You won't see it again.` Escape has not closed it |
| `add-06-on` | On | Focus is on the new row |
| `add-07-tested` | Tested | `Accepted. Line board answered 200 at …` in the row |

### `inbox`: matched Before and After

Same people, records, order, size and theme. Files: `inbox-before-…` and `inbox-after-…` at `1440-light`, `1440-dark` and `390-light`.

| Expected | |
| --- | --- |
| Before | A program's mention and comment with the `Integration` badge, and Dana Reyes's comment |
| After | The same three, unchanged, and above them `Paint line board`, `Webhook switched off after 3 days of failed deliveries`, `Hum · <time>` |

### `skipped`: a paused webhook with an earlier pause and queued tries

Before it starts, `Kiln board` has 3 events from an earlier pause and 2 deliveries still being tried.

| Step | Expected |
| --- | --- |
| `skipped-01-trouble` | `2 deliveries are being tried again. Last answer: 503 at …`, amber and underlined |
| `skipped-02-trying` | Those 2, `Result: Trying again` |
| `skipped-03-row` | `Paused by Ada Admin, <day>` and `2 events skipped` |
| `skipped-04-those-two` | Exactly 2 rows, `Result: 2 events skipped`, `2 matches` |
| `skipped-05-menu` | The chip's menu, with nothing ticked |
| `skipped-06-sheet` | `Not tried yet.` `Send again` waits: `Kiln board is paused. Resume it first.` |
| `skipped-07-all` | After picking `Skipped`: 7 rows, `Result: Skipped` |
| `skipped-08-resumed` | `Kiln board is on.` and `7 events can still be sent by hand` |
| `skipped-09-chosen` | Exactly 7 rows, `Result: Failed, Skipped`, two ticked, `Send 2 again` |
| `skipped-10-confirm` | `Send 2 deliveries again?`, `They may arrive in any order.` |
| `skipped-11-sent` | `2 deliveries were sent again. 2 were accepted.` |

### `changed`: another Admin changes the webhook while the list is open

| Step | Expected |
| --- | --- |
| `changed-01-next-pause` | On and paused again, then `Refresh`: 1 row, `Result: 1 event skipped`. Never the two pauses together |
| `changed-02-on` | On, then `Refresh`: plain `Result: Skipped`, 3 rows |

### `recovery`: an answer that never arrives

| Step | Expected |
| --- | --- |
| `recovery-01-lost` | The delivery went once, but the page didn't hear. It says so, and offers `Try again` |
| `recovery-02-waits` | Another send waits: `Hum hasn't settled the last send yet. Finish that one first.` |
| `recovery-03-settled` | `1 delivery had already been sent again. Hum didn't send it twice.` The receiver got one |
| `recovery-04-unfinished` | Hum is still sending: `Check again` and `I've looked at the tries` |
| `recovery-05-test-lost` | The same for a test event, in its row |
| `recovery-06-new-secret` | `Issue a new signing secret for Press board?` |
| `recovery-07-secret-lost` | `Hum didn't answer. Try again. Nothing is done twice.` |
| `recovery-08-secret-gone` | `Press board was saved, but its secret didn't reach this page.` Another waits until the old one stops, as DESIGN.md 6117 asks |

### `off`: from the inbox to On

| Step | Expected |
| --- | --- |
| `off-01-inbox` | The notice |
| `off-02-row` | It opens its row: `Switched off`, `Tried about 10 times over 3 days. Last answer: 503 at …`, `2 events skipped` |
| `off-03-skipped` | Exactly those 2 |
| `off-04-on` | A test passed while it was off. Then `Night shift board is on.` and `3 events can still be sent by hand` |

### `restored`: after a restore

| Step | Expected |
| --- | --- |
| `restored-01-row` | `Oven board`: `Off since the restore on <day>`, `Its old signing secret no longer works.`, `2 events skipped`. `Cold store board`, whose address couldn't be read, also says `Add an address.` and has `Edit` instead |
| `restored-02-log` | Those 2, not the one from before. Sending waits: `Switch Oven board on with its new signing secret first.` |
| `restored-03-secret` | `Switch on and issue new secret` leads to the secret |
| `restored-04-on` | `Oven board is on.` and `3 events can still be sent by hand` |

### `conflict`: someone else changes it first

| Step | Expected |
| --- | --- |
| `conflict-01-refused` | `Ada Admin changed this webhook at …` above the buttons, with `Show their version`. What was typed stays |
| `conflict-02-theirs` | Their name is in the form |

### `private`: an address inside the plant

| Step | Expected |
| --- | --- |
| `private-01-refused` | `This address is inside your own network. You can allow that under Private addresses.`, under the field, as a link |
| `private-02-kept` | The link leads to the switch. `What you typed for the webhook is kept.`, with `Go back to it` |
| `private-03-allowed` | On, with `Also allow plain http` under it |
| `private-04-switch-off` | Saved, then switched off: the dialog names `Boiler board` |

### `waiting`: before the first answer

| Step | Expected |
| --- | --- |
| `waiting-01` | The newest row says `Waiting to be sent` |
| `waiting-02-no-answer` | Then `Trying again`, `No answer.` and the next time |

### `states`: what fails, what waits, and a role taken away

Signed in as Sol Park, an Admin at this site only.

| Step | State | Expected |
| --- | --- | --- |
| `states-01-list-failed` | Failed | `Couldn't load the webhooks` with `Try again` |
| `states-02-list-offline` | Offline | The rows stay, with `No connection. Changing webhooks needs a connection; the web keeps nothing on this computer.` `Add webhook` waits and stays readable |
| `states-03-sheet-offline` | Offline | What was typed stays. `Save webhook` waits, with the reason above it |
| `states-04-log-failed` | Failed | `Couldn't load the webhook delivery log` with `Try again` |
| `states-05-log-loading` | Loading | Skeleton rows; `Refresh` waits |
| `states-06-log-offline` | Offline | The rows stay, with the time they were loaded. `Send 1 again` waits: `Sending again needs a connection.` |
| `states-07-role-gone` | Permission taken away | Nothing of the webhooks is left, and Hum says who can read them |

### `narrow` and `zoom`: one column, long names

`narrow` is 390 by 844, light and dark. `zoom` is a 1440 by 900 window at 200%, so its files end in `-1440-at-200-light`.

| Step | Expected |
| --- | --- |
| `…-01-list` | The name wraps, the address is cut in its middle, and the buttons are under the words |
| `…-02-both-filters` | Both filters set: both chips, no `More filters` |
| `…-03-one-filter` | One set: its chip and `More filters (1)` |
| `…-04-no-filter` | None set: `More filters (2)` alone |
| `…-05-more-filters` | Opened: both chips and `Fewer filters` |
| `…-06-delivery` | The delivery's sheet fills the screen |
| `…-07-edit` | The form fills the screen with its foot in view |

### `middle`: 820 wide

| Step | Expected |
| --- | --- |
| `middle-01-list-820-light` | The page alone, with the button that opens the settings menu |
| `middle-02-log-820-light` | The table, with both filters. **Look at the long name:** it wraps to about ten lines in its narrow column. DESIGN.md says a name wraps in the list (6105), and that names in the inherited log are cut with `…` (6008). I left it as it is |
| `middle-03-edit-820-light` | The sheet keeps its `440px` |

### `dark` and `motion`

| Step | Expected |
| --- | --- |
| `dark-01-list-1440-dark` | The list |
| `dark-02-sheet-1440-dark` | The sheet. `Send test event`, further down, waits with `Resume it first, then test.` |
| `dark-03-log-1440-dark` | The log, with `Send 1 again` waiting |
| `dark-04-log-offline-1440-dark` | Offline: `Refresh` and `Send 1 again` wait and stay readable |
| `dark-05-list-offline-1440-dark` | Back while offline: `Couldn't load the webhooks`, `Connect to Hum to load the webhooks.` |
| `motion-01-sheet`, `motion-02-remove` | With reduced motion, the menu, the sheet and the dialog open and close without moving |

In every picture the script also checks each standard button that waits: its fill, outline and words are the ones DESIGN.md 888 names, with nothing faded.

## How some states are made

- **Three days of failures** are eleven real tries, brought forward by setting the next try to now in the throwaway database. Their times are then spread over three days, which is what the row counts.
- **A restore** is the webhook's stored state after one, written to the throwaway database. No package is restored.
- **Offline, failed and lost answers** are made in the browser. A lost answer reaches Hum and is done there. Only the reply is dropped.

## Left out, and why

| State | Why |
| --- | --- |
| The phone row on iOS and Android | The script drives a browser. Steps above |
| Workspace read-only | No install can be made read-only yet. The words are in tests |
| Hum Cloud's page, with no `Private addresses` | It needs a second Hum started as a cloud install |
| The other refused addresses and the certificate sentences | The same place and look as `private-01-refused`, with other words. The words are in tests |
| An account that lost its role, and a send that is cut off part way | Only a few words differ from `restored-01-row` and `recovery-04-unfinished`. Pictures from an earlier commit are in `screenshots-2/` |
| 200% text without zoom | Browser zoom was asked for, and text-only zoom isn't a Chrome setting |
| A screen reader | Names, roles and focus are checked. No screen reader was run |
