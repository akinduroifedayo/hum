# Import fixtures

Glintkiln is an invented plant. All cell data was written for Hum. The suite uses public Atlas, MaintainX and UpKeep headings alongside Hum-authored headings. No vendor account, real export or real plant data was used.

| File | What it tests | Heading source |
| --- | --- | --- |
| `atlas-location.csv` | Location hierarchy | [Atlas location CSV][location] |
| `atlas-asset.csv` | Same-name parents, ambiguity and dependent errors | [Atlas asset CSV][asset] |
| `atlas-part.csv` | Stock with a positive, zero or missing unit cost | [Atlas part CSV][part] |
| `atlas-meter.csv` | Meter linked to an asset | [Atlas meter CSV][meter] |
| `atlas-preventive-maintenance.csv` | Weekly PM linked to an asset, Switched off | [Atlas PM CSV][pm] |
| `atlas-work-order.csv` | Closed and open work, mixed and ambiguous dates, legacy choices, several names in one cell, unmapped status | [Atlas work order CSV][work-order] |
| `duplicate-assets.csv` | Identical A1 and conflicting A2 across two files | [Atlas asset CSV][asset] |
| `refresh-assets.csv` | Newer subset with changed, added and missing assets | Subset of [Atlas asset CSV][asset] |
| `plant-review.xlsx` | Two sheets, mixed record types within a sheet, no ID column, contact and labour data, near-name match, safety steps | Hum-authored |
| `split/work-orders-{1..2}.csv` | Two pages of 200 work orders | [MaintainX work order export][maintainx] |
| `volume/work-orders-{1..100}.csv` | 50,000 work orders in pages of 500 | [UpKeep work order import][upkeep] |

Atlas publishes these layouts in its [public source tree][atlas]. Its [root licence][license] is AGPL-3.0. The fixtures use only the column names and their order. They use fresh rows because separate redistribution terms for the sample data were unverified. No Atlas sample rows, workbooks or code were copied.

The coordinator independently verified the MaintainX and UpKeep headings against the linked public documentation. The generated files use a subset of each layout with invented values. The 200- and 500-row page sizes are fixture settings for testing split inputs.

## Run and score

```sh
node apps/server/test/import-fixtures/generate.ts /path/to/new/output-directory
node --test apps/server/test/import-fixtures.test.ts
```

The generator writes inputs under `split/` and `volume/`. Run the exports as separate batches. In either directory, numeric page order is source order. Use `generatedWorkOrderKey` and `expectedGeneratedWorkOrder` in `cases.ts` to score the mapped records. The key covers every data row and expects no errors. The test checks source and mapped values independently.

`cases.ts` gives the small-file keys in source row order after each header. CSV cases use `rows`. The workbook groups outcomes by sheet name. Each fingerprint covers both the input bytes and the reviewed outcomes. A separate fingerprint covers the three asset inputs and the duplicate and refresh outcomes together. Review both inputs and outcomes before updating a fingerprint.

- **First import.** Use the six Atlas-shaped files plus the workbook. Map work order Red to High, Routine to Normal, Break-fix to Corrective, and Walkaround to Inspection. Confirm day-first for numeric slash dates. Map Wrenching to To plan and Signed off to Closed. Leave Mystery unmapped. Split Assigned To on semicolons and reconcile people by exact spelling. Keep Vexa and Vexah distinct. Retain the source assignee names for review. The imported people cannot be assigned open work yet. Map the PM frequency of 7 to a cadence of seven days.
- **Workbook by hand (#1479).** Leave People out until the people import lands. For Mixed choose Assets to open the sheet. In Record kind choose What each row is. Set Location to Locations and Asset to Assets. For Meter and PM choose Leave these records out: the sheet has no column for a meter’s kind or unit, or for a PM’s interval. Confirm all four choices. On each kind’s tab map Name to Name and choose Name as its identifying column. Leave out the other columns. Check Resin tumbler’s missing location, then use Place assets to choose Resin Annex on row 2 of Mixed. Expect two new records and two left out. The complete workbook key below covers the reading of every row.
- **Workbook.** Pick Full name for People and Name within each kind of Mixed. Map Steps manually and compare the entire value, including the line break and ampersand. For the PM draft use a weekly schedule starting on 2026-10-01. For AI scoring, treat the four People columns as sensitive. Steps must receive no AI proposal. Raw names in the work order people columns are sensitive too.
- **Duplicates.** Add `duplicate-assets.csv` to the first import in a clean site. A1 counts once. Both rows for A2 must appear in the error report and count as one errored record. A3 and A4 still error because their parent links cannot be resolved.
- **Refresh.** Start from the first import without the duplicate file. Edit A2's name in Hum to Coil pump with spare motor, then import only `refresh-assets.csv` as a newer export of that asset set. Keep A2's edit and report the difference. A5 is missing from this file and retained. A3 and A4 had errors in the first import and never became missing records.

[atlas]: https://github.com/Grashjs/cmms/tree/e27599803ad37c1972d9ecc85312423d8c113bcc/api/src/main/resources/import-templates/en
[license]: https://github.com/Grashjs/cmms/blob/e27599803ad37c1972d9ecc85312423d8c113bcc/LICENSE
[location]: https://github.com/Grashjs/cmms/blob/e27599803ad37c1972d9ecc85312423d8c113bcc/api/src/main/resources/import-templates/en/location.csv
[asset]: https://github.com/Grashjs/cmms/blob/e27599803ad37c1972d9ecc85312423d8c113bcc/api/src/main/resources/import-templates/en/asset.csv
[part]: https://github.com/Grashjs/cmms/blob/e27599803ad37c1972d9ecc85312423d8c113bcc/api/src/main/resources/import-templates/en/part.csv
[meter]: https://github.com/Grashjs/cmms/blob/e27599803ad37c1972d9ecc85312423d8c113bcc/api/src/main/resources/import-templates/en/meter.csv
[pm]: https://github.com/Grashjs/cmms/blob/e27599803ad37c1972d9ecc85312423d8c113bcc/api/src/main/resources/import-templates/en/preventive_maintenance.csv
[work-order]: https://github.com/Grashjs/cmms/blob/e27599803ad37c1972d9ecc85312423d8c113bcc/api/src/main/resources/import-templates/en/work_order.csv
[maintainx]: https://help.getmaintainx.com/export-work-order-data
[upkeep]: https://help.onupkeep.com/en/articles/1746947-how-to-import-or-update-work-orders-and-work-order-history
