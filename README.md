# Running-Hum evidence for #1473

Taken at `3d9bec477fbd234e6634100beab0f79e92d326e8` (the final head of `claude/issue-1467-implementation-md8mir`) with the verify-hum launcher, its invented fixture and Chromium. Desktop is 1280 by 900, the narrow size 390 by 844. `run.txt` holds what the script read at each step and `run/` the launcher's receipt.

| Step | Desktop | 390 |
| --- | --- | --- |
| New comment waiting, with who it tells | `01-…-desktop` | `01-…-390` |
| Confirmed, with Undo, before anything is posted | `02-…-desktop` | `02-…-390` |
| Editing before confirming | `03-…-desktop` | not taken |
| Posted after the wait | `04-…-desktop` | `04-…-390` |
| Posted after a person edited it | `05-…-desktop` | `05-…-390` |
| Edit proposal: until when, Confirm and Reject only | `06-…-desktop` | `06-…-390` |
| Edit confirmed, with Undo | `07-…-desktop` | not taken |
| Thread after the edit | `08-…-desktop` | not taken |
| Confirm refused because the comment was withdrawn | `09-…-desktop` | `09-…-390` |
| Withdrawn comment in the thread | `10-…-desktop` | `10-…-390` |
| Denied: a Viewer reads the proposal and can't decide it | `11-…-desktop` | `11-…-390` |
| Grant off, then on | `12-…`, `13-…` | `12-…`, `13-…` |
| Never granted, with the work order exception | `14-…-desktop` | `14-…-390` |
| Direct write under the grant | `15-…-desktop` | `15-…-390` |
| Mention notification | `16-…-desktop` | `16-…-390` |
| Audit trail | `17-…-desktop` | `17-…-390` |
| Last activity: why the edit closed | `12-…`, `13-…`, `14-…-desktop` | `18-…-390` |

`12-grant-off-desktop`, `13-grant-on-desktop`, `14-never-granted-desktop` and `18-last-activity-390` were taken again, with the same steps, at `fa070735a034e50a5145d70fab49187181fed297`, after Last activity stopped saying "Closed with the work order" for a withdrawn comment. `run-fa07073/` is that launcher's receipt. Everything else is from `3d9bec4`.

# Follow-up: three corrections

Taken at `d5270b9fe934fa79ee4e08e8b836c06d9c6562a6` with the same launcher and invented data, an agent key (Plant Copilot) and a real integration key (Line Watch). Raw log: `follow-up/run.txt`. Launcher's receipt: `run-d5270b9/`. `16-…` and `17-…` above are older and are replaced by `19-…` and `23-…`.

| Step | Files, each `-desktop` and `-390` |
| --- | --- |
| Mention sentence with its badge: single rows and an opened grouped row, beside a person's | `19-mentions` |
| Confirmed with under 5 seconds left, Undo offered | `20-undo-confirmed-last-seconds`, `20-save-confirmed-last-seconds` |
| Undo pressed after the 15 minutes: closed, nothing posted, a new confirm refused | `21-undone-after-15-minutes` |
| Not undone: posted after the 15 minutes, as the integration's, naming who confirmed | `22-posted-after-15-minutes` |
| Site audit trail: comment, edit, and the person's separate decision (desktop). At 390 it is filtered to Line Watch, so the decision is not listed | `23-audit-trail` |
| The edit's entry opened, with `Confirmed by` | `24-audit-edit-entry` |

## How time was moved

In this run, one `UPDATE` set `comment.created_at` back so that 22 seconds of the 15 minutes were left. It ran as the database owner with `session_replication_role = replica` for that one transaction, because comments are add-only. No clock was changed. The script then really waited until about 5 seconds were left, pressed `Confirm`, and waited past the line. The confirm's stamp and the 15-minute check are the database's own.

| Case | Left when the database stamped the confirm | Result |
| --- | --- | --- |
| Undo, desktop | 4.86 s | closed `comment_edit_window`, 1 version, nobody told |
| Undo, 390 | 4.84 s | the same |
| Save, desktop | 4.67 s | saved 6.4 s after the 15 minutes, 2 versions, Dana told once |
| Save, 390 | 4.56 s | saved 6.7 s after the 15 minutes, 2 versions, Dana told once |

The server tests age a comment the same way, with 5 seconds left, confirm, then really wait past the line, so the database guard runs on both sides. The app's injected clock only ends the Undo time. In the wrong-clock test it runs 10 minutes behind, and the database refuses.

## What is checked again at the save

| Check | Where | If it fails after the 15 minutes |
| --- | --- | --- |
| Decider's roles and site access now | `finalize()` in `agent-proposals.ts` | closed, window reason |
| Not withdrawn; version still the one the person saw | `finalizeComment()`, and the database | closed, withdrawn or window reason |
| Decider can reach the order and comment; order live; author is the program; mentions still valid | `comments.ts`, the normal comment path | closed, window reason |
| Author; not withdrawn; the 15 minutes or the proposal that proves the confirm | `hum_comment_version_rules` in 0173 | closed, window reason |

Not checked again, for any kind of proposal: the program's own role, access to the order, or key. A program set to read only, or whose key is revoked or whose access ended between the confirm and the save, still has its confirmed edit posted. DESIGN.md says its waiting proposals stay for a person to decide. Tests cover all three.

The window reason hides the first cause (a lost role, a mention, a newer version), because by then the edit can't be confirmed again whatever is put right.

## The same mention elsewhere (words not changed)

| Place | Words |
| --- | --- |
| Push | title `WO-… title`, body `Integration Line Watch mentioned you` |
| Email | `Mentioned you by Integration Line Watch, Technician, at 10:06.` |
| Phone | `Mentioned you`, then `Integration Line Watch, Technician`; in a group, `Integration Line Watch` |

## Caveats

- The export names each comment by code and title and has a `Confirmed by` row. It doesn't state the grant for any kind of direct write; it didn't before this work either.
- Under a narrow table (desktop with the entry open) the trail shows a program's glyph and name without the badge. That is how the trail already worked.
- Phone, push and email words come from code and tests, not from a real device or mailbox.
