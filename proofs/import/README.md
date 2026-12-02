# Proof #17: Import that Reconciles & Full Export/Restore

Throwaway TypeScript proof for Hum V1 ticket **#17** (`specs/hum-v1.md`, approved 2026-12-02). Zero external dependencies (runs on Node 22+ native TypeScript).

## Repeatable test command

```bash
node --test proofs/import/import.test.ts
```

## What this proves

1. **Three source formats on invented sample data** (zero real employer/vendor data):
   - **Hum CSV** (`hum_csv`): multi-level locations/assets, parts with inline bins, PMs, work orders, part movements, plus intentional error rows.
   - **MaintainX-shaped** (`maintainx`): parent-by-name hierarchy (including ambiguous duplicate parent names), external thumbnail link warnings, part transactions, multi-line purchase orders with repeated order-level headers (grouped without double-counting), and work orders with parent links, recurrence, and pipe-delimited meter conditions.
   - **UpKeep-shaped** (`upkeep`): `Parent Asset ID` hierarchy, `Custom:*` asset fields, separate `parts.csv` + multi-line `inventory_lines.csv` join without duplicating parts, completion-based & meter PM definitions, and work orders.
2. **Preview, error report, reconciliation, and undo**:
   - `previewImport` is side-effect-free and produces a structured error report (file, row number, external ID, code, field, message), warnings, and per-file row accounting (`created + updated + mergedIntoParent + skippedDuplicate + errored === sourceDataRows`).
   - `undoImport` reverses created and updated records in reverse dependency order and enforces explicit policy for post-import references and immutable (`Retired`/`Cancelled`) records.
3. **Full export and clean-install restore**:
   - `exportFullBackup` emits a canonical SHA-256-verified bundle covering sites, locations, assets, parts, stock bins, PMs, work orders, part movements, purchase orders, voice recordings (with per-blob SHA-256 and deleted-recording tombstones), audit trail, and import batches.
   - `restoreFullBackup` + `verifyRestoreParity` verify exact record-by-record parity by **identity, field values, and referential links** (not only counts), and reject tampered bundles.
4. **Spec problems surfaced (5)**:
   - See [SPEC-PROBLEMS.md](./SPEC-PROBLEMS.md) and the side-by-side contrast tests in `import.test.ts` (`SP-1` through `SP-5`).
