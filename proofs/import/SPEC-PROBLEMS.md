# Import & Export Spec Problems (`specs/hum-v1.md`, 2026-12-02)

Every ambiguity or contradiction below was discovered while proving issue #17. None was resolved silently; each is exposed via `ImportSpecPolicy` in `proofs/import/types.ts` and reproduced side-by-side in `proofs/import/import.test.ts`.

---

## SP-1: Partial commit vs. all-or-nothing on row errors — and multi-row entity reconciliation
- **Spec reference:** `specs/hum-v1.md` Acceptance Criteria (Import and export): *"CSV plus MaintainX and UpKeep imports with preview, error report and undo. Counts reconcile to the source file."*
- **Ambiguity:**
  1. When an import batch has invalid rows, the spec does not say whether the importer commits valid rows and skips errors (`partial_commit`) or blocks the entire batch until every error is fixed (`all_or_nothing`).
  2. MaintainX purchase order CSV exports repeat order-level header columns on every line-item row (`3` CSV rows -> `2` Purchase Orders). The spec does not define whether count reconciliation is at the **source-row level** (`sourceDataRows = created + updated + mergedIntoParent + skippedDuplicate + errored`) or entity level.
- **Minimal example:** `buildHumCsvDataset` has `23` source rows with `4` invalid rows (`LOC-BAD`, `AST-BAD`, `PM-BAD`, `WO-BAD`). Under `partial_commit`, `19` create and `4` error (`19 + 4 = 23`). Under `all_or_nothing`, `0` create and commit is blocked. In `buildMaintainXDataset`, `purchase_orders.csv` has `3` source rows -> `2` POs created + `1` line merged into `PO-2026-101` (`2 + 1 = 3`).
- **Owner decision needed:** Pick `partial_commit` vs. `all_or_nothing` (or user-selectable per import), and confirm source-row-level reconciliation (`created + updated + mergedIntoParent + skippedDuplicate + errored === sourceDataRows`).

---

## SP-2: Undo after post-import activity — and conflict with "never deleted" rules
- **Spec reference:** Acceptance Criteria (*"undo"*) vs. Asset rule 3 (*"Retired assets are read-only and never deleted"*), Work order rule 1 (*"A Cancelled work order is locked and kept, never deleted"*), and Audit rule 9 (*"every change... records who, when, and the value before and after"*).
- **Contradiction / Ambiguity:**
  1. If a technician creates a live work order or parts movement referencing an imported asset or part, and an admin then runs **Undo** on the import batch, the spec does not specify whether Undo **blocks** (`block_if_referenced`) or **hard-deletes** (`force_hard_delete`, which orphans the live work order).
  2. When an import batch contains `Retired` assets or `Cancelled` work orders, Undo either hard-deletes them (violating Asset rule 3 and WO rule 1) or preserves them with an audit tombstone (`preserve_tombstone_audit`, meaning Undo leaves `Retired`/`Cancelled` rows behind).
- **Minimal example:** Import `AST-1` (`In service`), `AST-5` (`Retired`), and `WO-3` (`Cancelled`). Create live `wo-live-999` on `AST-1`. Running Undo under `block_if_referenced` refuses Undo with 1 blocker and keeps `wo-live-999` intact; under `force_hard_delete`, `AST-1` is deleted and `wo-live-999.assetId` dangles. On an untouched batch, `preserve_tombstone_audit` leaves `AST-5` and `WO-3` tombstoned (2 kept), while `hard_delete` deletes both (0 kept).
- **Owner decision needed:** Confirm whether Undo is blocked once downstream records reference a batch, and whether Undo is an explicit exception to the "never deleted" rules for `Retired`/`Cancelled` records imported in that batch.

---

## SP-3: Re-import deduplication and MaintainX ambiguous parent names
- **Spec reference:** Acceptance Criteria (*"CSV plus MaintainX and UpKeep imports"*); MaintainX Asset Export documents `Parent` by name rather than Parent Asset ID.
- **Ambiguity:**
  1. Re-importing the same file or duplicate external IDs has no stated rule: `skip`, `update` (upsert), or `error`.
  2. In MaintainX exports, when two assets share the same name (e.g., two `"Transfer Pump"` assets in Mixing Bay and Filling Bay), a child referencing `Parent = "Transfer Pump"` is ambiguous. The spec does not state whether the child row should fail (`error`) or import unlinked at root with a warning (`import_unlinked_with_warning`).
- **Minimal example:** `MX-A3` (`Transfer Pump` in Mixing Bay) and `MX-A4` (`Transfer Pump` in Filling Bay) both exist; `MX-A5` (`Mechanical Seal Assembly`) has `Parent = "Transfer Pump"`. Under `error`, `MX-A5` fails with `AMBIGUOUS_PARENT_NAME`. Under `import_unlinked_with_warning`, `MX-A5` imports with `parentAssetId = null` and a reconciliation warning.
- **Owner decision needed:** Choose default duplicate external-ID policy (`skip` vs. `update` vs. `error`) and ambiguous MaintainX parent-name handling.

---

## SP-4: Imported PMs, historical closed work orders, and opening stock vs. V1 runtime invariants
- **Spec reference:** User Story 32 (*"import assets, PMs, parts and history"*), WO rule 11 (required Breakdown/Corrective close-out fields), Parts rule 9 (moving average cost ledger), PM rules 3–5.
- **Ambiguities:**
  1. **Imported PM initial state:** Should imported PM schedules land `paused_for_review` (so planners verify next due points before the scheduler fires work orders) or `active` immediately?
  2. **Historical closed work orders:** MaintainX/UpKeep closed Breakdown/Corrective work orders frequently lack structured `problem`, `cause`, `remedy`, or `time_worked`. Enforcing WO rule 11 (`strict_v1`) rejects `MX-WO1` and cascades failures to its child work order (`MX-WO2`) and linked part transaction (`MX-TX1`). Allowing historical records (`lenient_historical`) imports all 3 with a warning.
  3. **Opening stock valuation in the cost ledger:** Importing a part with `onHand = 12, unitCost = $14.50` without emitting an `opening_balance` movement (`bin_quantity_only`) creates `$786.00` of stock value with `$0` in receipts/opening movements, immediately breaking the parts cost ledger equation (`purchases = stockValue + charges + variance`).
- **Owner decision needed:** Confirm `paused_for_review` for imported PMs, `lenient_historical` for historical closed WOs, and `emit_opening_balance_movement` for imported stock quantities.

---

## SP-5: Full export & restore scope, non-empty target install, and restore audit trail
- **Spec reference:** Acceptance Criteria (*"Full export restores into a clean install where every record matches the original by identity, field values and links"*), AI rule 9 (*"Recordings are part of the full export"*), Audit rule 9 (*"audit trail... exportable"*).
- **Ambiguities:**
  1. **Non-empty target install:** The spec specifies restore "into a clean install", leaving undefined whether restoring into a non-empty install must hard-reject (`require_clean_install`) or overwrite (`overwrite_existing`).
  2. **Audit trail on restore:** Should restore preserve the original audit trail verbatim (`preserve_verbatim_only`, exact array equality) or also append a single `system.restore` audit entry (`preserve_plus_restore_event`)?
  3. **Binary blobs & deleted recordings:** Voice recordings (AI rule 9) can be active (binary payload + checksum) or admin-deleted / retention-expired (transcript kept, binary removed). Spec does not specify the archive format/checksum contract for binary attachments and deleted-recording tombstones.
- **Owner decision needed:** Confirm `require_clean_install`, `preserve_plus_restore_event` vs. `preserve_verbatim_only`, and whether full export bundles binary media with SHA-256 checksums plus deleted-recording tombstones.
