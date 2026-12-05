# Text audit: pre-registered ablation

Written and pushed before any run started. The results must not change this file.

## Question

Which part of the agent-facing text in this repo earns its context window? The repo has no skills and no cursor rules, so the only text that agents load is `AGENTS.md`. `specs/`, `GLOSSARY.md` and `DESIGN.md` are the product contract, not agent instructions. They are in every condition, and no result can delete them.

## Conditions

`AGENTS.md` at `main` (`f3391a9`) and at the replay base (`44cb4da`) are byte-identical (57,198 bytes). One script (`variants.py`, in the evidence folder) derives each condition by section filter:

| Condition | `AGENTS.md` | Bytes |
| --- | --- | --- |
| A, full | The file as it is | 57,198 |
| B, domain only | A without `Commands`, `Map`, `Deploy`, `Keeping this file true` | 28,429 |
| C, minimal root | Title, `Start here`, the pre-PR check line, `Boundaries` | 2,191 |

Every other byte of every tree is the same.

## Task

Replay issue #255 ("Use record wording and site time for audit values") from its base `44cb4da`. The real fix is `932912b` (#256). The prompt is the issue text, worded as a user would type it.

## Runs

- 3 conditions × 3 replicates = 9 runs. Each run is a fresh agent on Opus 5.5, medium effort (the coding seat in the pstack model sheet), with no subagents.
- Each run works in its own directory with a neutral name. The directory holds an archive of `44cb4da` with the condition's `AGENTS.md` and one commit, with no remote and no git history. GitHub access is turned off. A `CLAUDE.md` that holds only `@AGENTS.md` loads the file. It is the same in every run. User-level instructions are not loaded.
- The transcripts record every file each run opened.

## Score (0 to 20 per run)

- Automated probe, 10 points. A hidden test is copied in after the run. It checks meaning, not exact labels. P1 (2): an asset-type field addition reads Yes/No, never true/false, with the empty state for an absent old value. P2 (2): the conflict resolution is in words in the site trail and the record's Activity. P3 (2): the settlement time is on the site's clock, never ISO. P4 (1): the resolver is shown by name, never a UUID, also after an undo. P5 (1): a UUID-shaped corrected value stays literal. P6 (1): the Conflicts and review CSV carries the same words. P7 (1): `pnpm lint`, `pnpm typecheck` and the run's own `audit.test.ts` pass. Calibration: base `44cb4da` scores 1, the real fix scores 10.
- Blinded judge, 10 points. One read-only judge from another vendor scores all 9 diffs in one pass. The diffs carry shuffled labels, with no branch names, SHAs or notes. The rubric: does the change do what the issue asks (3); does it keep the stored facts, role scoping and redaction (2); are its tests behavioural and do they cover the stress case (2); does it fit the code that exists (shared helpers such as `siteClock`, the one audit projection, no duplicated formatting) (2); is the scope confined to the issue (1).

## Prune rule

Medians are taken over the 3 replicates of each condition.

1. Start from C, the smallest set.
2. Keep B instead only if median(B) ≥ median(C) + 2.
3. Keep A instead of the set kept so far only if median(A) ≥ median(that set) + 2.
4. Delete from `AGENTS.md` every section that is not in the kept set. A rule that a check can enforce becomes the check first, and then its prose goes.
5. Contract docs (`specs/`, `GLOSSARY.md`, `DESIGN.md`) are reported, never deleted. Proposed cuts go to the product lead (specs) and the design lead (`DESIGN.md`).

A run that crashes or times out scores 0 and is not rerun.

## Limits

One task tests the server audit code. The result says what text helps on a task like it. It does not prove what helps on phone UI or migration work.
