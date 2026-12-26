| | Before (main) | After |
| --- | --- | --- |
| Queue | ![Queue before](https://raw.githubusercontent.com/akinduroifedayo/hum/94e8d63b825978f6b967ba5f73bb36ecb4019c1a/48-queue-before-desktop.png) | ![Queue after](https://raw.githubusercontent.com/akinduroifedayo/hum/94e8d63b825978f6b967ba5f73bb36ecb4019c1a/48-queue-after-desktop.png) |
| Comments | ![Comments before](https://raw.githubusercontent.com/akinduroifedayo/hum/94e8d63b825978f6b967ba5f73bb36ecb4019c1a/49-comments-before-desktop.png) | ![Comments after](https://raw.githubusercontent.com/akinduroifedayo/hum/94e8d63b825978f6b967ba5f73bb36ecb4019c1a/49-comments-after-desktop.png) |
| Grants | ![Grants before](https://raw.githubusercontent.com/akinduroifedayo/hum/94e8d63b825978f6b967ba5f73bb36ecb4019c1a/50-grants-before-desktop.png) | ![Grants after](https://raw.githubusercontent.com/akinduroifedayo/hum/94e8d63b825978f6b967ba5f73bb36ecb4019c1a/50-grants-after-desktop.png) |
| Audit entry | ![Audit entry before](https://raw.githubusercontent.com/akinduroifedayo/hum/94e8d63b825978f6b967ba5f73bb36ecb4019c1a/51-audit-entry-before-desktop.png) | ![Audit entry after](https://raw.githubusercontent.com/akinduroifedayo/hum/94e8d63b825978f6b967ba5f73bb36ecb4019c1a/51-audit-entry-after-desktop.png) |
| Comments, 390 px | ![Comments before at 390](https://raw.githubusercontent.com/akinduroifedayo/hum/94e8d63b825978f6b967ba5f73bb36ecb4019c1a/49-comments-before-390.png) | ![Comments after at 390](https://raw.githubusercontent.com/akinduroifedayo/hum/94e8d63b825978f6b967ba5f73bb36ecb4019c1a/49-comments-after-390.png) |
| New: a mention, and an edit | None | ![A waiting comment with a mention](https://raw.githubusercontent.com/akinduroifedayo/hum/94e8d63b825978f6b967ba5f73bb36ecb4019c1a/54-comment-with-mention-desktop.png) ![A waiting comment edit](https://raw.githubusercontent.com/akinduroifedayo/hum/94e8d63b825978f6b967ba5f73bb36ecb4019c1a/55-comment-edit-desktop.png) |

## Why
Closes #1473. A key could read comments but not write one, so agents and integrations couldn't say what they saw on a work order.

## What changed
- A key can add, edit and withdraw its own comments on work orders, over the API and three MCP tools. A comment or edit waits for a person, or posts at once under the new *Comment on work orders* grant. A withdrawal is immediate.
- The comment is always the program's, even if a person changes its words. The thread says who confirmed it, or that it was written under a grant.
- Mentions are checked against who can read the work order, and tell people only once posted. An edit must be confirmed within 15 minutes.
- The audit trail shows a post as one line with its work order and words, for people's comments too. The CSV has one extra row for each direct write (`Under grant`) and one for each confirmed one (`Confirmed by`).

## Scope
Work orders only. Photos, requester messages and other records are refused. Phones show these comments but can't confirm them until #1525.

## Tradeoffs
- An edit that can't be saved after its 15 minutes closes with the reason, because nobody could confirm it again. A new comment goes back to waiting.
- For the design lead: new sentences for `Tells`, `Can be confirmed until`, six reasons an edit closed, a comment sent back, and the grant. `DESIGN.md` changes two rules: the CSV's extra row, and which reason a late edit gives.

## Blast Radius
**Risky PR: it changes what sync sends for comments.** A pulled comment gains `program_name`, `program_kind` and who confirmed it. Older apps still get a readable author name.
- Sync model: compared again after #1624, on `comments.ts` and `sync/comments.ts`. No modelled step changes, nor does #1624 touch one #1473 uses, so the model wasn't changed or run.
- Migration `0173` widens three checks, adds two columns to `agent_proposal`, two triggers, and replaces the comment rules' trigger function. It ends the same before or after main's `0169`, and survives a real dump and restore.

## Verification
- At `48be37ed`, with main `92691273` merged in: these tests pass: 756 server, 87 database, 273 web, 116 session, 494 phone and 13 API reference, in the files this reaches. Lint, typecheck, build, i18n and the API reference check pass.
- The restore test failed in CI: a newer `pg_restore` sends PostgreSQL 16 `SET transaction_timeout`, a setting it doesn't have. The test now drops that one line and still stops at any other error.
- Seen on a running Hum beside main at 1440, 390 and 200% zoom, and by keyboard. The images are from `9b478bc5` against main `22359053`; nothing visible on these screens changed since. [Evidence](https://github.com/akinduroifedayo/hum/blob/claude/issue-1467-implementation-md8mir-evidence/README.md).
- Not tested: a real phone, a simulator, a real push, VoiceOver or TalkBack. [Device plan](https://github.com/akinduroifedayo/hum/blob/claude/issue-1467-implementation-md8mir-evidence/device-plan-1473.md).

🤖 Generated with [Claude Code](https://claude.com/claude-code)
https://claude.ai/code/session_0164NbrX1K4YTvjC1BPzDoak
