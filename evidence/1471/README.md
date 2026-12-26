# Evidence for #1471: import from one CSV file

Every picture shows a disposable synthetic Hum, started with the verify-hum launcher in a Linux container (`references/cloud.md`). All data is invented.

Which commit each picture shows:

| Commit | Pictures |
| --- | --- |
| `3421e35721369eed62959511ce40e167b7d77a7b` (`main`) | `00-before`, both sizes |
| `5cb2433bc3b9b9446e3e54e76e03caa811fb86af` | `04-assets-offline-390`, `06-done-390` |
| `6aa8c60f09b551eb6724077ad5301ac72e4c5d42` | Every other picture from `00` to `08`, the error CSV and the SQL and key readbacks |
| `6a1d17f1f93ac3acefd4c3374f195bf90a54fddf` | `09-focus-1056-before`, `12-separator-before` |
| `13a4374ff21d81e12f72bcbe4c1a6f23738c3956` | `09-focus-1056-after`, `10-focus-1244-after`, `11-focus-768-errors-after`, `12-separator-after` |

`5cb2433bc` lines up the counts on a narrow screen. In both of its pictures every number ends at 357 px and every row is 45 px high, and each number button is 44x44 px. `04-assets-offline-1440` was taken again there and only the clock differed, so the earlier one stays.

How they were made:

- Browser: headless Chromium through Playwright, in the light look Hum opened with. 1440x900 with a mouse and 390x844 with touch, unless the table gives another size, one image pixel for each page pixel.
- Signed in as the fixture's Admin, Ada.
- Files imported: `apps/server/test/import-fixtures/atlas-location.csv`, then `atlas-asset.csv`.
- Each shot waited for loading, animations and toasts to end.

| Picture | How it was made |
| --- | --- |
| `00-before`, `00-after` | Manage, with the settings list scrolled to the same place in both: 94 px at 1440, 219 px at 390. At 1440 `main` can't scroll further. Import is the row after AI settings. |
| `01-start` | Manage, Import, before any import. The 1440 shot is from a second fresh Hum at the same commit, because the first had the pointer resting on another row. |
| `02-locations-ready` | `atlas-location.csv` as Locations. ID, Name and Parent Location matched by hand, the rest left out. |
| `03-assets-errors` | `atlas-asset.csv` as Assets. ID was matched to Name, then corrected to Old system number, and Name was given to the real column. At 1440, Errors 2 pressed. At 390, the Errors count pressed under Whole import; the page scrolled to the list by itself. |
| `04-assets-offline` | The same file under Whole import, with the browser's connection turned off. |
| `05-confirm` | Connection back, then Import 3 assets. |
| `06-done` | At 1440, right after confirming. At 390, the same import opened from Past imports, since it can only be run once. |
| `07-register` | Assets. At 390, scrolled to the end of the list so all three imported assets show. |
| `08-audit-entry` | Manage, Audit trail, find "Quench fan", open its entry. |
| `09-focus-1056` | `atlas-asset.csv` as Assets at 1056x800. Focus on the ID column's selector, Tab five times, Shift+Tab three times. Description has focus: 1 of its 175 px shows before, all 175 after. |
| `10-focus-1244-after` | The same file at 1244x800. Focus on the ID selector, Tab four times. Archived has focus and shows whole; before the fix 4 px showed. |
| `11-focus-768-errors-after` | The same file at 768x800 with its columns matched and the Errors filter on, then the same keys as `09`. |
| `12-separator` | A three-line file at 1440x900: `ID,Name (site; line; station)`, `1,"Bay, west"`, `2,"Bay, east"`. Three columns before, two after. |

Other files:

- `import-errors-atlas-asset.csv`: what Download the error rows gave at 1440 before the import. Hum names it `Import errors, atlas-asset.csv`.
- `readback.sql` and `sql-readback.txt`: a read-only query of the synthetic database after both imports, and its answer.
- `focus-widths.txt`: how much of the focused control showed after every key press, at `6a1d17f1f` and `13a4374ff`.
- `key-readback.txt`: what the import routes answered to a real agent key.
