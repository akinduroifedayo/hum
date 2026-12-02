# Remaining Spec Edge Case in Import, Export and Restore Rules (`specs/hum-v1.md` after PR #45)

All 5 spec problems from the initial proof (SP-1 through SP-5) were decided by Ife and merged into `specs/hum-v1.md` in PR #45 ("Import, export and restore rules", rules 1–8). All `ImportSpecPolicy` toggles have been removed from `proofs/import/`, which now implements the 8 written rules directly.

While verifying the written rules directly, **1 remaining edge case** surfaced in Rule 2 (and its interaction with Rule 3), reproduced in `proofs/import/import.test.ts` (`SP-6`):

---

## SP-6: Rule 2 — Retaining undone `Retired` assets / `Cancelled` work orders while deleting their batch-created parents leaves dangling links (and blocks re-import under Rule 3)

- **Rules:**
  - Import rule 2: *"Undo removes everything a batch created, as long as nothing made since depends on it. If something does, undo is blocked and shows what depends on it. Undo never hard-deletes a Retired asset or a Cancelled work order; those stay, marked as undone."*
  - Import rule 3: *"Re-importing a file skips records already imported, matched by their ID in the source system, and reports them as skipped."*
- **Minimal example:** Import Batch B1 creates `LOC-2` (`Packaging Hall`), `LOC-3` (`Line 1`), `AST-1` (`Case Packer 1`, `In service`), `AST-5` (`Legacy Shrink Tunnel`, `Retired`, in `LOC-2`), `PM-1`, and `WO-3` (`Cancelled`, on `AST-1`, `LOC-3`, `PM-1`). Nothing is created after B1. Admin runs **Undo** on B1.
- **Bad result under literal wording:**
  1. `LOC-2`, `LOC-3`, `AST-1`, and `PM-1` are deleted, while `AST-5` (`Retired`, `markedUndone = true`) and `WO-3` (`Cancelled`, `markedUndone = true`) stay.
  2. `AST-5.locationId` now points to deleted `LOC-2`, and `WO-3.assetId` / `WO-3.locationId` / `WO-3.pmId` point to deleted `AST-1` / `LOC-3` / `PM-1` (**4 broken referential links** on subsequent Full Export -> Restore).
  3. Re-importing the fixed CSV under Rule 3 matches the retained `externalId`s (`AST-5`, `WO-3`) and skips both, leaving them permanently stuck as `markedUndone = true`.
- **Clean options for owner decision:**
  - **Option A (keep referenced parents undone):** When Undo retains a `Retired` asset or `Cancelled` WO, also retain (marked undone) its referenced parent location/asset/PM from the same batch, and exclude undone-marked records from Rule 3 re-import skip matching.
  - **Option B (detach & snapshot parent labels):** When marking a retained `Retired`/`Cancelled` record as undone, snapshot the deleted parent names onto its undo audit/metadata and null out its live foreign keys; exclude undone-marked records from Rule 3 re-import skip matching.
- **Repro test:** `proofs/import/import.test.ts` — `SP-6`.
