# Hum import files · #1479

Earlier code head 7c8cff6dcc58328fd3168c1517d804ac437f8b00 adds two route expectations to the tested revision. No runtime change.

Before dcba0334ce27a034e7db0ce82f6d740e0614904d, after and recovery 19c94fc9094905fe761682a8069b9673ad77fd08. Fresh local verify-hum sites, invented data, Chromium. Full viewport PNGs, 850 px tall. Suffixes give width in px. Other frames are 1280 px unless marked.

## Narrow and wide checks

Code head c6928f7601ad60aff9176b53da35877a0a552d5a for the mixed workbook. Single, confirmation dialog and recovery frames use 79f7d9e055fc58f7fedb1770bed1166b5a2117ca, before the question table background was scoped to narrow screens. The following captures replace or extend the earlier proof. Each new 390 px frame had a document width of 390 px and no horizontal overflow in any visible import table box. Frames with counts use vertical scrolling.

- after/single and question — two locations, plain column names and the confirmation question.
- after/people-left-out and people-summary390 — voluntary omission before mapping Mixed and in preview.
- after/choices, meter-only, decided, locations, unplaced, place and targets — kind answers, filtered sheet, missing location and target choices.
- after/ready, assets390, omitted390 and counts — stacked preview panels and the wide table.
- after/batch, past, report-assets390, report-omitted390, past-total390 and the three detail views — completed batch, reopened report and original omitted rows.
- recovery — fresh two-window race. Unsuffixed confirmed and replacement-preview are 390 px. Their 1280 counterparts show the same states.

## Before and after

- start — Ada opens Import.
- single — atlas-location.csv alone, two new locations.
- before/xlsx — main asks for CSV when Ada drops plant-review.xlsx.

## After

- people — People sheet after the four-file drop, before leaving it out.
- choices, meter-only, decided — empty kind choices, Meter menu and completed keyboard answers.
- locations, mixed-grid — Mixed filtered to locations, then Tab and arrow navigation.
- unplaced, place, targets — five new, four errors and two left out, Resin tumbler missing a location, available targets.
- ready, counts — after selecting Resin Annex, with the counts scrolled into view.
- batch, past — confirmation and reopened report. Six new, two left out and three errors out of eleven.
- Meter-detail, PM-detail, Total-detail — omitted rows and reasons, separately and together.
- errors — three asset errors.
- register, audit — three added assets and six additions in the audit trail.
- legacy — .xls refusal.
- header, yard, long-grid, header-result — selecting row 3, the Yard sheet, keyboard navigation after scrolling long.csv to row 127, then 401 new locations in preview only.
- technician, supervisor — Manage without Import. Each role received role_refused (403) on read, preview and run.

## Recovery

- two-new (390 px) — two new assets after placing Blue Press.
- competing-batch — another window created Blue Press.
- replacement-preview (390 px) — 409 preview_changed. The batch list stayed identical.
- confirmed (390 px) — second confirmation returned 201. Blue Press unchanged and West Fan new.

## Failures and retries

Earlier code head 0ed9e9c7249d9d95d31df48e414eca576575d850 moves an unchanged button rule to clear a CSS warning. These new 1280 px captures use this head. Chromium network interception simulated failures against a fresh local site.

- read-timeout — the browser reports that it could not read yard.csv.
- one-refusal — archive.xls is refused by name while yard.csv remains available.
- preview-timeout, preview-recovered — the preview failed, then Try again used the same choices.
- import-timeout — confirmation failed before sending. No batch existed.
- lost-reply — the server returned 201 but the browser connection was reset before delivery.
- retry — all three attempts used the same ID. The second 201 returned the saved batch. Only one batch existed.
- named-preview — the server identified west.csv in a two-file set, with the identifying column from Import 1.

## Staged with undo

[Fresh import and undo checks on 82b78ce12](staged/README.md)
