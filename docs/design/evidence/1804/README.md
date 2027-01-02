# Work-order proposal review evidence

Base `cb7b2a0e9d50c22149c18ad40df3a14ef581e7c3`. Cloud ran Node 24.22.3, pnpm 10.33.0, Chromium and scratch PostgreSQL 16.16. The review fixture used the service's existing `reviewOutsideWrites` option in a scratch checkout. Its launcher recorded tracked diff `c5c10c6302afe23518dbc5017241804c20343bc95f4b16d49fcb08daadfac995`. The delivery build defaults to the legacy V1 path. The capture used OP-460, which does not exercise close-out drafting. The delivery diff leaves the existing draft flag and close-out checks in the separate lane.

## Running Hum

In the Dallas Plant 02 synthetic fixture, Priya Nair (Planner) created and edited a corrective work order on Drive Motor M-304 with AI Off on both builds. A Planner agent with the existing status grant sent OP-460 to plan that order.

- The pinned V1 base returned HTTP 200 with `written` and the order moved to Planned. [API receipt](live-v1.json)
- The opted-in server returned HTTP 406 `proposal_client_required` to the legacy call. With `accept_proposal: true`, it returned HTTP 202 and a proposal ID. Replaying the request ID returned the same answer and the order stayed To plan. Dana Reyes (Technician) received 403 on Confirm and a stale request from Priya received 409. Priya confirmed, used Undo, then confirmed again. The final order was Planned and Activity named both Priya and the proposing agent. [API receipt](live-reviewed.json)

## Operation coverage

The PostgreSQL-backed REST and MCP matrix in [status-1474.test.ts](../../../../apps/server/test/status-1474.test.ts) exercises:

| Operations | Evidence |
| --- | --- |
| OP-460 plan, OP-048 schedule, OP-147 start, OP-040 complete, OP-044 close | Exact status preview, stale confirmation refusal, authorized human confirmation, no early status write, and a single status audit write after Undo. Schedule is refused before a day and shift exist. |
| OP-461 back, OP-150 cancel, OP-151 reopen, OP-148 hold, OP-149 resume | The same confirmation and replay checks with the ordinary move reason or open hold. |
| OP-051 assign, OP-052 reassign, OP-143 edit | Lead value in the preview, mixed assignment and raw priority field refused, Technician confirmation refused, Planner confirmation applied, and rejected reassignment left the existing lead in place. |
| OP-144 priority | Stale version refused, Undo kept the original priority, and confirmation and retry yielded one actual priority change. |
| OP-142 create | Emergency is visible as a suggestion. A Planner explicitly chose Normal and confirmed its calculated priority. One order was created in To plan after confirmation. |

The same PATCH policy covers the existing reschedule and unschedule fields (OP-049 and OP-050). OP-033 shares the create route. The outside follow-up variant retains its existing refusal, and the manual checklist follow-up workflow stays available.

## Visual replay

Web, iOS and Android use the existing work-order proposal renderer. For a matched comparison, open synthetic order `942bbc4f-2f90-41b4-92f4-30408470a501`, titled **Inspect drive guard 1804**, on Drive Motor M-304 as Priya Nair (Planner), in To plan. The independent reviews are pending.

Cloud Chromium used a 1440 × 1050 light viewport and the same work-order UUID in two fresh databases. Its visible code and timestamp differ because each database assigned its own sequence and time. The order remained To plan in the paired captures.

- [Before](Before.png) · [accessibility tree](Before.txt)
- [After · Preview](After-preview.png) · [accessibility tree](After-preview.txt)
- [After · Confirmed with Undo available](After-confirm.png) · [accessibility tree](After-confirm.txt)
- [After · Planned](After-applied.png) · [accessibility tree](After-applied.txt) · [browser receipt](web-receipt.json)

1. In a scratch checkout, seed Dallas Plant 02 with verify-hum. Create the order as corrective, Normal urgency and two estimated hours. As Ada Admin, add a Planner agent at D02 and grant `moveWorkOrderStatus`. For the reviewed run, pass `reviewOutsideWrites: true` to the proposal service in the scratch server only.
2. Send `POST /api/work-orders/:id/plan` with `from: "to_plan"`, a reason, `accept_proposal: true` and a stable `X-Hum-Request-Id`. Use an outside agent key. The base writes under the grant. The opted-in build returns a pending proposal.
3. In web Work orders, open the order by code or open the Agent proposals segment of Conflict Inbox. In iOS or Android, use **Work** to find the order by code, or **Inbox → Agent proposals**. Read the To plan → Planned preview and reason. Confirm, then Undo. Confirm again and wait for Planned and a single attributed Activity change. Use Dana Reyes for the refusal control and Priya for confirmation.

iOS was not captured because this Cloud machine runs Linux and has no iOS Simulator. Android was not captured because it had no Android SDK, `adb` or ready emulator. Native accessibility trees, spoken navigation and native interaction captures remain pending.

## Sync model

`node .agents/skills/verify-sync-model/scripts/check.mjs --touches origin/main` reported no covered source changes. The reviewed path calls the existing work-order commands and applies the review decision before those commands run. Offline sync, media and PM state transitions remain as modelled.

## Automatic-close correction

In the reviewed editor, **Complete and close** means Hum runs the ordinary Complete command and its automatic-close checks. The Planner saw this outcome before choosing **Save and confirm** on corrective order WO-0007. The order remained In progress during Undo. A read-only database readback after finalization found the order Closed and the proposal confirmed with Closed recorded as the outcome. [Web preview](Automatic-close-revision.png) · [accessibility tree](Automatic-close-revision.txt) · [readback](automatic-close.json)

For reviewer replay, enable automatic close for corrective work in the scratch site's close-out settings and set the required fields list to empty. As the Planner, start a corrective work order and open an outside agent's Hold proposal on it. Edit the status to **Complete and close**. Confirm, then verify In progress during Undo and Closed after the decision is applied. For a pending legacy Complete proposal, enable outside-write review and reload the same card to see Closed as the expected outcome. A change in that outcome before Confirm requires a fresh look. A change during Undo returns the decision to review without applying the transition.

The new capture shows the revised outcome on Web. The original matched images show the planning flow. The equivalent editor label on iOS and Android still needs native captures and independent visual receipts.
