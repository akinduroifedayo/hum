# Describe a rule

A Planner, Manager or Admin says in plain words what should happen, Hum drafts an automation rule from them, and the person confirms or rejects it. Nothing is saved until they confirm, and the rule is then saved off.

## Sub-features

Draft a rule from words, fill in what the draft left open, preview it, edit it, confirm or reject it, and build it by hand when no draft comes.

## How to get to it (user POV)

Web: Priya (Planner) opens `Manage`, then `Manage` in the page's path, then `Automation rules` → `Describe a rule`. With AI off, `Describe a rule` is absent and `Add rule` still works. Phones have no such page.

## Driving it with the browser

Preconditions: start the launcher with Hum's own stand-in provider, which needs no key and no network: `HUM_DEV_FAKE_AI=1 node .agents/skills/verify-hum/scripts/hum-verify.mjs start …`. `HUM_DEV_FAKE_AI_DELAY_MS` sets how long it takes. Sign in as Priya at D02. Don't save anything in `AI settings` first: under the stand-in that page doesn't know the provider, and saving there switches AI off.

| Words | What comes |
| --- | --- |
| `When a breakdown is created on Line 3, tell Crew B and every Planner.` | Clean: every field filled, with its preview. Add `Raise a work order` by hand: it needs a new preview before `Confirm draft` |
| `When a breakdown is created on Line 9, tell Crew Z, and call Line board.` | Incomplete: a location and a crew to choose, and a webhook left out |
| `When a breakdown is created on Line 3, tell Crew B, and call Line board.` | Only `Add the webhook yourself, under Then.` is left, also when a webhook `Line board` has an account of its own with that name ([Webhooks](webhooks.md)). Add it by hand: a new preview runs, and `Confirm draft` saves the rule off |
| `When a work order is put on hold on Line 3, tell Crew B.` | Clean, from the event `Put on hold` |
| `When a work order’s day or shift changes, tell Crew B.` | The event `Day or shift changed`, with only the rule's name to add |
| `When a work order is overdue, tell Crew B.` | The event is left to choose: a rule can't start from overdue alone |
| `When a work order is moved to planned, tell Crew B.` | The event is any move of the status, so it can only be rejected |
| `When a breakdown is created on Line 3, close the work order.` | Declined, and nothing is sent |
| `When a breakdown is created on Line 3 with no answer, tell Crew B.` | Unavailable: build it below |

1. **Clean.** Type the clean words and press `Draft it`. Each filled field carries the AI mark, the preview answers, and focus is on the rule's name. `Draft it` waits, with `Confirm or reject this draft before you draft again.` Change the name, press `Confirm draft`, and check the rule is there once, off, with `Switch on`.
2. **Incomplete.** The open fields read `Choose a location.` and `Choose a crew.` as plain hints. The preview reads `Waiting for you` and names both. `Confirm draft` can be reached with Tab and is described by the reason in the foot. Choose a location, then a crew: the preview runs by itself, once, and `Confirm draft` is ready. Take the crew away and give it back: it waits, then runs once more.
3. **Reject.** Change a field, then press `Reject`. The fields are empty, the words are still in the box with focus, and `Draft it` works again.
4. **Reject without a definite answer.** Edit a draft and press `Reject`. Simulate a network timeout on `POST …/automation-rules/draft/decision` or a 503. Separately let Hum commit and answer 200 before dropping the reply, making it unreadable or returning a mismatched decision. Check that the foot reads `Hum couldn’t confirm whether the draft was rejected. Press Reject again.` only when the submitted rejection is uncertain and the draft stays open for retry. The draft, edits, words, preview and marks stay. Focus stays on `Reject`. Press it again and check for one rejection and one audit entry, empty fields and focus back on the words. Offline, check that `Reject` sends nothing. The new message must never appear for a known rejection, explicit refusal, expiry, an earlier decision, a failed list read, lost access or a failure of `Draft it`, preview or `Confirm draft`.
5. **Expired or unknown.** Omit the proof in transit or send the decision to a process that cannot verify it. An empty list proves nothing. Keep the draft until `Reject` reaches a process that knows it. For a verified, undecided draft over a day old, Reject resets the fields after reading the list, keeps the words and records nothing. If the list fails, keep everything.
6. **Preview.** Answer `POST …/automation-rules/preview` with a 503 after changing a condition: `Couldn’t work this out` with `Try again`, and no old number. Type in `Words in the title`: no old number while the field has focus. Move the page's clock on by an hour: it is worked out again.
7. **Fields filled by hand.** Type a rule name, then words, then `Draft it`. `Keep my fields` sends nothing. `Draft it` in the dialog replaces them.
8. **Leaving.** With a draft on screen, use the page's path and the browser's Back. Both ask. Stay keeps the draft. After leaving, `automation_rule_draft_decision` has no row for it.
9. **Decisions in flight.** Drop a successful Confirm reply, then Reject. Find the saved rule once, off. Reverse the order and verify that Confirm cannot add a rule after a rejection. Repeat while letting both requests overlap. The first recorded choice wins.
10. **Lost access.** Revoke the role before a decision or preview. Check that the page turns to plain values, with the words still there to copy. Revoke the site instead, and check that the page and the words are gone. Sign out while a response is held, then release it. No draft or success message returns.

## What must be true

- One press of `Draft it` is one provider call. Previews, `Confirm draft`, `Reject` and leaving make none.
- Nothing open is amber or red, or has the alert icon. A condition that doesn't fit the event does.
- The preview never shows an answer for a rule other than the one on screen, and `Confirm draft` is ready only beside its answer.
- A decision row exists only after `Confirm draft` or `Reject` was answered or recorded: `accepted`, `edited` or `rejected`, once for each draft. A retry of either adds none.
- Focus is never lost, also when the focused button starts to wait.

## Gotchas

The stand-in only knows sentences shaped like the ones above. It proves Hum's side, not how well a real provider reads words. For restart or multi-process checks, use the same test database, a loaded `HUM_AI_CONFIG` and the same test `HUM_AI_SECRET_KEY` on each process. Without the config file Hum ignores the key. Draft on one and reject on the other. For Confirm, the preview is local to the process. If Hum answers `preview_needed`, run the preview and confirm on the same process. A retry on either process must still find one decision.
