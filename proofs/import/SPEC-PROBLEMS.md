# Spec Problems in Import, Export and Restore Rules (`specs/hum-v1.md`)

**Remaining spec problems: none.**

- **SP-1 through SP-5:** Resolved by Ife and merged into `specs/hum-v1.md` in PR #45 ("Import, export and restore rules", rules 1–8).
- **SP-6 (Rule 2 + Rule 3):** Resolved in PR #46. Undo now transitively retains any same-batch record linked from a `Retired` asset or `Cancelled` work order (parent, location, asset, PM), marked undone and hidden from everyday lists (`0` broken links on subsequent export and restore), and re-import brings undone-kept records back instead of skipping them. Verified by passing tests in `proofs/import/import.test.ts`.
