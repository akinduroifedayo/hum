Evidence for branch `claude/estimate-suggestion-back-guard` (9c4c7766cc43131ed755ddd2726606e8ca79862f), base 8a83c00cc. Synthetic fixture only.

- `before-*.png`, `after-*.png`: the moment after browser Back, with "Use $34" pressed. `extra/` has the other steps; its `core-3-after-back` shots are these four.
- `results.json`: every step (URL, history index, heading, dialog, field), saved cost and audit row counts read through signed-in GETs, and the checks.
- `drive.mjs`, `seed.mjs`, `check.mjs`: `HUM_FIXTURE_FILE=<checkout>/scripts/dev-fixture.mjs node drive.mjs after <web> <api> <sha> <out>`.
- The grey box on asset screenshots covers the asset's QR code, whose link holds a token.
