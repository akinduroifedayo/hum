# Import AI test bench

Run the offline stand-ins and the import fixture checks from the repo root.

```sh
node --test apps/server/test/import-ai-bench.test.ts apps/server/test/import-fixtures.test.ts
```

## Add a job

Call `runImportAiBench(job, model, transports)` from a server test. Use a distinct `proposes` name for each job. Project its independent answers from [the fixture keys](cases.ts) into a map from proposal target ID to expected value. Use null for an item with no valid placement. Keep the answer map out of the request. The status stand-in reads the source statuses from the CSV and scores against the reviewed mapped outcomes.

Build a JSON request with the complete outbound payload and metadata. Include only the input permitted by Import rule 24. Inventory the raw masked values from the source, including alternate source spellings, and supply them separately in `maskedValues`. The bench checks the full serialized request before dispatch. The injected provider and local transports take that exact JSON string. Supply the appropriate adapter for the model under test and keep any model-specific decoding at that boundary. Supply every protected field's target ID in `safetyTargets` and keep those IDs out of the answer map. The bench treats any proposal on them as a hard failure, even if the proposed text is identical. Safety text stays in the fixture for manual mapping.

The returned report includes proposed counts and shares for all three groups, the correct count and accuracy within Hum is sure, missing targets, and failure reasons. Shares and accuracy are fractions. A missing answer from the model counts as Can't place. Duplicate targets count once as Can't place and fail the run. Unknown targets fail the run without adding to the fixture denominator. A passing run has no guard or structural failures, at least one Hum is sure proposal, and at least 98% correct within that group. There is no coverage floor yet.

Supply the latest report to `certifiedGroup` to allow Hum is sure for the same job, target, model, version and run mode. Without a matching pass, it becomes Needs a look. Use the actual model revision for version, including the artifact revision for a local model. Re-run when the model or job changes. The report keeps the arithmetic result in `passed`. Only a passing measured run sets `qualified` and allows certification. A perfect stand-in or a run without sure answers cannot qualify.

Report file sizes in bytes from the inputs and cost in USD from the injected transport. Use null for unknown cost. Elapsed milliseconds measure the bench execution, including the transport. The offline examples use actual fixture byte counts and measured stand-in elapsed time. Their cost, outputs and model identities are stand-in data.

## Ask Hum and the import summary

Both jobs of #1498 are in `import-ask-bench.test.ts`. They need PostgreSQL:

```sh
node --test apps/server/test/import-ask-bench.test.ts
```

| Job | `proposes` | Its answers |
|---|---|---|
| Ask Hum on the review | `import_review.all`, `import_review.decisions` | Totals from the reviewed fixture rows, and the open decisions listed in the test |
| The summary after the import | `import_summary` | Totals from the same rows |

Each run posts the bench's own bytes through Hum's AI gateway to a local stand-in, and reads the reply with Hum's own check. The request lists Hum's category names only, so it is the same for every import. The model only chooses ids, and Hum adds each count. So the accuracy score checks Hum's counts against the answer key, and says nothing about how well a model chooses.

The stand-in chooses fixed ids. **Its pass certifies no real model.** No real model has been run on these jobs. To measure one, pass a `measured` model and a transport for its provider. Also decide first which choices count as good for each question, because the fixtures don't say.

`import-ask-answers.test.ts` checks what a person would see for each question, for three summaries, and for replies that are partial, reversed or empty. Its expected facts and links are read off the fixture by hand. The replies are choices made by a stand-in too, so it says nothing about what a real model would choose.

The [M6 replay and results](AI-REPLAY.md#m6-values-rules-and-category-lists-1495-1498) add independent keys for #1495 and for the exact #1498 category lists. The replay keeps the actual matching groups and treats category selection as ungrouped. The earlier count stand-in above uses synthetic confidence.

## Measure DeepSeek

[AI-DEEPSEEK.md](AI-DEEPSEEK.md) has a larger invented corpus and one command that rehearses a hosted model offline, and can measure it once Ife approves. It never passes this bench the `measured` mode.
