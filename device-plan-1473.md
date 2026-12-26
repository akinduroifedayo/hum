# Device plan for #1473 (not run)

For one person with a real iPhone and a real Android phone. It checks what #1473 changes on phones: comments written by agents and integrations, and the notifications they send. Nothing here was run on a device or a simulator; only the seed script was run, against the new server. The phone's code is covered so far only by its Node tests.

- **New build:** `9b478bc5645fbb586335806350037f001fbca250`, branch `claude/issue-1467-implementation-md8mir`.
- **Older build, for checks 12 and 13:** main `22359053604535e504e3f15d10bcb2d2ab6f5059`, the base of this change.
- **Server:** always the new build. All names below are invented.
- **Time:** about 2 hours with both phones ready. The first native build adds 20 to 40 minutes for each phone. These are estimates, not measured.

## Set up

1. Check out the new build. `pnpm install`, then follow *Run Hum locally* in `README.md`, but start it with `HOST=0.0.0.0 pnpm dev` on a network you trust.
2. In a second terminal, `pnpm dev:fixture`. Its people sign in with the sample password in `scripts/dev-fixture.mjs`.
3. Save `device-seed-1473.mjs` from this folder outside the checkout. From the root of the checkout, run `node <its path>/device-seed-1473.mjs setup`. It prints the work order to use, "Belt speed low on line 3" at D02. If your server isn't on port 4000, put `HUM_URL=http://127.0.0.1:<port>` before each command.
4. Android: `pnpm dev:mobile:android --device`. iPhone: `pnpm dev:mobile:ios --device`, which needs the Apple Developer membership; without it use the simulator for the checks marked S. Then start Metro with your computer's address, as *On your own phone* says.
5. Sign in as Dana Reyes, `dana.reyes@example.test`, a Technician. Open the work order and its Activity.

"Seed `x`" below means the same command with `x` in place of `setup`. Capture: a screenshot, unless it says a recording. Name each file by check number and phone.

## Checks

S = a simulator or emulator is enough. **R** = needs a real phone.

| # | | Do | Expect | Capture |
| --- | --- | --- | --- | --- |
| 1 | S | Look at the thread before seeding | Dana's own comment has initials, name, role and time, as before | Thread |
| 2 | S | Seed `granted` | A comment from `Agent Plant Copilot` with the agent mark, not initials, and no role. Under it `Written under grant` | Thread |
| 3 | S | Seed `confirmed` | `Integration Line Watch`, the integration mark, `Confirmed by Priya Nair`. It appears only after the 10 second Undo, once | Thread |
| 4 | S | Seed `confirmed-edited` | "Belt slips at start, line 3 only.", still by `Integration Line Watch`, `Edited and confirmed by Priya Nair` | Thread |
| 5 | S | Seed `edited` | "Guard switch tripped three times.", marked `edited`. The first words aren't shown as a second comment | Thread |
| 6 | S | Look for the comment's own actions on any program's comment | No `Edit` and no `Withdraw` for Dana | Thread |
| 7 | S | Seed `withdraw` | The comment from check 5 reads `Withdrawn by` with the program's name and a time, and its words are gone | Thread |
| 8 | S | Seed `mention`, then open Notifications | `Mentioned you` with `Integration Line Watch`, once. It opens the work order | List, then where it opens |
| 9 | S | Seed `many`, then open Notifications | One row for the work order. Each update names `Integration Line Watch` | Open row |
| 10 | **R** | Lock the phone, then seed `mention` | One push: `Integration Line Watch mentioned you`. Tapping it opens the work order. **Blocked today**, see below | Lock screen, a recording of the tap |
| 11 | **R** | Turn on airplane mode. Seed `granted` and `confirmed`. As Dana, write "I am on it." on the phone. Wait a minute, turn airplane mode off | Offline, Dana's comment shows as waiting to send and the thread stays readable. Online, both program comments and Dana's each show once, in time order, on the phone and on the web | Offline and online thread, a recording of reconnecting |
| 12 | S | Install the older build beside the new server. Open the thread | No error and no empty thread. Program comments show as text by `Agent Plant Copilot` or `Integration Line Watch`, with initials and its role, and without the confirmer line. Sync finishes | Thread, sync status |
| 13 | S | With the older build installed and signed in, install the new build over it without signing out | The same thread now has the marks. If the older rows have no mark until they next sync, write down which | Before and after |
| 14 | S, then **R** | Set the largest text size: iOS Accessibility sizes, Android font and display size at most. Open checks 2 to 9 again | Long names wrap, nothing overlaps or is cut, the comment box and buttons can be reached | Thread, Notifications |
| 15 | **R** | VoiceOver on iPhone, TalkBack on Android. Swipe through one granted, one confirmed, one withdrawn comment and one mention row | The kind and name are spoken once ("Integration Line Watch"), then the words, time and who confirmed. The mark isn't read as an unnamed image. Order matches the screen | Recording with sound |
| 16 | S | Seed `confirmed` while the thread is open, with VoiceOver or TalkBack off | The new comment appears without a jump of what you're reading | Recording |

## Blocked, or not on phones yet

- **Check 10, push.** Pushes go through the Hum push relay, which doesn't run yet (`specs/hum-cloud.md`), so no real phone gets one. Without `HUM_PUSH_RELAY_URL` and `HUM_PUSH_RELAY_KEY` Hum sends nothing. The words of the push are tested on the server only.
- **#1525.** The phone sends no `X-Hum-Agent-Writes`, so it can't show a comment that is waiting, its `Tells` row, a comment edit to confirm, or one sent back, nor the *Comment on work orders* grant. If one of these shows on a phone, that is a bug. Confirm and Undo by phone are tested there.
- **iPhone builds** on a real phone need the Apple Developer membership and a Mac.

## Which needs which

| | Checks |
| --- | --- |
| Real phone | 10, 11, 15, and the second pass of 14 |
| Simulator or emulator is enough | 1 to 9, 12, 13, 16, and the first pass of 14 |
| Blocked by the push relay | 10 |
| Blocked by #1525 | Nothing above; everything about waiting proposals |

Rough time for each phone: set-up 15 minutes, 1 to 9 20 minutes, 11 10 minutes, 12 and 13 15 minutes (plus the second build), 14 10 minutes, 15 15 minutes.

When done, delete `device-seed-state.json`: it holds the two sample keys.

If a check fails, note the phone, its system version, the build SHA, the step and the time, and add the server's log for that minute.
