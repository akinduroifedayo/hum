# M6.5 architecture decision note

Use **B, Claude Opus 5.6**, as the base for the [architecture proposal](m6-5-architecture.md). All three candidates favored PostgreSQL and an outbound plant service. No candidate dropped out of the revised panel.

I initially preferred A for its coverage of Hum's existing commands. A fresh Opus 5.6 judge preferred B. The deciding case was a correction that splits a stop. A's aliases handle merges, but a single stored outage cannot tell which half owns an existing repair. B's evidence model preserves the original trigger. The proposal derives durations and persists only the references needed for decisions.

Scores below are initial assessments out of five, with mine first and the judge's second.

| Criterion | A, GPT-6.3 Astra | B, Claude Opus 5.6 | C, Gemini 4 Neon |
|---|---|---|---|
| Ownership and code fit | 5 / 3 | 4 / 4 | 3 / 2 |
| Offline correctness and access | 4 / 3 | 3 / 4 | 3 / 2 |
| Downtime and response identity | 4 / 4 | 4 / 3 | 3 / 2 |
| Reporting and parity | 5 / 4 | 4 / 4 | 3 / 2 |
| Delivery and proof | 4 / 3 | 5 / 4 | 3 / 3 |

- **From A**, keep the legacy job path, independent rights on replay, response claims and aliases, existing-demand transfer, scoped ranking, estimate revisions and repeat lookback. Check labour permissions separately from report sharing.
- **From B**, keep pure derivation, evidence-bound rulings, separate trial storage, versioned calendars, explicit coverage and rollback gates. The first draft paired a restart with only one start. Review showed that a late second account could then extend the outage. The revision ends the continuous interruption while retaining each account. A legacy adapter preserves evidence that the one-open constraint cannot represent.
- **From C**, use the module map, explicit grant boundary and sync-model review. Reject duplicated stop fields with unclear authority and a nullable headline that hides the difference between missing and restricted data.

**Verification.** Checked local links, existing server module names and the assignment of all 38 numbered checks to delivery slices. A standalone arithmetic exercise reproduced the Friday union, the five-minute disagreement, separate later stops and reversed arrival order. It also checked 87.5% availability, 50 runtime hours per failure and 60 minutes to restore. These checks cover the design examples only. No Hum runtime, protocol, performance or device tests ran.
