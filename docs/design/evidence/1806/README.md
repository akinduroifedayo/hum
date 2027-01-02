# Request intake review evidence (#1806)

The baseline is published main at `da6910bd8e2a50ef7e1c5a87b3b489e4891b0725`. Web captures use Chromium at 1440 × 1050 in light mode. Both use the same disposable PostgreSQL 16.16 fixture and Planner account, and show the same Sent request and surrounding queue. Elapsed times differ. The reviewed server was started with the existing `reviewOutsideWrites` option scoped to the fixture site in a local launcher. The shipped entry point keeps its default. The fixture uses the self-hosted AI-off default with no provider configured.

| Before | After · pending approval | Manual, AI off |
| --- | --- | --- |
| [Baseline](Before.png) | [Proposal and unselected urgency](After-preview.png) | [Manual form with empty urgency](Manual-AI-off.png) |

## Live browser and API

- An Admin granted the synthetic Intake Proof Robot request creation and triage. On the baseline, create operation `2f36d008-fcf6-4402-9ff5-9027779f3377` immediately sent request `419ea5e0-6233-4168-b850-c257cc5315f0` under its grant.
- On the opted-in site, incompatible operation `0e5e9fac-5872-477e-acb8-28e1e386ae0a` got HTTP 406 before writing a receipt or changing the Sent request. A compatible client retried approval with operation `d6e14924-6210-48d6-956e-061e96077948`. Both sends returned HTTP 202 and proposal `117a2d30-e53c-474e-a596-6d18a38c27ad` for request `72a7501c-0a6e-4d7e-8d53-81af24267bc8`.
- In Request triage, Confirm was disabled with all urgency options unselected, despite the agent suggesting High. The Planner picked Normal and confirmed. PostgreSQL readback identified the Planner as decider and recorded the request as Approved with one Normal, Priority 3 work order, WO-0005. Its ID is the proposal ID.
- In the manual form for the other request, the Planner opened Approve into work order, saw no selected urgency, picked Low, and approved with HTTP 200. PostgreSQL recorded WO-0006, Low, Priority 4, ID `8b771797-4592-4e40-96f2-646adb7ea981`.

## Automated checks

- With `DATABASE_URL` pointing to the disposable PostgreSQL instance, `node --test --test-concurrency=3 apps/server/test/{requests-from-keys-1475,request-triage,agent-records-575,agent-policy,mcp}.test.ts` passed 91 tests. It covers pre-opt-in direct grants, one opted-in site alongside a V1 site, concurrent and repeated calls, request creation and all three triage decisions, rejection and Undo, cross-site and role refusals, and human urgency and priority confirmation.
- Operation IDs from that run: MCP create `99dfd6af-9fc7-4f97-abf9-c99f15aebbea`, REST approve `97fdb6f9-c7c5-4738-996c-ed5c83ac3ef7`, MCP merge `99598946-647d-42c7-8232-53ab694395a3` and MCP reject `73e7b422-06fe-46ec-a261-d3f10ff84fd1`.
- `pnpm lint`, `pnpm typecheck` and `pnpm --filter @hum/web build` passed. `node scripts/api-docs.mjs` regenerated both reference artifacts. `node .agents/skills/verify-sync-model/scripts/check.mjs --touches origin/main` reported no covered files.
- Design references are the merged *Request Triage*, *Inbox and requests to decide* and *Outside agents: proposals and agent settings* sections, the shipped on-record review card and #1882. The triage section names Paper boards 147-01 through 147-24. This run used the merged design and shipped components, and did not open Paper.

## Open evidence

Chromium covers the on-record proposal, urgency selection, confirmation and manual approval. Live merge, reject and revision interactions, independent visual review, narrow and dark mode, 200% zoom and a recording are outstanding. Merge, reject, revision and role behavior have automated coverage. iOS needs Xcode and a simulator or device. This Linux runner also lacked the Android SDK and adb and had no KVM device. Native request proposal and manual triage journeys, accessibility tree and focus evidence, and screen-reader proof remain open.
