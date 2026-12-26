# #1487, after a restore: the screens where it is settled

Product `e88eaa3342b02d72836b0b011a2e514f910f4adf` on `claude/operator-task-guidelines-jgp0mo`, from `98539d9a`. Server `dcc36be36231c75cf06256f40f445ab1fcd02b43`, unchanged. Web only: `apps/web`, its tests, `@hum/i18n` words and the verify-hum guide.

## Results

**Real** means this web build on Hum's own server at that revision, on a database Hum's own restore loader filled from an export (the brief's level i). Nothing was seeded (level ii). **Held back** is a real answer the test delays. **Mocked** is an answer the test makes up.

| Item | Result | Proof |
|---|---|---|
| 1 Agents | Pass | Real |
| 2 Invitations | Pass | Real |
| 3 Passwords | Pass | Real. The tab's return is simulated (see *Gaps*) |
| 4 Filters | Pass | Real |
| 5 Mail service | Pass | Real; the late answer is real, held back |
| 6 AI | Pass | Real. The AI provider itself is a local stand-in that accepts any key |
| 7 Dates | Pass | Real: Tinmill (Berlin) and Open Yard (Auckland) show different days for one restore |
| Request counts | Pass | Real; failures and `{off:null}` mocked |
| Races | Pass | Real, held back: site switch, role loss, sign-out, another person in the same tab |
| Roles | Pass | Real: a site Admin gets marks and no overview; a Technician sends neither request |
| A | Pass | Mocked failure, then the real list |
| B | Pass | Mocked 401, 403 and 404 to a read and to Close; mocked 500 and lost connection keep the list |
| Sizes, keyboard, long names | Pass | Real: 390, 1280, and 640 × 450 at 2x for 200% zoom |
| First-round checks | Pass, 50 of 50 | As in round 1: overview mocked, everything else real |

`checks/` has the raw lint, typecheck, `test:changed` and sync-model output. Failing-first output is in `red-*.txt`.

## Contract changes needed

None to finish this work. One would fix the known limit.

**Known limit.** The overview counts the company; `off-since-restore` answers for one site. `Open Mail, 2 sites` at a site whose mail is fine shows that site's ordinary Mail service page, with nothing to say which sites are left. The same goes for the other kinds. `after-known-limit-mail-open-yard-1280.png` shows it.

**Smallest fix:** in `GET /api/full-exports/restored`, next to `remaining`, the IDs of the sites that have something left, for five kinds:

`sites: { agents: [id], invitations: [id], passwords: [id], mail: [id], ai: [id] }`

The web already has the site names, and only Admins of all sites get this answer, so it tells them nothing new.

**Is it needed?**

- Mail and AI: yes, for a company with more than one site. Each belongs to one site, and today the Admin has to try them one by one.
- Agents, invitations and passwords: useful, not essential. It matters only for someone with no role at the open site.
- One-site companies don't need it.
- It doesn't block a release: everything can be settled by switching site.

## For design review

New words (`packages/i18n/src/messages/en/web.ts`). DESIGN.md gives the first six:

- `Off since the restore on {day}`, `Link off since the restore on {day}`, `No password since the restore`
- `Switch on and issue new key`, `Make new link`
- The mail status line
- **New:** filter options `Off since the restore` and `Link off since the restore`, without the day
- **New:** `Hum couldn’t check what a restore left to finish. You can still make and download an export.`
- AI has no new words. It shows its ordinary `Off`.

Choices I made, all easy to undo:

1. The agents list had no Access filter. It gets the one People has, only while an agent there is off.
2. `Open` selects the first match. On a phone-sized window it opens the list drawer, so the filtered list is what you see.
3. In a list row the mark has a line of its own. `Invited` keeps its place at the right, so in reading order the mark comes just before it. On the person's page `Invited` comes first, as in DESIGN.md.
4. Someone without a password no longer reads `Invited`, and the `Invited` filter leaves them out.
5. For an agent the restore made read-only, the Read-only section is hidden until the new key. An agent someone made read-only earlier keeps it. The web tells them apart because the restore writes `read_only.at` and `revoked.at` at the same moment.
6. **Changes today's screen too:** issuing any new agent key now brings the key into view with focus on `Copy`. Before, it appeared about 1,000 px above the button, out of view, and focus was lost.
7. If the list arrives while a control of the export page has focus, the list shows above it, and the export part goes once focus leaves it.
8. After a 404 to Close, the list goes at once and Hum reads once more, in case a later restore has its own list. The first round's check f needs that read.
9. Mail service shows its save bar only after something is typed, as today. Prefilled fields count as nobody's edit.

Found and fixed on the real server: after someone set a password, their open page went back to a stale `Invited` and `invite link works until…`. The page and the list are now read again when something is settled elsewhere.

## Gaps

- **Tab return** is simulated by changing `document.hidden` and sending `visibilitychange`; Playwright keeps every tab visible.
- **200% zoom** is an equivalent window, not the browser's own zoom.
- **A timeout** on the first overview read wasn't waited out. The lost connection covers the same path.
- **Not tried:** a person or agent with no role at any site. The overview would count them. I didn't check whether any site's list shows them.
- **People and Agents** are one page, so switching between those tabs doesn't read again.
- **Browsers:** Chromium only. No screen reader was run.
- No full `pnpm check` or CI run: this branch has no PR.
