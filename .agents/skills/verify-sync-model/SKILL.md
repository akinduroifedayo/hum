---
name: verify-sync-model
description: "Model-check Hum's offline sync with TLA+ (TLC): each change applies once under its author, the first clash choice to reach Hum stands, a phone whose access ended uploads nothing, a restored person's queue goes to the Review queue, late entries are never dropped or applied silently, and the phone's sync state only moves forward. Use when a PR touches the covered sync code or carries the formal-model label, when a sync bug needs every interleaving checked, and at each milestone end."
---

# Verify the sync model

`model/HumSync.tla` is a TLA+ model of Hum's offline sync: phones that queue changes and push them over a network that drops requests and answers, Hum's `pushOne` transactions, an Admin ending and restoring access or changing roles, and a Supervisor deciding late entries. TLC checks every order of those steps within the bounds below. Paths are relative to this skill's folder unless they start with `apps/` or `packages/`.

## When a change needs it

```sh
node .agents/skills/verify-sync-model/scripts/check.mjs --touches origin/main
```

It lists the covered files the branch changed. Rerun the model when it lists any, or when the PR carries the `formal-model` label. Read the diff against the coverage table below. A change that alters what a modelled step does needs the model updated in the same PR (see "Change the model"). A change elsewhere in a covered file needs only the rerun.

## Run it

Needs Java 11 or later (`JAVA` to pick one). The script downloads TLC 1.7.4 once into `<repo>/.hum/tools/` and checks its SHA-256.

```sh
node .agents/skills/verify-sync-model/scripts/check.mjs              # the rules on three slices, about 2 minutes
node .agents/skills/verify-sync-model/scripts/check.mjs --mutants    # each broken variant must break its rule, under a minute
node .agents/skills/verify-sync-model/scripts/check.mjs --witnesses  # the model reaches each case the rules guard, under a minute
```

Exit 0 means every slice passed, every mutant was caught and every witness was reached. `--out DIR` keeps TLC's output (`<slice>/tlc.out`). Post the three summaries on the PR. `--instance full` runs all four changes on two phones at once; it takes hours, so run it only for a sync redesign.

| Slice | Changes | What moves | Bounds |
| --- | --- | --- | --- |
| `phones` | edits e1 on phone d1, e2 on phone d2 | saves, the 4-second Saved timer, batches, lost requests and answers, timeouts, app restarts, replays | 3 pushes, access and roles still |
| `access` | edit e1 and clash choice k1 on d1 | the above, plus access ends once and is restored, roles change, sign-in again, review accept, reject, Undo, finalize | 3 pushes |
| `clash` | choice k1 on d1, choice k2 on d2, one clash | the above with two phones choosing | 2 pushes |

## The rules

| Rule (in `HumSync.tla`) | In plain words | Mutant that breaks it |
| --- | --- | --- |
| `AppliedOnce` | Hum writes each change into its record at most once. | `no_dedupe` |
| `AppliedThroughReceiptOrReview` | A change is written only on arrival or by an accepted late entry. | `late_applied` |
| `AppliedUnderAuthor` | Every write of a change is made as its author. | `accept_as_reviewer` |
| `OneChoiceSettles`, `SettledChoiceStays` | One choice settles a clash, and it stays settled. | `no_clash_lock` |
| `EndedUploadsNothing` | Hum stores nothing from a session whose access ended. | `no_access_check` |
| `QueuedBeforeEndIsReviewed` | A change queued before access ended never applies on arrival. | `ignore_stamp` |
| `LateEntryKept` | A late entry stays in the review queue and applies only when accepted. | `late_dropped` |
| `PhoneKeepsUntilStored` | The phone keeps a change until Hum stored it, with Hum's receipt. | `forget_unanswered` |
| `StatusOnlyForward` | Saved on device, Queued, Uploading, Synced, never back; Uploading to Queued only when a try gets no answer (#263). | `uploading_before_answer` |

`OneChoiceSettles` catches `no_clash_lock` first; `SettledChoiceStays` guards the same code.

## Read a failure

Read every TLC result with the pstack `statechart` skill, run on `model/HumSync.tla` with a config from `--out`. It gives each broken rule's shortest path as numbered steps. Then decide which side is wrong:

1. Replay the path against the code, one step per action, with the server sync harness (`apps/server/test/sync-harness.ts`; the `sync-hostile*` tests show phones, faults and restarts) or a device store test (`packages/sync/test/`).
2. If the code does the same, it is a bug. Leave the rule as it is. File an issue with the rule, its sentence above, the numbered path and the replay, and label it `formal-model`.
3. If the code does not do the same, the model is wrong. Fix the action to match the coverage table's code and rerun all three commands.

Never weaken a rule or add a guard to the model to make a run pass.

## Change the model

When a PR changes what a covered step does on purpose:

1. Change the matching action in `HumSync.tla`. One action is one database transaction on Hum or one store write on the phone.
2. Add a rule for a new promise, and a mutant in `scripts/check.mjs` (`MUTANTS`) that breaks it. Add a witness (`WITNESSES`) for a new case.
3. Run the rules, `--mutants` and `--witnesses`. All three must exit 0.
4. Regenerate the chart (below) when a step the person sees changed.
5. Update the coverage table and move the sync commit to the PR's head once the model describes the code there.

## Coverage

Sync commit: `a5d24e68ea3d3c56200514621531b9beeec9adc6`. The model was last confirmed to describe the code below at this commit. `--touches <sync commit>` lists what changed since.

| Model action | Code |
| --- | --- |
| `YouSave` | `DeviceStore.enqueue` and `access()` in `packages/sync/src/device/store.ts` (saved_on_device, stamped `Change.access`) |
| `SavedTimerFires` | `queueSavedSoon` in `apps/mobile/src/sync/lane.ts`, `DeviceStore.queueSaved` |
| `LaneStarts`, `LaneEndsPush` | `run` in `lane.ts`, `SyncEngine.push` in `packages/sync/src/device/engine.ts` |
| `LaneSendsBatch` | `SyncEngine.push` (`shown`), `DeviceStore.oldestQueuedPerRecord`, `markUploading` |
| `PushAnswered` | `DeviceStore.applyReceipts`, then `markQueued` |
| `PushGetsNoAnswer` | the `REQUEST_MS` deadline in `lane.ts` `guard`, `SyncEngine.push` catch, `markQueued` |
| `PushSignedOut`, `PullSignedOut` | `watchSession` in `apps/mobile/src/sync/person-store.ts`; the store effect in `apps/mobile/src/SignedIn.tsx` retires the lane and closes the store |
| `LanePulls`, `PullGetsNoAnswer` | `SyncEngine.pull`, `DeviceStore.applyPull` (`sync_meta` access, pulled copies); `awaitingCopy` in `toEntry` |
| `AppRestarts`, `YouSignIn` | `DeviceStore.open` (`requeueInterruptedUploads`; `sending` is in memory); `SignedIn.tsx` reopens the store per token |
| `HumSignsOutPush` | `pushOne` in `apps/server/src/sync.ts`: person row `FOR SHARE`, session row, `AccessEnded` |
| `HumReplaysReceipt` | `pushOne`: `lockChange`, `storedChange` |
| `HumAppliesEdit`, `HumRefusesEdit` | `decide` (role check before `lateness`), `apply` |
| `HumQueuesLateEntry` | `lateness`, `queuedBeforeAccessEnded`, `routeToReview`; `choiceIsLate`, `routeLateChoice` |
| `HumSettlesClash`, `HumRefusesSettledFirst` | `conflictCommand` (`sync_conflict` `FOR UPDATE`), `settle`, `settleWith` |
| `ReviewerAccepts`, `ReviewerRejects`, `ReviewerUndoes` | `review`, `undoReview` |
| `HumFinalizesAccept`, `HumReopensEntry`, `HumFinalizesReject` | `finalize`, `applyDecision`, `applyAsAuthor`, `settleAsAuthor`, `reopenForLateEntry` |
| `AdminEndsAccess`, `AdminRestoresAccess`, `AdminChangesRole` | `endAccess` (generation + 1, every session ended), `restore`, `changeRoles` in `apps/server/src/people.ts` |

## Scope

Verified: the rules above, for every order of the listed steps, within each slice's bounds. Left out, so a pass says nothing about them: the Undo of a clash choice and Undo holds, corrected resends and discards, `seen` field versions, field-level clash creation, the asset Retired and work order Closed or Cancelled late reasons, pulls by cursor and site redownloads, more than one record per change, the header pill (`liveStatus`; the model checks each change's own state), role rules on choices, and colliding change ids (they are random UUIDs). Liveness is not checked: the rules are safety rules.

Known behavior the rules allow: a change saved after a restore, before the phone's first pull, still carries the old access stamp and goes to the review queue.

## Chart

`model/chart.md` is the committed Mermaid chart of one phone's edit through faults, an access end and restore, and the review queue. To regenerate it, run the pstack `statechart` skill on `model/HumSync.tla` with `--config model/chart.cfg --view model/chart-view.mjs` into a new folder, and paste its `chart.mmd` into `chart.md`. The `chart` slice leaves out role changes, app restarts, Undo, Reject, lost pulls and idle lane runs to stay under statechart's 500-state budget. It is a picture, not the check.
