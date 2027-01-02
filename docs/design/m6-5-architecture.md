# Hum M6.5 architecture proposal

[Launch 1 specification](../../specs/hum-m6-5.md) at `ad7a86482` governs behavior. The names and signatures below are proposed. The first deliverable is a manual stop that survives offline replay and appears once in Reports without a job.

## Keep the accounts and derive the outage

A crew can report 08:00–09:30 and another 08:30–10:00. Both reports belong in history. The equipment lost two hours. If the crews disagree about type, all two hours stay unknown until adjudicated. A supervisor can later split the interruption by confirming a running interval.

A shared editable outage makes reads cheap, but every late correction then has to redistribute links and actions. Instead, PostgreSQL owns source records, links, rulings and action receipts. A pure calculation extends [intervalsOf](../../packages/session/src/report-reliability.ts) to produce outages. Persist only rebuildable machine spans for read efficiency. No second reporting store or new dashboard.

| Area | Existing entry points | Proposed owner |
|---|---|---|
| A. Reports and PM | server `report-runs.ts`, `report-reliability.ts`, `pm-compliance.ts` | Server resolves access and scope. Session measure functions produce all six summaries and evidence references. |
| B. Equipment | `close-out.ts`, `meters.ts`, `asset-downtime.ts` | Job owns repair answers. Findings and resolutions reference their original evidence. |
| C. Planning | `request-suggestions.ts`, `part-reservation-store.ts`, `schedule.ts` | Existing commands own changes. Suggestions have no write authority. |
| D. Assistance | `similar-fixes.ts`, report runs | One ranking policy for SQL and saved phone history. Ask consumes authorized results. |
| E. Accounting | `work-order-time.ts`, `report-parts.ts`, `report-cost.ts` | Job history owns estimates. Movements and postings own quantities and spend. |
| F. Connections | New `apps/plant` and server `machine-ingest.ts` | Plant reads and forwards. Server validates, stores and authorizes effects. Session derives intervals. |

## Stop capture and replay

[Migration 0032](../../packages/db/migrations/0032_asset_downtime.sql) requires a fixed job link and one open row per asset. [Phone parsing](../../packages/session/src/asset-downtime.ts) requires that job too. Keep those constraints on legacy rows only. At cutover, read each pre-existing row and its audit revisions as one baseline account. Record the cutover revision so later projections never change that baseline. From then on, all clients append immutable `stop_observation` events for both assigned and independent entry. A separate `stop_link` references evidence and a permitted job. Linking adds no duration. A public scan still opens a request.

Shipped in #1734 ([migration 0258](../../packages/db/migrations/0258_stop_without_work_order.sql)): `asset_downtime.work_order_id` is optional, with `planned` and `start_uncertain` beside it. `stop_observation` keeps only a second person's account of a stop Hum already holds, so #1698 can reconcile it. The link stays on the stop's row, and its history is the audit trail. A client says it can read a report's stop with no work order with `X-Hum-Stop-Shapes: no_work_order`. Without that, [the server](../../apps/server/src/stop-shapes.ts) keeps the stop and its time but sends "No work order to open" as its work order, and leaves out that a start is unsure. Hum keeps runs and snapshots whole and changes only the answer.

Shipped in #1736 ([migration 0262](../../packages/db/migrations/0262_stop_classification.sql)): `stop_reason`, `failed` and `component` sit beside `planned` on `asset_downtime` and `stop_observation`, each its own answer. `answered` holds one stamp per answer: who, when, from what `source`, and whether a Supervisor corrected it. The database writes the person, so no client can name another. `person` is the only source now; #1743 adds its own to the check and writes through the same columns. Whoever may record or restart a stop gives an answer that is still open (`downtime_classify`), and only a Supervisor changes one, with a reason. A second account fills what is open on the stop and otherwise stays on its own row. An answer belongs to the report it was given under ([migration 0277](../../packages/db/migrations/0277_stop_answer_reports.sql)): `stop_answer` keeps each one there, add-only, and what a stop shows comes from its own answers and those of the reports filed with it. A report that becomes a stop of its own takes its answers along, and the other stop goes back to what it says without them. A correction stays where it was made. `GET /api/sites/:siteId/stop-impact` counts affected assets and confirmed failures apart, and never adds one machine's time to another's. It judges each interruption whole, from every stop that overlaps, and only then cuts its time to the report's dates, so the dates never change a verdict. Stops outside them that had a part in it are in `outside_period`.

Each stop holds at most one current correction of `failed`, its ruling. Each accepted correction records the stop version in `failed_correction_version` ([migration 0279](../../packages/db/migrations/0279_stop_correction_version.sql)). The audit entry for that version gives the ruling its reason and revision even when the phone repeats a timestamp. A retry keeps the original receipt. Within one interruption, a ruling settles the ordinary answers Hum had received by then, on any stop or account, and a contradicting one received after it counts again. Two rulings on different stops that disagree are a dispute, in whatever order they arrived: two Supervisors can each have been offline. Hum never picks one. The dispute ends when the rulings agree, or when one was made with the other in view. To prove that, `downtime_correct` carries `evidence`: the ID of each answer that was in view, with the `failed_revision` Hum showed for it ([migration 0278](../../packages/db/migrations/0278_stop_rulings.sql), `failed_evidence`). Under the asset lock, Hum checks that each is in the same interruption and still at that revision, and otherwise refuses with `downtime_changed`. Such a ruling settles only what it names, as it was then. So a changed or new answer, or one that a split or a corrected time brings in, opens the dispute again. A correction without `evidence`, as every one from before and from today's clients, counts as made without the others in view. `failed_ruling` shows each ruling with its person, time and reason, `failed_settled_by` the stop whose ruling settled an answer, and `failed_verdict` what the interruption comes to.

### Accept evidence before projecting legacy state

Use one server transaction per command. Lock the site and asset, validate actor, site, asset, time and payload, and recheck the applicable assignment or independent grant. Only an authorized link operation can attach a job. A site recorder can reference a visible stop without reading the job. Do not expose legacy job fields through that projection.

For queued legacy writes, intercept both direct sync and [on-the-spot starts](../../apps/server/src/sync.ts) before the one-open insert, shared-row shortcut or already-restarted refusal. Normalize the incoming command before choosing a storage path.

- Record every accepted action as evidence, including two people reporting the same end. Only a retry of the same command collapses. Project compatible changes onto the job row with a reference to the command. Exclude these mirrored revisions from the evidence reader. A second open start or a different end still gets an observation and receipt even if the row cannot represent it. Machine transitions can end the outage without changing the job row.
- Store the original start ID and the shared row ID returned to the phone as aliases of the source account. Index both directions within site, actor and device. Populate from retained start receipts for pre-cutover shares. Before pull the phone sends the original ID. After pull it may send the shared ID. Resolve both against the original job before checking assignment. Never confer rights to the shared job. A visible row can also be targeted under independent recording rights. If several authorized origins match, preserve the event for review without choosing one. Missing history never grants access.
- Commit evidence, aliases, projection and receipt together. Resolve later commands even after the projected row closes. Never rely on a refused payload as the source of history.
- Deduplicate by site, origin and command UUID. Return the original outcome on identical replay and reject changed payloads under that key. Retain effective and receipt times, asset, actor and source references. Validate buffered references again before applying them. Never use a guessed ID to bypass access checks.

### Represent what the observer actually saw

```ts
type Boundary = "transition" | "witness" | "unspecified"
type Observation =
  | { kind: "start", id: Id, at: Instant, onset: Boundary, claim: Claim }
  | { kind: "restart", id: Id, at: Instant, start: EvidenceRef | null, end: Boundary }
  | { kind: "interval", id: Id, from: Instant, to: Instant,
      onset: Boundary, end: Boundary, claim: Claim }
type Claim = {
  classification: "planned" | "unplanned" | "unknown"
  failed: "yes" | "no" | "unknown"
  reason: PickRef | null
  component: ComponentRef | null
}
type Segment = {
  from: Instant, to: Instant | null, evidence: EvidenceRef[]
  support: "single" | "agreed" | "disputed" | "gap"
  conflicts: ("time" | "classification" | "failure" | "cause")[]
}
deriveOutages(accounts: Account[], spans: MachineSpan[], rulings: Ruling[], asOf: Instant): Outage[]
```

A transition asserts a change at that instant. A witness supplies a lower bound on observed duration, such as “already stopped at 08:05”. Unspecified preserves legacy uncertainty. For a restart, transition means “saw it restart”. Witness means “already running by this time”. A running sighting bounds recovery without extending an earlier confirmed restart or inventing an exact end. If no transition is known, show the uncertain span since the last stopped observation and withhold precise recovery. An interval ending in a stopped sighting supplies only stopped coverage.

Normalize all untyped legacy starts and ends as unspecified, whether projected, shared or diverted. Treat a supplied legacy interval as recorded coverage. Two overlapping accounts can have different extents without asserting competing transitions. Use their union for recorded time. Different submitted ends against the same start remain a conflict. Two people reporting an identical end contribute two sources and one recovery. A legacy end can bound an otherwise open duplicate of that interruption. Never use arrival order to assign boundary meaning. Machine spans distinguish validated transitions, sampled state and coverage gaps.

1. Rebuild from effective time, using stable IDs for ordering ties and marking conflicting simultaneous states disputed. Keep an unknown referenced start pending until validated. Reject an end before its referenced start. An offline restart with no visible start can use a null reference. Match it only to a unique compatible interruption on that asset, otherwise show it as unresolved. No unmatched end invents duration.
2. Separate the account from the interruption. Group stopped evidence on the same asset across overlapping time without an intervening confirmed restart. A confirmed restart ends the entire continuous interruption at its effective time, including any earlier start delivered later. Leave source accounts intact. An open start supplies no contrary evidence after that restart. Rebuild on either arrival order. Two 08:00 starts and one 09:00 restart yield 60 minutes and one recovery at noon. An 08:30 second start and 10:00 restart after an 08:00 start yield two hours at 13:00. A fresh 14:00 start remains separate.
3. Compare explicit conflicting ends for the same interruption before treating either as settled. For 09:00 versus 10:00, mark the intervening hour disputed and withhold definitive recovery. A positive stopped observation spanning a running claim also requires review. A confirmed running interval separates genuine stops. A gap supplies no transition. Never extend a disputed interval as confirmed downtime to the report clock.
4. Split half-open intervals at evidence, coverage and ruling boundaries before clipping. Two asserted starts at 08:00 and 08:05 ending at 09:00 give five disputed minutes and 55 agreed (check 33). A first sighting at 08:05 instead leaves five single-source minutes. Apply conflicting classifications to the entire interruption independently of timing support. Friday's 08:00–09:30 and 08:30–10:00 partial accounts give 120 unknown minutes. Unknown alone creates no conflict.
5. Append a `stop_ruling` with range, evidence revisions, supervisor, reason, time and verdict. A whole-outage classification ruling covers the union, including single-source edges. A narrower ruling resolves only its range. Reopen affected conflicts on new contradictory evidence. Preserve both accounts, owner or Unassigned, and disputes after restart. Withhold only conclusions the conflict affects.

Update mobile pending starts, prompts and server sync together. Ship the versioned, permission-filtered read projection and queued-write adapter before activation. Drain old queues through the adapter. Require an upgrade for clients unable to represent a diverted start or disputed timeline before allowing normal sync or live reports. Keep valid pending commands through upgrade. Show offline data as of its last refresh.

## One decision to create work

A fault can require a response without any outage. Keep action identity independent of calculated times. Store a durable condition ID anchored to the triggering source event or finding. Map repeat deliveries and equivalent signals to it under a site and asset transaction lock. Require the same condition and continuous episode or explicit evidence link. A shared job or overlapping time alone is insufficient.

```ts
claimResponse(tx: ActorTx, trigger: TriggerRef, intent: AuthorizedIntent): Promise<Existing | Created | Review>
```

Resolve aliases, check matching open repairs, then insert a unique response claim and the authorized effect in one transaction. Use the same operation for manual finding links, machine rules and inspection automation. Retry by command ID. A duplicate returns the existing result. Queue notifications transactionally. Recovery ends the alert condition only.

On merge, retain old references as aliases. If both already created work, preserve both and flag review. On split, the response follows its trigger. Leave ambiguous links for review. Neither a split nor historical replay creates retrospective work. A genuinely new live recurrence receives a fresh ID. Keep alerts as default. Requests and explicitly enabled orders require M6 permissions, approvals and limits. The general M6 automation engine was not found at this revision. Verify its integration before enabling those actions.

## Read-only plant connection

MQTT and OPC UA subscriptions feed a bounded durable queue on the plant network. The service initiates outbound HTTPS to Cloud or self-hosted Hum. Direct HTTPS senders use the same endpoint. Expose no controller write operation.

```ts
subscribe(signals: SignalRef[], emit: (event: ObservationInput) => void): Promise<Unsubscribe>
ingestBatch(tx: ActorTx, source: Connection, events: ObservationInput[]): Promise<Receipt[]>
interpret(mapping: MappingVersion, events: AcceptedEvent[], until: Instant): MachineSpan[]
```

- Authenticate each batch and recheck site, asset, live grant and mapping version. Meter rights convey no stop rights. Store token hashes, redact secrets and keep credentials and telemetry out of phone sync. Reject wrong-site or invalid writes per event. Deduplicate by connection and event ID. Reject changed payloads under reused IDs.
- Preserve source and receipt times, raw value, unit, quality and mapping. Separate state, fault, runtime, cycles and condition. Quarantine suspect readings and resets. Only validated sustained states create transitions, dated from first observation. A five-second spike fails a 30-second threshold.
- Track health independently of signal changes. Show last good value, cadence, rejects, reconnects and gaps. Replay in source order from the last acknowledgement. Mark queue overflow explicitly. Recompute from the prior trustworthy state through the next stable boundary. Reconnection alone proves no restart.
- Use separate trial storage for previews and the sample machine. Run the same interpreter with no live effect writer. Show discarded inputs and predicted actions. Require explicit activation and a separate action grant. Restore with connections disabled.

### Separate counters from condition readings

Use one typed intake for machine, inspection and manual readings. Dispatch by signal meaning before calling [meterCheck](../../packages/session/src/meter-forecast.ts). A cumulative series belongs to one site, meter and physical counter generation. A condition series carries its unit, threshold version and measurement time.

- **Hours and cycles.** Store immutable samples. Serialize changes per series. On late insertion or correction, replay in source order from the preceding trusted checkpoint through all dependent successors. Recheck decreases, elapsed-time limits and existing rate rules against the revised history. Conflicting samples at one instant require review. Recompute automatic flags, then fold saved human decisions by reading ID and revision before evaluating dependent points. Preserve a confirmation when its basis still holds (inserting 102 between 100 and 104 leaves a later confirmed 192 intact). If new evidence contradicts that basis, retain the decision and flag the affected span for review. Publish validity and coverage atomically. Keep raw evidence. For 100, 116, 110 in time order, either delivery order flags the drop to 110. Inserting 100 between 08:00 at 100 and noon at 104 leaves four hours gained in two hours, also suspect.
- **Resets.** Quarantine affected deltas and withhold measured reliability until resolved. Add a versioned, authorized historical reset decision at the actual boundary with old and new values and audit reason. The current latest-reading guard cannot represent this. Replay each reset as two ordered boundary points at its effective time. Validate the preceding sample against old_final, then new_start against its successor, including rate limits. A late 112 before an old_final of 105 invalidates that boundary even if the net change stays positive. Exclude the affected span and withhold MTBF until resolved. Split generations only at validated resets. Never infer a reset from a decrease alone.
- **Effects.** Historical replay writes derived history only. Separate the existing PM settlement call from persistence. Only a newly accepted live reading may schedule settlement, once per original reading and effect. Recheck current validity and episode status before dispatch. Retain action receipts across replay and flag existing actions affected by corrections for review.
- **Condition values.** Store gauges such as vibration separately from cumulative meter rows. Reuse site, recording and audit checks. Apply unit, quality and applicable range checks without the cumulative decrease rule or PM counter settlement. A valid high value is confirmed evidence of an abnormal condition. Only a normal reading recorded by an authorized person for the same asset and signal, explicitly linked to the finding, resolves its recheck. Use the captured threshold version. A connection grant never qualifies, even for an otherwise valid linked sample. Evaluate by effective time after repair completion. A stale or unrelated normal sample cannot clear it. Replay 3 → 9 → 3 and 12.5 → 2.1 against thresholds that place only the middle or high reading out of range. Keep the original finding and the resolving sample.

## Reports share one answer

```ts
type Result<T> =
  | { state: "known", value: T, coverage: Coverage }
  | { state: "partial", subtotal: T, coverage: Coverage, missing: EvidenceRef[] }
  | { state: "withheld", why: "restricted" | "no_history" | "unknown_input" }
readAreas(tx: ActorTx, scope: ResolvedScope): Promise<AreaSummary[]>
readContributors(tx: ActorTx, scope: ResolvedScope, rank: Rank, page: Cursor): Promise<PageResult>
```

Resolve site, effective dates, partial day, comparison, filters and clock once per run. Use one consistent database snapshot. Default to 30 site days and the preceding matched period. Allow comparison off. Explicit links, pins and saved scopes override remembered choices. Preserve fixed or rolling intent. Label Now separately. Move unsupported site context outside filtered results and omit incompatible targets.

Authorize before aggregation, including `seeLabourCost` for protected labour figures. Report sharing alone is insufficient. Prevent inference through counts, ranks, changes, exports or missing lists. Reauthorize every drill-down and snapshot while preserving frozen values. Share measure definitions through `REPORT_MEASURES` with Home, exports and Ask. No AI calculation or silent widening.

Compute full matching totals before paging. Sort by measure then ID. Keep search, filters, order and return anchor on web and phones. Show contributors for one day, gaps for missing days and an empty state for no observations. Show 12 known hours from 3 of 17 jobs with 14 missing, never a percentage against a hidden or zero denominator.

| Summary | Unit of account and time rule |
|---|---|
| Work | Fold effective job events including device and original import times. Opening + new + returns − finishes − unfinished cancellations = closing. Repeat finishes count after returns. Sign-off adds nothing. Disclose missing openings. Keep locked commitments separate. |
| Equipment | Rank frequency and lost time independently. Count starts in period, label carry-in, clip duration, and attribute full recovery to restart. Keep legacy calendar-gap and all-stop measures and targets. |
| PM | Count each in-service asset once across active direct plans and route checkpoints. Keep exceptions uncovered with author and reason. Show inactive imports and paused plans. Score due cycles separately. |
| Labour | Group all six types by distinct worked-or-finished jobs and separately by period hours. Compare lifetime effort once at latest qualifying completion, excluding reopened jobs. Count each excluded job once. |
| Inventory | Clip each hold once before joining optional parts. Label shared holds. Separate current shortages from waits. Net compatible issues and returns by movement ID. |
| Cost | Count each signed posting once by posting date and currency. Reconcile category, asset and job type. Keep direct charges separate and disclose missing rates. |

Record the first effective start and the applicable estimate revision, including headcount and override. Resolve late starts against version history. Recompute if earlier evidence arrives. Preserve revisions. If history cannot establish the baseline, show unknown. Six planned, nine revised after start and ten worked means four over plan.

Version the site operating calendar and asset overrides, including exceptions and continuous service. Intersect merged stops with scheduled windows in site time using elapsed instants across daylight changes. Three hours stopped from 16:00 to 19:00 cost one scheduled hour on a 09:00 to 17:00 shift, giving 87.5% availability. Exclude maintenance windows once. Withhold percentages for missing, zero or incompletely covered schedules. Label manual coverage.

Count failure onsets only on the failed asset. An upstream failure can stop two machines without establishing two failures or summed line loss. Divide trustworthy runtime by confirmed failures over the same interval. Withhold the mean on resets, incomplete classification or zero failures. Show verified hours and counts. Average full completed failure durations by restoration period, with open cases separate.

## Crew and planner decisions

- On Breakdown and Corrective work, preserve component asset or list choice, recorded words, and named, Other with text, unknown or absent cause. A list choice creates no asset. Only unmatched breakdowns ask about a stop. Yes without rights leaves a pending action on an eligible machine until linked. Location-only answers never create one. No or unknown invents no time.
- Keep temporary fixes open until explicit affirmative completion of a linked, non-temporary repair or a reasoned supervisor resolution. Reopening removes only that completion's support. Preserve independent resolutions and rechecks. Late evidence waits for a supervisor (Ife, 2027-01-02): a temporary report, a no or an “unsure” puts an earlier yes in doubt at once until the last is dismissed, a late yes counts only once accepted, and accepting leaves the job's status, finish and finisher alone.
- Identify a finding by site, original confirmed meter or condition reading and applicable rule threshold, or checklist result and step limit. Preserve the condition at capture. Never match by job alone. Completion leaves an abnormal reading awaiting an authorized normal recheck. Another abnormal result keeps it open. Waiver or bypass through no-action requires Close authority, reason, person and time.
- Match visible staff requests before suggesting duplicates. Preserve submission, public and guest flows. For repairs, apply visibility and Complete or Closed eligibility before ranking. Prefer same-machine specific problem, then work type and recency before limiting to three. Preserve same-site fallback and label offline history. A 30-day lookback for a distinct matching breakdown adds context only. Reopening creates no repeat.
- [movePartReservation](../../apps/server/src/part-reservations.ts) rejects existing destinations. Add `fillShortage(allocation, sourceId, demandId, quantity)` under the stock lock. Bound by held and missing amounts, preserve both demands, and apply once per command. Check crew intervals, kit, permits and lockout again on confirmation. Separate uncertain matches. The planner selects the replacement. Keep the displaced job, reason, owner, known ETA and locked plan.

## Delivery gates

| Slice | Evidence required from the specification |
|---|---|
| 1. Scope and history | Checks 1–4, 19–20, 23–24. Establish Friday, estimate revisions, restricted reads and legacy baselines before new writers. |
| 2. Independent manual stops | 5–7, 15, 27, 33–34. Test both arrival orders, revoked rights, stale phones, splits and merges. Use recorded machine fixtures first. |
| 3. Repair, inspection and stock | 8–10, 14, 16–18, 21–22. Race existing demand and finding claims. Repeat automatic cases in slice 6. |
| 4. Reports, planning and assistance | 11–13, 25–26. Test 2,023 jobs, 243 P2 matches, accessible return navigation, AI off and restricted exports. Repeat repair ranking after import support. |
| 5. Calendars and connections | 28–32, 36–37. Replay the same fixture through real test MQTT, HTTPS and OPC UA endpoints on both installation types. Verify zero control writes and trial effects. |
| 6. Responses and reconciliation | 35, 38 and combined checks. Race manual and automated work, reconnect, backfill and restore. Repeat Friday on web, iPhone and Android with delayed sync. Measure routine local save with photo and voice against 30 seconds and zero extra prompts. |

Use new numbered migrations. Register only needed phone records in [SYNC_REGISTRY](../../packages/sync/src/registry.ts) with site and sync sequence indexes. Test two-device replay and compare each covered change with the sync model. Extend the model for changed modeled steps. Include audit, export, restore, API documentation and localized words with each slice. Disable new writers on rollback and retain evidence.

Obtain approval before new runtime dependencies or unsettled UI patterns. Measure supported versions, rates, retention and reconnect capacity before claiming support. Software fixtures establish no hardware certification.
