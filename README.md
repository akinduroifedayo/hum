# Evidence for #1464: every change shows what made it

- Before: `96a94e1d94a92c9bee67fed7ac2214a2ff8f1bc2` (`main`)
- After: `6040a7371dcd1e250c33cbd71a6eaa588663e5a1`
- Viewport: 1280 x 800 at scale 2, except `05`, which is 1280 x 1500 so the whole form shows.

Both sides ran at the same time with the same invented data. The program Line Watch was added as an integration. `main` has no kinds, so there it was added without one and is an agent.

**The rule and import entries were written by a script, `seed-named.ts`, because nothing in Hum creates them yet.** They were added after the pairs were taken, and appear only in `06`, `07`, `api-readback.json` and `export.csv`.

| File | What it shows |
| --- | --- |
| `01-activity-before.png`, `01-activity-after.png` | Priya Nair, work order WO-0005, Activity: Line Watch's own write, and the change confirmed from its proposal |
| `02-audit-trail-before.png`, `02-audit-trail-after.png` | Ada Admin, Manage > Audit trail: the same 96 entries |
| `03-source-filter-before.png`, `03-source-filter-after.png` | Ada Admin, Audit trail: the open Source menu |
| `04-people-list-before.png`, `04-people-list-after.png` | Ada Admin, Manage > Agents (and integrations): the list of programs |
| `05-add-integration.png` | Preview: Integration chosen and a name typed, with the mark and the button |
| `06-rule-entry.png` | Preview: an automation rule's entry, with `Rule by` (scripted entry) |
| `07-import-entry.png` | Preview: an import's entry, with `Started by` (scripted entry) |
| `api-readback.json` | The audit API's entries for WO-0005 at the after SHA, read as Ada Admin |
| `export.csv` | The audit export for the Integration, Automation rule and Import sources |

No password, token or key is here. Some pictures show the last four characters of a throwaway key, as Hum's own screens do; its databases were local to this test and are switched off.
