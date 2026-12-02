# Proof #17: Import that Reconciles & Full Export/Restore

Throwaway TypeScript proof for Hum V1 ticket **#17**, implementing all 8 written **"Import, export and restore rules"** in `specs/hum-v1.md` (PR #45 + PR #46) directly with zero policy toggles and zero external dependencies (Node 22+ native TypeScript).

## Repeatable test command

```bash
node --test proofs/import/import.test.ts
```

## What this proves

1. **Three source formats on invented sample data** (zero real employer/vendor data):
   - **Hum CSV** (`hum_csv`): multi-level locations/assets, parts with inline bins, PMs, work orders, part movements, plus intentional error rows.
   - **MaintainX-shaped** (`maintainx`): parent-by-name hierarchy (ambiguous duplicate parent names error per Rule 4), external thumbnail link warnings, part transactions, multi-line purchase orders reconciled by record per Rule 1, legacy `Done` work orders imported as `Closed` and marked imported per Rule 6.
   - **UpKeep-shaped** (`upkeep`): `Parent Asset ID` hierarchy, `Custom:*` asset fields, separate `parts.csv` + multi-line `inventory_lines.csv` join without duplicating parts, completion-based & meter PMs starting `paused_for_review` per Rule 5, legacy `Completed` work orders imported as `Closed` per Rule 6.
2. **Written rules 1–8 verified directly:**
   - Partial commit with every bad row and dependent row reported; record-level reconciliation (Rule 1).
   - Undo blocked when post-import records depend on the batch; `Retired` assets, `Cancelled` WOs, and all same-batch linked records kept marked undone and hidden from everyday lists with `0` broken links on export and restore (Rule 2, PR #46).
   - Re-import skips already-imported active records by source ID without changing their fields, and brings undone-kept records back instead of skipping them (Rule 3, PR #46).
   - Ambiguous parent names error; never imported unlinked (Rule 4).
   - Imported PMs start `paused_for_review` (Rule 5).
   - Legacy closed work orders import as `Closed` and marked imported without V1 close-out fields (Rule 6).
   - Opening stock booked as `opening_balance` movements at imported cost (Rule 7).
   - Full export restores only into a clean install, preserves audit trail verbatim + 1 `system.restore` entry, verifies SHA-256 checksums for photos and active voice recordings, and restores admin-deleted recordings as deleted (Rule 8).
3. **Remaining spec problems:** none (SP-1..SP-6 all resolved in PR #45 and PR #46; see [SPEC-PROBLEMS.md](./SPEC-PROBLEMS.md)).
