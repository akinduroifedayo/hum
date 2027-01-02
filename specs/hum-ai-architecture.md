# Hum AI technical architecture and technology selection

**Proposed for review · 1 January 2027.** Targets the [AI product specification](hum-ai.md) and [gap audit](hum-ai-gap-audit.md). Implementation baseline [2d8ee72b](https://github.com/akinduroifedayo/hum/tree/2d8ee72bb59405c08c25e7e2019fa57518803218). This design does not authorize runtime dependencies, paid evaluations or changes to existing customer grants.

## Decision

The [Arena review](hum-ai-arena.md) records the alternatives and independent scores.

**Build Hum before selecting models.** The first deliverable is a provider-independent gateway contract, a compatibility adapter for existing installations and offline tests of provider substitution. No vendor account, API key, model choice or third-party AI SDK is required to develop and test this foundation. Live quality, privacy, reliability and economics remain separate qualification steps before a route can serve customers.

Keep authority inside Hum. Use one TypeScript application with a request path for interactive work and a durable worker for investigations, interviews after upload and proactive analysis. Both use the same domain services, gateway and PostgreSQL database. Start the worker with the server for small installations. Allow a separate process from the same build for Cloud or heavy workloads. Database claims coordinate concurrent workers.

The main design choice is who owns a running task. A provider-hosted agent could retain the conversation and select tools with less initial application code. Hum would still need to reconstruct what each reader may see after a role change, pause an investigation on restore and support local inference. Choose Hum-owned state and bounded model calls. This costs us checkpointing, retry and cancellation logic. It keeps the same behavior across providers and lets us replay a failure without their services.

A separate AI service would isolate heavy work but duplicate identity, deployment and release coordination today. Revisit it if worker isolation and concurrency limits cannot protect interactive latency. Keep heavy inference outside the request process.

## Technology choices

| Need | Proposed choice | Reason and condition for change |
| --- | --- | --- |
| Web and phones | Existing React, Expo and shared session contracts | Keep native controls for confirmation, recording and offline work. No generated workspaces. |
| Interactive API | Hono JSON commands and [server-sent events](https://hono.dev/docs/helpers/streaming) on web. Cursor-based JSON polling on phones first | One ordered event format. Adopt native streaming after reconnect, battery and accessibility tests. |
| Durable execution | Existing Node worker conventions and PostgreSQL [row claims](https://www.postgresql.org/docs/current/sql-select.html) | Reuse existing deployment. Reassess a workflow engine if replay, timers or workload isolation become unmanageable. No Redis prerequisite. |
| Operational facts | Existing typed services, SQL, report definitions and permissions | Metrics, status, readiness, inventory and approvals retain one owner. No model-written SQL. |
| Knowledge | PostgreSQL relationships, exact identifiers and [full-text search](https://www.postgresql.org/docs/current/textsearch.html) | Evaluate [pgvector](https://github.com/pgvector/pgvector) only against missed paraphrases and multilingual cases. No separate graph or vector store initially. |
| Documents and media | Existing PDF.js page extraction for approved technical documents and existing media storage | Keep page and image references. Evaluate OCR for scans and handwriting separately. Do not expand restricted library uses without approval. |
| Model transport | Hum-owned contracts and server-side protocol adapters behind the existing gateway | Start with the existing HTTP transport. Consider a transport-compatible SDK inside an adapter later. Disable automatic tool execution and unaccounted retries. |
| Models | Defer selection by workload. The [candidate list](hum-ai.md#provider-and-cost-comparison) is for later evaluation. | No hardcoded production default. Keep the import benchmark paused. |
| Self-hosting | Preserve the current local endpoint. Test [llama.cpp](https://github.com/ggml-org/llama.cpp) as an optional external inference server | Qualify model weights, licenses, languages, hardware and tool behavior separately. A missing capability stays unavailable on a local-only site. |
| Voice and images | Separate transcription, speech synthesis, image and document capabilities behind the gateway | Select by field noise, accents, transcription fidelity, image accuracy, privacy and cost. No mandatory audio vendor. |
| External tools | Existing MCP server for outside clients. Internal calls use domain services directly | Avoid a second network hop or authority path. Preserve person-only operations. |
| Evaluation | Existing node:test and PostgreSQL fixtures first. Compare [Promptfoo](https://github.com/promptfoo/promptfoo) as a development-only runner | Hum owns labels, replay cases and deterministic scorers. Adopt a runner only if it simplifies cross-model comparison. |

These are engineering selections for the proof. Existing dependencies stay within their approved scopes. No production model, new package, database extension or hosted service is approved by this document.

## Ownership and call boundaries

```text
Web · iOS · Android                 Scheduled events and watches
         |                                      |
   Session and scope                     Authorized run owner
         +-------------------+------------------+
                             |
                   Hum task coordinator
                   /         |          \
     Read and simulate   Model gateway   Draft a proposal
            |                |                  |
     Domain services    Approved adapters   Human review
            |                                   |
            +---------- Domain commands --------+
                             |
                  Audit and outcome checks
```

The model has no database credentials, grant keys or confirmation tool. Its output can request a permitted read, simulation or draft. Only an authenticated human action can advance an AI proposal into the existing approval and execution path.

| Owner | Proposed contract | Durable state |
| --- | --- | --- |
| Shared session package | Task, evidence, progress, proposal and refusal formats for both clients | No provider secrets or independent authority |
| Server coordinator | Start, resume, cancel and inspect a run. Bound steps and route work | Thread, membership, turns, run, steps, ordered events and checkpoints |
| Domain modules | Read, calculate, simulate and prepare typed changes using current permissions | Existing records, rules, versions and approvals |
| Evidence service | Resolve references and verify claim support for the current viewer | Source IDs, revisions, page or field anchors, scope and coverage |
| Gateway | Resolve a workload route, project allowed input, reserve budget, call, validate and account | Versioned policy, protected credentials, receipts and usage |
| Proposal service | Group existing domain proposals, collect decisions and report results | Plan revision, dependencies, confirmations and per-item receipts |
| Knowledge service | Review, publish, supersede and withdraw confirmed knowledge | Interview sources, claims, scope, provenance and outcome links |

Use additive numbered migrations. These are logical records, not a requirement for a table per noun. Keep private conversations, keys and raw model traffic out of general sync. Any new synced table must follow the registry, site index and offline access rules.

### Tool and evidence contracts

Each manual operation gets a stable identifier, input validator, permitted roles and fields, supported client paths, effects, evidence shape, offline behavior and tests. Enforce the existing domain authorization at call time. A registry entry describes the action and cannot grant access. Start with backlog queries, parts holds, repair history, cost breakdowns, PM evidence and schedule simulation.

```text
Scope = actor + permitted sites + source + record selection + period + timezone
        + measure definition + filters + as-of time + policy revision
Evidence = site + record ID + revision + field or page + observed time + units
Result = supported(value, evidence, coverage) | ambiguous(options)
       | insufficient(missing) | denied | stale | unavailable | invalid
PlanItem = operation + target version + proposed difference + evidence
           + dependencies + required approvals + idempotency key
```

Extend `ROUTE_RULES` in permissions.ts and the classifications in agent-policy.ts with operation metadata. CI must find a corresponding read, simulation, proposal or person-only control for each route, MCP tool and client-only action. Compare each platform's manual inventory with the conversation tests. A person-only operation opens its trusted control. Keep secrets and authorization inputs out of model context.

Mint opaque evidence and figure handles per run. Reject foreign, expired and invented handles. Resolve figures through domain queries when rendering text, tables, charts and speech. Check the underlying claim separately. A valid ID alone proves nothing about an interpretation.

Derive identity from the session or authorized background owner. Never accept model-supplied authority. Keep the requested scope and resolved record set distinct. Recheck membership, fields, account, settings and purpose at retrieval, before transmission, after response and before display or application. If access changes, invalidate affected turns and derived totals. Recompute for the reader or withhold the whole dependent result. A shared thread never shares the author's permissions.

For "Which of those waited for parts?", resolve "those" to the prior authorized set. Query hold intervals for that set and period. Return matching jobs, missing coverage and links. Preserve exclusions through a chart or draft. If history cannot support the restriction, ask before widening it. Store resolved scope and evidence references alongside the turn. A summary of the conversation cannot replace them.

### Four kinds of processing

1. Use exact calculations and deterministic policy whenever sufficient. Required alerts and safety checks never depend on a model.
2. For a bounded judgment, send named questions and minimal context. Normalize predicate, choice, score and optional image region. Preserve distributions and distinguish abstention, refusal, timeout and invalid output. Calibrate per workload, model and language. A score can prioritize review but cannot establish a fact.
3. Use generation for wording, translation, extraction and draft fields. Require source references for claims and validate output against the feature contract. Render trusted figures locally.
4. For investigation, a reasoning model proposes the next bounded step. Hum validates it, runs authorized tools, checks contradictory evidence and stops at the objective, budget, cancellation or need for human input. Record actions, sources and conclusions, without private model reasoning.

The four paths share one gateway and can run independently. Do not pay for four model calls per question. Validate comparable quantities, units, dates and negations before semantic review. An interval of 60 days citing 30 fails even if two models agree. Reject malformed weekly placements distinctly from a valid empty result. Explain rejected rows before offering a partial plan.

## Provider substitution contract

Separate three decisions. A feature declares the operation it needs. Site policy selects an approved model profile. A registered server adapter translates that operation to the provider protocol. Neither a screen nor a maintenance service branches on a provider name.

| Change | Required work |
| --- | --- |
| Change models on an existing endpoint | Qualify the model for the workload and activate a new profile revision. |
| Add a provider that implements a supported protocol | Configure an approved endpoint, secret reference, model and limits. Verify protocol compatibility and disclosure before enabling it. |
| Add a new API protocol | Implement and register one reviewed server adapter with fixtures for authentication, serialization, response parsing, usage and failures. No feature or client changes for existing capabilities. |
| Add a genuinely new capability | Version the affected Hum contract and add consumer tests. Do not pass opaque vendor options through feature code. |

### Interface

Use a discriminated request and result per operation. Start with decision and structured generation. Add other operations as consumers arrive. A model can support any tested subset.

| Operation | Hum supplies | Hum receives |
| --- | --- | --- |
| Decide | Projected evidence, named questions, allowed choices and scoring rubric | Answers keyed by question with optional distributions and explicit abstentions |
| Generate | Messages, evidence handles, output schema and permitted tool descriptions | Validated data, text or proposed tool arguments. Only Hum runs tools. |
| Transcribe and speak | Approved audio or text, language and media limits | Transcript with available timestamps or audio with a declared format |
| Analyze images | Approved image bytes, region constraints and field schema | Field candidates and optional normalized regions |
| Embed | Authorized chunks and index version | Vectors tagged with model revision and dimensions. Rebuild a separate index before changing embedding spaces. |

A versioned workload definition owns the input projection, evidence requirements, allowed tools, output validator, rubric, thresholds, limits and test cases. Keep scores separate from the rule that uses them. Missing probabilities stay unknown. Model abstention, insufficient evidence and gateway budget exhaustion have separate outcomes. Never infer a negative answer from any of them.

A server-side profile binds a protocol ID, endpoint, secret reference, model revision, supported operations, input formats, limits and qualified workloads. Resolve effective capabilities by intersecting adapter support, tested model behavior and current policy. A model that returns JSON does not automatically qualify for calibrated decisions. Check streaming, tool requests, image input and schema support separately.

The gateway owns deadlines, cancellation, retry policy, authorization, data projection, budget and receipts. It passes only projected inputs to the adapter. Bind transport to the approved destination and credential. Register trusted code at build time. Never execute code supplied through site settings. Keep prompts, schemas, conversation state, tool definitions and evidence IDs under Hum control. Treat provider conversation IDs as optional short-lived optimizations.

Normalize outcomes into success, insufficient evidence, unsupported capability, refusal, invalid response, timeout, cancellation, throttling and unavailable. Denial and stale policy stop before dispatch. Validate the exact set of question IDs, allowed labels, probability ranges and response shape. Distinguish unreported usage from zero. Reject malformed or incomplete results before any downstream action. Never pass raw provider errors or partial tool arguments to a client.

### Migration and switching

Wrap the current `{feature, data}` endpoint as a compatibility protocol. Preserve its payload and existing response readers. Inventory all 16 gateway send sites at the pinned baseline, including optional close-out dispatch. Move one feature at a time behind a typed operation with golden request and response fixtures. Keep feature-specific validation, authorization and disclosure outside vendor code. No dual sending of customer inputs.

Pin a run to its approved routing policy revision, including its ordered fallback choices. Only after a confirmed pre-send connection failure or explicit rejection for capacity with confirmed non-processing, recheck eligibility and disclosure for the next approved destination, reproject minimal inputs, reserve a fresh attempt and show the switch in the activity record. Never route around a refusal, invalid evidence, revoked authority, shutdown or local-only restriction. Treat timeout after initiation, broken streams and lost receipts as uncertain delivery. Never automatically resend those inputs to another destination. Count the reservation and require explicit retry after explaining duplicate processing and cost risk. Import matching and Import Ask stay single-destination until each permitted destination is included in the reviewed disclosure. Without a qualified alternative, stop and keep progress. New runs use the activated revision. If a prior route loses permission, stop pending sends, withhold late results and require a fresh authorized run. Never move an unfinished conversation to another destination without rechecking the allowed context and disclosure. Rollback selects a previous still-qualified revision for future runs only.

### First acceptance test

Run identical invented triage and PM evidence cases against two deliberately different in-memory APIs. One returns named JSON answers. The other streams indexed events using different field names and errors. Select the adapter through configuration alone. Assert equivalent normalized results, citations, policy outcomes and proposal previews for semantically equivalent fixtures. Keep operational writes at zero. Test unsupported modalities, broken streams, swapped IDs, absent usage, cancellation, expired access, local-only restrictions and invalid output. Assert zero transport calls when blocked before dispatch. Replay the existing endpoint independently to catch migration regressions.

This test proves interchangeability at the interface. It cannot establish that two real models reach the same judgment. Later, replay held-out cases against each actual model and approve only the workloads it passes.

## Architect decision record

### Two shapes for the provider boundary

**A. One request per operation.** Put `encode(task, model): Request` and `decode(response): Candidate` in each protocol module. The gateway can inspect every byte and this fits the current JSON endpoint. Upload followed by inference, or a submitted job that needs polling, would push protocol-specific sequencing into the gateway.

**B. One bounded operation per adapter invocation. Choose this.** Give the protocol module a restricted exchange function. It can sequence wire requests and assemble streamed replies. Hum owns the enclosing investigation, all tool calls and every actual send. A simple adapter can still use two pure codecs internally. This adds an exchange budget and a cancellation contract. It avoids teaching every workload how a provider delivers its result.

The following sketch covers the first two operations. Types describe the boundary after input projection. Runtime parsers still check untrusted data.

```ts
type Part = {
  category: string
  trust: "hum" | "record" | "external"
  handle: string
  content: string | Uint8Array
}
type Question = { id: string, choices: readonly string[], rubric: string }
type Tasks = {
  decide: { parts: readonly Part[], questions: readonly Question[] }
  generate: { parts: readonly Part[], schemaId: string, tools: readonly string[] }
}
type Replies = {
  decide: readonly {
    id: string
    choice: string | null
    probabilities: Readonly<Record<string, number>> | null
    evidence: readonly string[]
  }[]
  generate: { kind: "draft", value: unknown }
          | { kind: "read" | "simulate", tool: string, args: unknown }
          | { kind: "clarify", question: string }
}
type Kind = keyof Tasks
type WireRequest = {
  route: "upload" | "invoke" | "poll"
  body: Uint8Array
}
type Exchange = (request: WireRequest) => Promise<{
  status: number
  chunks: AsyncIterable<Uint8Array>
}>
type Candidate<K extends Kind> =
  | { state: "ok", reply: Replies[K] }
  | { state: "abstain" | "refused" | "invalid" | "unavailable" }
interface Protocol<K extends Kind> {
  kind: K
  capabilities: readonly ("stream" | "tools" | "images" | "regions")[]
  run(task: Tasks[K], model: string, exchange: Exchange,
      signal: AbortSignal): Promise<Candidate<K>>
}
type Result<K extends Kind> =
  | { state: "verified", reply: Replies[K], rejectedRows: readonly number[] }
  | { state: "abstain" | "refused" | "invalid" | "unavailable" | "disabled"
           | "unsupported" | "insufficient" | "denied" | "stale" | "timeout"
           | "cancelled" | "throttled" | "budget_exceeded" }
interface Gateway {
  execute<K extends Kind>(stepId: string, kind: K, input: Tasks[K]): Promise<Result<K>>
}
```

Bind the gateway to a verified actor or job owner at construction. Resolve workload, authorized inputs and model from the step. A caller cannot select a destination by changing a part or a tool name. Validate the exact projected bytes against each protocol's allowed encoding, including attachment references. Reject unknown fields and opaque payloads. Exchange resolves a fixed route, supplies authentication, rejects redirects and constrains request count, bytes, time and spend. Parse usage per exchange in the gateway with a protocol-specific reader, including final stream events. Missing usage consumes the reservation. A provider job identifier is scoped to that attempt. Never follow a returned URL.

Keep adapters in reviewed server code. Forbid direct networking, environment access and domain imports with dependency tests. This is a code ownership boundary, not a sandbox for third-party plugins. An SDK that cannot use the controlled transport is ineligible. Gateway failures terminate the invocation even if an adapter catches an error. Release no partial tool call. Validate tool arguments, evidence and domain semantics before use. A verified draft remains a proposal.

### Modules and durable ownership

Paths below are proposed relative to apps/server/src unless marked existing. Register implementations at the existing app.ts composition point and inject the clock, transport and repositories for tests.

| Module | Entry points and responsibility |
| --- | --- |
| ai.ts (existing) and ai/protocols/ | Keep the legacy send facade. Bind execute to the current principal. Register protocol implementations by protocol and kind. |
| ai/workloads.ts and ai/exchange.ts | Define projection, qualification and validation by workload revision. Dispatch only through the protected exchange. |
| ai/operations.ts and ai/evidence.ts | Resolve authorized operations, issue result handles and recheck support for the reader. Existing domain modules own calculation and writes. |
| ai/runs.ts | Start, claim, advance, resume or cancel. Reuse one step function for interactive requests and workers. |
| ai/plans.ts and agent-proposals.ts (existing proposal service) | Preview and confirm an exact revision, then finalize via the existing domain path. |
| ai/knowledge.ts and ai/initiative.ts | Publish and withdraw reviewed claims. Deduplicate event candidates and apply contact policy before delivery. |
| packages/session and clients | Share public result and review formats. Render progress and open trusted actions. Keep protocol types server-only. |

| Proposed PostgreSQL records | Constraint and recovery rule |
| --- | --- |
| Run and step | Unique run by install epoch, site, actor and client request ID. Store request digest. Unique step by run and ordinal. Fence commits by lease generation and live epoch. |
| Attempt and exchange | Unique attempt by step and attempt number, exchange by attempt and sequence. Commit the reservation before initiating I/O. Count uncertain sends even after worker death. |
| Turn, evidence and event | Bind turns to thread membership and immutable scope revisions. Key evidence by run and handle, events by run and sequence. Replay checks current access. |
| Plan item and receipt | Bind human approval to plan revision, exact item set, differences and dependencies. One receipt per stable effect ID across retries. No receipt for a pending Undo. |
| Claim and source | Record claim revision, scope, source links and withdrawal status. Keep recordings separate. Invalidate downstream retrieval and advice on withdrawal. |
| Profile and binding | The server operator versions profiles. Each site selects one active binding per workload and data class, containing an ordered list of approved profile revisions. Store credential references separately. |

Before adding private tables, specify full-export visibility and deletion periods per record type. Keep conversation, interview and knowledge bodies out of audit snapshots. Audit identifiers, revisions and actions. Apply the existing close-out recording and export rules separately. On withdrawal purge derived search content and block replay from prior turns. Require explicit retention decisions before recording interviews.

### Dispatch and failure tests

The [current send path](https://github.com/akinduroifedayo/hum/blob/2d8ee72bb59405c08c25e7e2019fa57518803218/apps/server/src/ai.ts#L668-L748) held the site transaction until the headers came. Since #1800 it holds it only until the whole request has left, so a silent provider can’t keep an Admin’s switch-off waiting, and it checks the settings again once the answer is in. Guarded sender roles are released after fetch starts. A check followed by an unlocked send would introduce a revocation race.

1. Reserve cost and persist an attempt. In a separate short transaction lock the site and relevant roles, verify lease, epoch, active session or job authority, policy, disclosure, source versions and remaining limits. Start the protected request under those locks. Return a non-thenable holder for the response promise so the transaction can finish before headers, as `send` does (`late-ai-gateway-1800.test.ts`).
2. Treat initiation as the disclosure boundary. Later revocation cannot recall bytes. Cancel in-flight work where possible, discard late output and forbid further exchanges. Race revocation before initiation, during streaming, between upload and invoke, and before replay. Assert zero sends when revocation wins the lock. After initiation allow only the already-started exchange and no disclosure of its answer.
3. Kill the worker immediately after initiation. Keep the original reservation charged. A retry requires a fresh attempt and fresh checks under the same logical step. Reject stale worker commits. Repeat during Undo and after a committed domain write. Verify one effect and one receipt.
4. Test both offline protocols on **both** triage decisions and PM generation. Exercise a streamed read suggestion, reordered answer IDs, contradictory dates, truncated streams, missing usage, a forged citation and instructions inside attachments. Also test a decision-only profile refusing generation before transport. Replay the existing envelope separately.

## Provider policy and deployment

The [current gateway](https://github.com/akinduroifedayo/hum/blob/2d8ee72bb59405c08c25e7e2019fa57518803218/apps/server/src/ai.ts#L364) resolves one destination at a time. Preserve its feature flags, disclosure checks and existing feature JSON protocol. Add a versioned mapping from site, feature, workload and data category to an ordered list of approved profiles and models. A company restriction wins over site choices. Existing installs retain their current destination for known contracts. New workloads start disabled until configured and qualified.

Keep the single site setting during the proof. Before enabling multiple destinations per site, add a numbered migration for separate profiles, secret references and workload bindings. Map existing settings to one compatibility profile with unchanged permissions. Limit each disclosure to its actual destination, terms and categories. Keep secret material redacted and outside sync. Require a new disclosure before changing those terms.

Before a call, validate nested data, including free text, attachments, comments and embedded JSON. Display actual categories, destination and retention terms. A changed destination invalidates the old disclosure. Keep import matching separately opt-in. Check no-training terms independently of retention. A local-only policy covers search, embeddings, audio, evaluation and telemetry too. Disable external research there unless policy explicitly changes. Never silently fall back to a remote service.

Reserve a bounded cost against site and company budgets atomically before dispatch. Set a timeout, step and token limit. Reconcile actual usage by attempt, including retries and downstream calls. If delivery or usage is uncertain, count the full reservation against the cap until reconciled. A retry needs a new reservation. Prevent concurrent jobs spending the same allowance. Provider failure returns a typed status and preserves manual work. Record redacted run ID, model and policy versions, evidence references, latency, usage, validation outcome and disposition. Exclude payloads, keys, signed links and raw transcripts from logs.

## Long-running work and reconnects

Accept a client request ID and return a durable run ID. Use a unique key per actor, site and request. Reject reuse with a different payload. For event work, deduplicate by originating event, policy revision and purpose. Queue only references and insert the work in the originating transaction or derive it from committed events.

- A worker claims a due step in a short transaction with a lease and increasing attempt number. Use row locking with SKIP LOCKED for the queue only. Release the queue connection before dispatch. Preserve the separate gateway authorization lock through request initiation. A stale attempt cannot publish results after lease loss.
- Persist output and the next step together. Retry transient failures with bounded backoff. Do not retry refusal, revoked permission or invalid input as transient errors. A crash after dispatch can incur a duplicate provider charge. Use provider idempotency where available and account for uncertainty.
- Pause for missing evidence, a budget limit or review. Cancellation stops future calls and discards late results. Resume only after rechecking access and source revisions. Distinguish completed, partial, failed and cancelled outcomes.
- Publish ordered, resumable progress events with an opaque cursor. Stream progress before validation and release factual results only after checks. On disconnect, reauthorize and fetch later events or a fresh snapshot. Clear restricted client state on site or account switch.
- Restore under a fresh sync epoch. Disable outbound jobs, grants and credential-dependent routes pending review. Never replay old notifications or pending AI changes into a restored installation. Explicitly classify each new record for export, retention, redaction and restore before enabling persistence.

Use the existing [interval claim pattern](https://github.com/akinduroifedayo/hum/blob/2d8ee72bb59405c08c25e7e2019fa57518803218/apps/server/src/pm-interval-look.ts#L166) as a reference. Keep general investigations separate from PM scheduling. Bound concurrent work by site and workload so batch analysis cannot starve interactive requests.

## Retrieval, interviews and embedded assistance

Resolve exact IDs, aliases and approved revisions first. Filter by access before ranking or limiting. Use relational joins for operational facts and full-text search for notes and manual passages. Keep the top three repair examples separate from full-history counts. Index page, language, source revision and record permissions. Invalidate derived entries on revision, withdrawal or access loss. Never use a search index as the authority for a number or a grant.

External research goes through a separate read-only retrieval tool with allowed destinations and minimum disclosed terms. Classify internal records, manufacturer sources, external claims and hypotheses separately. Treat documents and tool output as untrusted data. A retrieved instruction cannot expand scope, authorize another destination or trigger execution. Approved safety content uses a direct, verbatim rendering path. No generated safety instructions or permit decisions.

Approved procedures stay on the trusted document path. Disclosed technical manual pages may contain incidental safety text. Exclude generated safety steps from drafts and reject ambiguous output. Preserve publisher, date and applicability for external evidence. Checkpoint competing explanations, unanswered questions and the editable plan so the user can redirect an investigation.

An interview starts with consent, purpose, audience and recording retention. Save a private, resumable account separately from proposed claims. A participant reviews the wording. An authorized reviewer confirms the scope before publication. An entry references sources, exceptions, language, reviewer, applicable asset or site, superseded claims and review date. An observation can trigger investigation without becoming an established fact. Withdrawals invalidate future retrieval and flag dependent advice. Never train models on customer data.

Keep recordings independently permissioned. Resume interviews in the participant's chosen language, preserve corrections and conflicting accounts, and honor refusal. A correction stays private to its original scope until reviewed for broader use. Record the expected benefit, baseline and review date of a confirmed change. Compare later outcomes with that baseline and flag missing coverage or confounders before suggesting revisions.

Voice and photos use existing offline capture and sync. Only verified uploads trigger authorized inference. Preserve original words and separate translated drafts. Compare field versions on return and preserve intervening edits. Keep Complete available offline under existing rules. Block Closed while required confirmation is outstanding. Retain manual entry, cached evidence dates and clear unavailable states. Voice dictation alone cannot authorize a change.

Proactive analysis starts from deterministic candidate events or periodic comparisons. Rank optional findings by relevance, novelty and urgency. Group related evidence, honor dismissals, shifts, quiet hours and user preferences. Begin silently. V1 notification rule 13 still limits delivery to existing events and enabled rules. Any new channel or outreach requires explicit policy work. Evaluate operating conditions and crew coverage only. Omit employee comparison tools and refuse requests that reconstruct individual performance.

Set a starting watermark after import or restore so historical events cannot create a flood of alerts. Exclude person filters from analytical model tools, including MCP work-movement projections. Keep assignment lookup for authorized operational tasks separate. Test repeated requests, small groups and differences between overlapping sets that could reconstruct individual performance.

## Confirmation and outside agents

Reuse agent-proposals.ts for supported dry runs, base versions, retry results and delayed finalization after Undo. Keep other domain approvals intact. A confirmed deterministic automation may run its exact conditions and actions after its 30-day preview. Any model-selected runtime value, target or action requires fresh human confirmation. Add a plan that groups exact domain proposals and records their dependencies. Simulations use read-only domain calculations. A batch confirmation covers an enumerated revision and only items within the person's authority. Collect additional approvals where required. Recheck roles, source versions, stock, readiness and locked periods inside the write transaction. Invalidate changed items and their dependents.

Commit interdependent changes together when they share a transaction. For independent groups, store a receipt for each applied item in the same transaction. Resume from receipts after failure. Report pending and blocked work. Never claim all changes succeeded after a partial result. Require a new reviewed proposal for compensating changes. Separate outbound delivery from database writes and deduplicate it.

The [existing grant branch](https://github.com/akinduroifedayo/hum/blob/2d8ee72bb59405c08c25e7e2019fa57518803218/apps/server/src/agent-proposals.ts#L2305) can write eligible non-text fields under grants. The separate comment path at agent-proposals.ts line 3974 also permits posting and editing under a grant. Inventory all 29 write-allowed routes, including immediate comment withdrawal outside the eight grant checks (agent-proposals.ts at 4017), and preview affected grants locally. Default external AI and ambiguous callers to proposals. Do not trust a caller's claim that it is deterministic. Treat all legacy keys as uncertain during migration. A site Admin must verify the fixed operation, scope, allowed fields and deterministic source using a dedicated restricted credential and server-enforced constraints. Revoke that status on changes to the credential, scope, source or rules. If the source cannot be verified, require a proposal. Preserve the V1 notice period before changing existing responses. A general write key cannot reliably establish who chose its arguments. If origin cannot be enforced, require confirmation. Reconcile earlier V1 rules and publish a migration plan before changing grants.

## Proofs that determine the final stack

| Proof | Compare | Pass condition |
| --- | --- | --- |
| Existing defects and authority | Pinned audit probes against candidate behavior | Contradictory intervals and invalid weeks fail distinctly. No AI write bypasses review, including retry and MCP. |
| Retrieval and parity | SQL and full-text search against optional hybrid retrieval | Preserve scope and exact totals through unseen follow-ups. Measure evidence recall, ranking, latency and operating cost on the same labeled set. Add vectors only for repeatable material benefit. |
| Provider substitution | Existing protocol plus two incompatible offline test adapters | Switch by profile alone. Preserve disclosure, validation, cancellation, usage accounting, replay and tool limits. |
| Decision quality | Rules and ordinary generation against Jev and OpenAI Decisions | Score triage, unresolved work, interview candidates, optional interruptions and claim support independently. Measure calibration, misses, coverage, language, review burden and cost per useful result. Keep simpler methods where they win. |
| Durable runs | Kill or duplicate workers before dispatch, after response and during confirmation | No duplicate operational effects, stale output, unbounded spend or lost approved work. Recover a verifiable status. |
| Field and privacy | Web, iOS and Android with offline, delayed, revoked and local-only access | No data crosses scope, no lost edits, no unauthorized egress. Preserve close-out timing and manual completion. |
| Organizational learning | Compare advice before confirmation, after publication and after withdrawal | Only confirmed, permitted knowledge affects shared advice. Verify provenance, correction, expiry and no employee assessment. |

Run invented offline fixtures and recorded test doubles first. Live comparisons need separate authorization and an explicit spending ceiling. Apply the product spec's proposed quality targets to held-out cases with denominators, error analysis and repeat runs. Measure time to first useful verified answer, full completion time, queue delay and total cost per completed task. No latency, price or accuracy winner is assumed.

### Recommended build order

Use the [roadmap](hum-ai-roadmap.md#delivery-order) as the single sequence. Resolve AI-0 safeguards before expanding dispatch. Begin with the scoped backlog and parts follow-up, a PM claim against a manual and a schedule simulation with contested stock to exercise the shared modules.

**Rollback.** Switch off new dispatch per feature, cancel outstanding leases and preserve proposal, receipt and audit history. Retain validated local queries and prior feature contracts where they still comply with policy. Never restore a confirmation bypass. Do not remove durable records as part of rollback.

## Implementation rules from the four rounds

Follow the [approved register](hum-ai.md#approved-decisions-by-round) and [release roadmap](hum-ai-roadmap.md). Keep eight logical modules inside the application. Operations owns the catalog. Proposals owns review and receipts. The gateway owns provider exchanges. Evidence owns revision and reader checks. Context owns selections and exclusions. Investigations owns bounded progress. Knowledge owns reviewed claims. Decisions and evaluation owns comparison methods and qualification. Domain modules retain calculations, support checks, thresholds and consequences.

The TypeScript sketch describes the internal protocol seam. Feature callers supply the workload and authorized record context. Keep schema IDs, tool lists, provider errors and transport sequencing inside Hum’s implementation. A verified response still requires domain support checks. Test through the same interface used by callers.

Keep the offline AI queue separate from ordinary edits. Store the owning account, site, request ID, source versions, expiry and visible status. Resume after upload under current authority. Clear results on identity changes, evict transient failures, validate returned IDs and recheck each reader independently of shared generation. Never cache a failure as an empty answer. Share recovery mechanisms only where job lifecycles agree.

Use committed events and a delivery policy separately from investigation logic. Record trigger, objective, area initiative ceiling and limits. A watch can reopen an investigation after material change. A finding may prepare a reviewed plan without authorization to contact anyone. Default to Balanced within site limits. New delivery events remain subject to V1 reconciliation.

Keep five memory purposes with independent policy and retention. Store original accounts apart from individually reviewable claims and outcome evidence. Reuse a derived result only for compatible authority, inputs, revisions, configuration and context. Invalidate on withdrawal or change. Keep document structure and technical identifiers through translation and retrieval.

Administration must preview data and cost impact, support scoped shutdown and show qualification by workload, language and version. Reserve budgets at company, site and workload levels. Prioritize active field assistance over optional research by default. Isolate silent evaluation from production effects. An automatic suspension blocks affected work until the cause is resolved and the route requalifies.
