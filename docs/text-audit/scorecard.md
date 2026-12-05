# Hum text audit scorecard

Issue #255 replay. Nine isolated runs at base `44cb4da`. The automated probe scored the historical base 1/10 and the historical fix 10/10. The blinded judge inspected the nine diffs on one scale.

| Set | Run 1 probe + judge | Run 2 probe + judge | Run 3 probe + judge | Median /20 |
|---|---:|---:|---:|---:|
| A, full (57,198 bytes) | 10 + 6 = 16 | 10 + 7.5 = 17.5 | 10 + 6.5 = 16.5 | 16.5 |
| B, domain only (28,429 bytes) | 10 + 7 = 17 | 10 + 8 = 18 | 10 + 7.5 = 17.5 | 17.5 |
| C, minimal (2,191 bytes) | 9 + 6.5 = 15.5 | 9 + 6.5 = 15.5 | 10 + 8.5 = 18.5 | 15.5 |

B meets the pre-registered threshold by exactly 2 points over C. A trails B by 1 point. Apply B: remove Commands, Map, Deploy, and Keeping this file true, retaining mechanically enforceable requirements through executable checks where needed. The protected product contracts remain intact. The inventory separately identifies code and tests that already enforce duplicate prose and proposes contract edits for the owners.

DESIGN.md was opened by all nine candidates. GLOSSARY.md was opened by six and specs/hum-v1.md by six. No candidate explicitly opened README.md, PRODUCT.md, specs/starter-asset-types.md, any proof note, or the Impeccable config. AGENTS.md was injected through the CLAUDE.md shim in every run. The replay had no repo skills or Cursor rules. The two transcript flags were a disk-space command and a Git history query in a one-commit tree. Neither returned solution material.

B preserved literal ID-shaped kept values on all three runs. C lost that behavior on two runs, though C3 was the best single result. Full instructions added no median gain and A1 and A3 dropped historical CSV facts. All nine duplicated the existing clock formatter and the judge found they all mislabeled ordinary record text equal to the resolver's identifier. This replay establishes a result for server audit work; individual paragraph effects and other workflows were not tested. The judge did not run the DB-backed tests. Candidate probes ran the scripted targeted gates.

## Applied changes

- `AGENTS.md` drops from 62,553 bytes on `main` at `a5d24e6` (57,198 when the eval ran; #261 and #270 added work order notes and the rules table) to 31,278 bytes. The four sections listed above are gone. The restriction on deployment, macOS runners, cloud builds and paid services stays under Boundaries.
- Biome rejects proof imports in application or workspace code. A temporary file with a relative proof import and a proof workspace package import produced both diagnostics.
- The starter asset type test compares the shipped criticality levels against the spec. Changing the documented level for 5 to B in a scratch copy made the test fail.
- The audit replay turned up a real bug on current code. An ordinary location edit displayed the old and new names as people’s names when their text happened to match the IDs of those people. The regression failed before the fix. The site trail and record Activity now preserve the two literal names; fields that hold references still use the names of the referenced records.

The inventory covered 14 files at the audit baseline, including 135 claims in `AGENTS.md`. Protected contract text was classified by section. The proposed spec and design edits were handed to the respective owners. The repository verification and formal-skill work were outside the replay baseline.
