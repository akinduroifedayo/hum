// The words the reference can't read from the code: what each call and event
// is for, and what a query value means. `scripts/api-docs.mjs` refuses to run
// when a call, query value or event has no words here, or words here name one
// that is gone.

import { keyWorkOrderStatuses } from "../../apps/server/src/key-status.ts";
import { pushLogStatuses } from "../../apps/server/src/push.ts";
import { server } from "../../packages/i18n/src/messages/en/server.ts";
import {
  auditKinds,
  auditSources,
  auditTables,
  COMMENT_TABLES,
  COST_KINDS,
  labelKinds,
  MAX_LABEL_COPIES,
  MAX_LABEL_ENTRIES,
  MAX_LABELS,
  PM_COMPLIANCE_DAYS,
  PM_OUTCOMES,
  pictureEdges,
} from "../../packages/session/src/index.ts";
import {
  MAX_REPORT_PERIOD_DAYS,
  reportCalendarUnits,
} from "../../packages/session/src/report-period.ts";
import { SITE_MEASURES } from "../../packages/session/src/site-performance.ts";
import {
  workBucketSizes,
  workMovementKinds,
} from "../../packages/session/src/work-movement.ts";

const id = { type: "string", format: "uuid" };
const day = { type: "string", format: "date" };
const instant = { type: "string", format: "date-time" };
const text = { type: "string" };
const oneOf = (values) => ({ type: "string", enum: [...values] });

/** @param {any} schema @param {string} description */
const may = (schema, description) => ({ schema, description });
/** @param {any} schema @param {string} description */
const must = (schema, description) => ({ schema, description, required: true });

const FILE = {
  picture: ["image/jpeg", "image/png", "image/webp", "image/gif", "image/heic"],
  csv: ["text/csv"],
  pdf: ["application/pdf"],
  any: ["application/octet-stream"],
};

/** @typedef {{ schema: any, description: string, required?: boolean }} Input */
/**
 * @typedef {object} CallWords
 * @property {string} is What the call is for, in one line.
 * @property {string} [more] What a caller should know before using it.
 * @property {Record<string, Input>} [query]
 * @property {string[]} [file] The types of file it answers with.
 * @property {string} [has] Of the answers its type allows, the ones with this field are its own.
 * @property {Record<string, string>} [rows] Answer lists that hold a table's rows as Hum stores them (`ROWS`).
 * @property {object} [example] A synthetic 200 response.
 */

const sizes = may(
  { type: "integer", enum: [...pictureEdges] },
  "The edge of a square copy, in pixels. Leave it out for the picture as it was added.",
);
const period = {
  from: must(day, "The first day counted, on the site's calendar."),
  to: must(day, "The last day counted. The period is at most 366 days."),
};
const workDates = {
  days: may(
    { type: "integer", minimum: 1, maximum: MAX_REPORT_PERIOD_DAYS },
    "The last so many days, ending today. Send one of `days`, `unit`, or `from` and `to`. With none, the last 30 days.",
  ),
  unit: may(
    oneOf(reportCalendarUnits),
    "The current week, month, quarter or year, up to now.",
  ),
  from: may(day, "The first day counted, on the site's calendar."),
  to: may(day, "The last day counted. Needed with `from`."),
};
const workFilters = {
  asset: may(id, "Only this asset's work orders."),
  location: may(id, "Only work orders at this location or at one inside it."),
  priority: may(
    { type: "integer", minimum: 1, maximum: 4 },
    "Only this priority. 1 is the highest.",
  ),
  assignee: may(
    id,
    "Only work orders this person leads, is assigned to, or has through their crew.",
  ),
};
const range = {
  days: may(
    { type: "integer", enum: [...PM_COMPLIANCE_DAYS] },
    "The last so many days, ending today. Not together with `from` and `to`. With none of the three, the last 30 days.",
  ),
  from: may(day, "The first day counted. Send `to` as well."),
  to: may(day, "The last day counted, today or earlier. Send `from` as well."),
};
const compliance = {
  location: may(
    text,
    "Only this location's cycles: its id, or `none` for cycles with no location.",
  ),
  crew: may(
    text,
    "Only this crew's cycles: its id, or `none` for cycles with no crew.",
  ),
  asset: may(id, "Only this asset's cycles."),
  plan: may(id, "Only this PM's cycles."),
  ...range,
};
const search = (what) =>
  may(text, `Only ${what} whose name or details contain this.`);

const row = {
  id,
  site_id: id,
  sync_seq: { type: "integer", description: "Hum's arrival order." },
  created_at: { ...instant, description: "When it reached Hum." },
  created_by: {
    ...text,
    description: "The id of the person or agent who made it.",
  },
};
const orNull = (schema) => ({ ...schema, type: [schema.type, "null"] });
const made = {
  made_at: {
    ...instant,
    description: "When it was made, by the device's clock.",
  },
  made_offline: { type: "boolean" },
};

/** Tables answered as stored, checked against the database in `apps/server/test/api-docs.test.ts`. */
export const ROWS = {
  comment: {
    ...row,
    work_order_id: {
      ...orNull(id),
      description:
        "One of the four record ids is set: the record commented on.",
    },
    request_id: orNull(id),
    asset_id: orNull(id),
    purchase_order_id: orNull(id),
    to_requester: {
      type: "boolean",
      description: "A message to the person who sent the request.",
    },
    author_name: text,
    author_role: {
      ...orNull(text),
      description: "The role the author acted in.",
    },
    ...made,
  },
  comment_version: {
    ...row,
    comment_id: id,
    number: {
      type: "integer",
      description:
        "1 for the first words, then one more for each edit or withdrawal.",
    },
    kind: oneOf(["post", "edit", "withdraw"]),
    body: { ...orNull(text), description: "The words. Null for a withdrawal." },
    mentions: {
      type: "array",
      items: { type: "object" },
      description: "The people and crews it mentions.",
    },
    author_name: text,
    ...made,
  },
  media: {
    ...row,
    work_order_id: orNull(id),
    request_id: orNull(id),
    comment_id: orNull(id),
    kind: text,
    mime_type: text,
    byte_size: { type: "integer" },
    part_size: { type: "integer" },
    part_count: { type: "integer" },
    duration_ms: orNull({ type: "integer" }),
    digest: { ...text, description: "The file's SHA-256." },
    verified_at: {
      ...orNull(instant),
      description: "When the whole file had reached Hum. Null before then.",
    },
    purged_at: orNull(instant),
    purge_reason: orNull(text),
    missing_at: {
      ...orNull(instant),
      description: "When a person marked the file as lost.",
    },
    missing_by: orNull(text),
    missing_by_name: orNull(text),
    missing_by_role: orNull(text),
    missing_reason: orNull(text),
    version: { type: "integer" },
    field_versions: { type: "object" },
    updated_at: instant,
    updated_by: text,
    deleted_at: orNull(instant),
  },
};

const programName =
  "Reads `Agent` or `Integration` and then the name when a program wrote it.";
ROWS.comment.author_name = { ...text, description: programName };
ROWS.comment_version.author_name = { ...text, description: programName };

/** What Hum adds to a stored row when an agent or integration wrote it. */
export const ADDED = {
  comment: {
    program_name: {
      ...text,
      description:
        "The program that wrote it, by its name alone. Absent for a person's comment.",
    },
    program_kind: oneOf(["agent", "integration"]),
  },
  comment_version: {
    confirmed: {
      type: "object",
      description:
        "Who confirmed these words, and whether they changed them first. Absent when they were written under a grant.",
      properties: { by_name: text, edited: { type: "boolean" } },
      required: ["by_name", "edited"],
    },
  },
};

/** What a path value names, by the word before it, or by its own name. */
export const PATH_WORDS = {
  siteId: ["The site's id, from `GET /api/sites`.", id],
  weekStart: ["The Monday the week starts on, as `YYYY-MM-DD`.", day],
  measure: ["The measure to break down.", oneOf(SITE_MEASURES)],
  number: ["The version's number, from 1.", { type: "integer", minimum: 1 }],
  assets: ["The asset's id.", id],
  locations: ["The location's id.", id],
  "asset-types": ["The asset type's id.", id],
  meters: ["The meter's id.", id],
  "work-orders": ["The work order's id.", id],
  requests: ["The request's id.", id],
  reports: ["The published report's id.", id],
  "purchase-requests": ["The purchase request's id.", id],
  "purchase-allocated-orders": ["The purchase request's id.", id],
  "purchase-orders": ["The purchase order's id.", id],
  lines: ["The purchase order line's id.", id],
  receipts: ["The receipt's id.", id],
  "part-transfers": ["The transfer's id.", id],
  pms: ["The PM's id.", id],
  "pm-drafts": ["The draft's id.", id],
  routes: ["The route's id.", id],
  "home-defaults": ["The Home default's id.", id],
  "automation-rules": ["The automation rule's id.", id],
  people: ["The person's id.", id],
  agents: ["The agent's id.", id],
  "main-photo": ["The photo's id, from the asset.", id],
  "flag-photos": ["The photo's id, from the flag.", id],
  "agent-proposals": ["The proposal's id.", id],
  comments: ["The comment's id.", id],
  media: ["The photo's or recording's id.", id],
  documents: ["The document's id.", id],
  "document-versions": ["The document version's id.", id],
  photos: ["The photo's id, from the request.", id],
  "part-bins": [
    "The id of the part's place in a storeroom, from the part's placements.",
    id,
  ],
  parts: ["The part's id.", id],
  "serial-spare-cycles": [
    "The spare's cycle id, from the part's serialised spares.",
    id,
  ],
  "part-issues": ["The issue's id.", id],
  "stock-alerts": ["The alert's id.", id],
  "purchase-suggestions": [
    "The suggestion's id: the `record_id` of a `purchase_suggested` event.",
    id,
  ],
  vendors: ["The vendor's id.", id],
  "audit/exports": [
    "The export's id, from `GET /api/sites/{siteId}/audit/exports`.",
    id,
  ],
  "time-sheet/exports": [
    "The export's id, from `GET /api/sites/{siteId}/time-sheet/exports`.",
    id,
  ],
  "machine-events": [
    "The machine feed's id, in the address its page in Settings shows.",
    id,
  ],
  labels: ["The token in the QR label's link.", text],
  "public/requests": ["The token in the request's own status link.", text],
};

/** Every call a key can make, by area. @type {Record<string, Record<string, CallWords>>} */
export const AREAS = {
  "Hum itself": {
    "GET /health": {
      is: "Whether this Hum is up and can reach its database.",
      more: "Needs no key, and answers 503 when something is wrong.",
    },
    "GET /api/health": {
      is: "The same answer as `GET /health`.",
      more: "Needs no key, and answers 503 when something is wrong.",
    },
    "GET /api/docs": {
      is: "This page.",
      more: "Needs no key.",
      file: ["text/html"],
    },
    "GET /api/openapi.json": {
      is: "This reference as an OpenAPI 3.1 document.",
      more: "Needs no key.",
      file: ["application/json"],
    },
    "GET /api/mcp": {
      is: "Always refused: this MCP server keeps no session, so it has no stream to open.",
      more: "Send each MCP message with `POST /api/mcp`.",
    },
    "POST /api/mcp": {
      is: "The MCP server: one JSON-RPC message in, its answer out.",
      more: "Over MCP's Streamable HTTP. Each tool call makes one of the calls on this page, with the same key, roles and grants. The key's call limit counts this as one call.",
    },
  },
  "Sites and people": {
    "GET /api/sites": { is: "The sites the key can see." },
    "GET /api/people": {
      is: "The people and agents at a site, with their roles.",
      query: {
        site: must(id, "The site's id."),
        include: may(
          oneOf(["not_invited"]),
          "`not_invited` also gives `not_invited`: the people an import brought to the site who have no invite yet.",
        ),
      },
    },
    "GET /api/people/:id": {
      is: "One person, their roles at each site and how they sign in.",
    },
    "GET /api/agents/:id": {
      is: "One agent: its roles, keys (never the key itself) and direct-write grants.",
    },
    "GET /api/sites/:siteId/guests": {
      is: "The contractor guests invited to the site.",
    },
  },
  "Work orders": {
    "GET /api/sites/:siteId/work-orders": {
      is: "The site's work orders, with the shifts, crews, people and sub-types needed to read or plan them.",
      query: {
        break_in: may(
          { type: "string", enum: ["1"] },
          "`1` also gives `break_in_work_order_ids`: the work orders added to a week after it was locked.",
        ),
        status: may(
          {
            type: "array",
            items: { type: "string", enum: keyWorkOrderStatuses },
          },
          "Only the work orders in this status. Send it again for each other status you want.",
        ),
      },
    },
    "POST /api/sites/:siteId/work-orders": {
      is: "Propose a new work order.",
      more: "Always waits for a person, who picks its urgency, whatever the agent's grants.",
    },
    "POST /api/work-orders/:id/plan": {
      is: "Plan a work order from `to_plan`.",
      more: "Send the current status in `from`. Use `to_plan` for To plan.",
    },
    "POST /api/work-orders/:id/schedule": {
      is: "Schedule a planned work order. Set the day and shift first.",
      more: "Send the current status in `from`. Use `to_plan` for To plan.",
    },
    "POST /api/work-orders/:id/start": {
      is: "Start scheduled work. A person must meet any permit or lockout check first, even for emergency work.",
      more: "Send the current status in `from`. Use `to_plan` for To plan.",
    },
    "POST /api/work-orders/:id/complete": {
      is: "Complete work in progress. Fill in the required close-out fields first. Only a person can sign the checklist.",
      more: "Send the current status in `from`. Use `to_plan` for To plan.",
    },
    "POST /api/work-orders/:id/close": {
      is: "Close completed work after the required close-out and checklist sign-off.",
      more: "Send the current status in `from`. Use `to_plan` for To plan.",
    },
    "POST /api/work-orders/:id/back": {
      is: "Move one step back. The reason goes in the work order history.",
      more: "Send the current status in `from`. Use `to_plan` for To plan.",
    },
    "POST /api/work-orders/:id/cancel": {
      is: "Cancel before completion. The reason goes in the work order history.",
      more: "Send the current status in `from`. Use `to_plan` for To plan.",
    },
    "POST /api/work-orders/:id/reopen": {
      is: "Reopen closed work to In progress. The reason goes in the work order history.",
      more: "Send the current status in `from`. Use `to_plan` for To plan.",
    },
    "POST /api/work-orders/:id/hold": {
      is: "Put work on hold. Send a current reason_key from list_hold_reasons and an optional note. Running timers stop.",
      more: "Send the current status in `from`. Use `to_plan` for To plan.",
    },
    "POST /api/work-orders/:id/resume": {
      is: "Resume the open hold. Send hold_id from get_work_order instead of from. Timers stay stopped.",
    },
    "GET /api/work-orders/:id": { is: "One work order in full." },
    "GET /api/work-orders/:id/similar-fixes": {
      is: "Up to three completed work orders most like this one, with their fixes, parts and time.",
      more: "Hum includes only work orders the key can read.",
    },
    "GET /api/work-orders/:id/similar-fixes/summary": {
      is: "The summary already written over a work order's similar fixes, and the fixes it was made from.",
      more: "Hum counts what those fixes have in common and words `summary.text` itself. The AI only picks which counts to show. `summary` is `null` until someone opens the work order in Hum and one is written, and again after the fixes change or the server restarts. When `ready` is false, `ai_on` tells a list with nothing to sum up (true) from AI that is off for this feature at the site (false). This call never asks the AI, and a key can't have a summary written. The counts take in the whole list, so work with another problem can be part of them. `sources` gives an answer of its own, written apart from this one: `claims` gives each sentence with the work orders it was counted from. `counted` is the work orders Hum looked for a pattern in: those with this work order's own recorded problem on the same asset where there are any, and otherwise the whole list. One such work order is no pattern, so it gets no summary. `manual_page` is the manual page where Hum found the shared part or remedy word for word, or `null` when there is none, Hum hasn't read the manual yet or the key can't open it. A `same_cause` is what people recorded and a `same_remedy` what they tried; neither says the cause was established. `same_problem` is Hum's own record, never the AI's: the one listed work order with the same recorded problem on the same asset, with what was tried there and any manual page that names its part or remedy. It is left out when none or several match, and when AI is off.",
      query: {
        sources: may(
          { type: "string", enum: ["1"] },
          "`1` gives the answer with sources: `claims`, `counted` and `same_problem`, which are left out otherwise.",
        ),
      },
    },
    "PATCH /api/work-orders/:id": {
      is: "Change a work order's details or its plan.",
      more: "Send only the fields that change. A new title or description always waits for a person.",
    },
    "POST /api/work-orders/:id/priority": {
      is: "Override a work order's priority.",
    },
    "GET /api/work-orders/:id/checklist": {
      is: "A work order's checklist and what was recorded on it.",
      more: "`findings` lists its failed steps and the readings outside their limits. They stay after the work order is finished. `status` is `needs_action`, `linked` while the work that answers it is open, `work_done` once that work is finished, or `no_action` with the reason in `decision`. `open` stays true for a reading after its work is finished. `responsible_id` leads the linked work, and is null when nobody does. `answer_id` is the id of the link or reason that answers it, and is null for a follow-up raised from the step or when nothing answers it.",
    },
    "GET /api/work-orders/:id/labour": {
      is: "The time logged on a work order.",
    },
    "GET /api/work-orders/:id/cost": {
      is: "What a work order has cost, by kind.",
      more: "Leaves labour out, and says so, for a role that may not see labour cost.",
    },
    "GET /api/work-orders/:id/other-costs": {
      is: "The other costs added to a work order, such as equipment hire.",
    },
    "GET /api/work-orders/:id/documents": {
      is: "A work order's instructions and its asset's technical documents.",
    },
    "GET /api/work-orders/:id/part-reservations": {
      is: "The parts reserved for a work order.",
    },
    "GET /api/work-orders/:id/part-kit": {
      is: "How far a work order's parts are picked and staged.",
    },
    "GET /api/work-orders/:id/close-out-settings": {
      is: "What closing out this work order asks for.",
    },
    "GET /api/work-orders/:id/bin-count-assignment": {
      is: "The guests and bins a stock count on this work order can use, and the one assigned.",
    },
    "GET /api/work-orders/:id/agent-proposals": {
      is: "The agents' proposals on a work order.",
    },
    "GET /api/assets/:id/work-orders": { is: "An asset's work orders." },
  },
  Requests: {
    "GET /api/sites/:siteId/requests": { is: "The site's requests." },
    "POST /api/sites/:siteId/requests": {
      is: "Raise a request about an asset or a location.",
      more: "Send `asset_id` or `location_id`, not both. Any other field, such as an urgency, an email or a photo, is refused with `bad_request`. The request shows as raised by the agent or integration, and only a person's approval at triage makes it a work order.",
    },
    "GET /api/sites/:siteId/requests/:id": {
      is: "One request the key can read at this site.",
      has: "request",
    },
    "POST /api/requests/:id/decision": {
      is: "Triage a request: approve it, merge it into a work order, or reject it.",
      more: "An approval always waits for a person, who picks the urgency.",
    },
    "GET /api/sites/:siteId/requests/:id/email": {
      is: "The email address a request's sender gave.",
    },
    "GET /api/sites/:siteId/request-codes": {
      is: "The site's QR codes for sending requests.",
    },
    "GET /api/requests/:id/agent-proposals": {
      is: "The agents' proposals on a request.",
    },
    "GET /api/public/requests/:token": {
      is: "A request's status page, as its sender sees it.",
      more: "The token is all it takes to read, so keep it as private as a key.",
    },
    "GET /api/public/requests/:token/photos/:id/parts": {
      is: "Which parts of a request's photo have reached Hum.",
    },
    "GET /api/public/requests/:token/photos/:id/content": {
      is: "A request's photo.",
      file: FILE.picture,
    },
    "GET /api/public/labels/:token": {
      is: "What scanning a QR label opens for someone sending a request.",
      has: "outcome",
    },
    "GET /api/public/labels/:token/photo": {
      is: "The picture shown on a QR label's request form.",
      query: { size: sizes },
      file: FILE.picture,
    },
  },
  Assets: {
    "GET /api/sites/:siteId/assets": { is: "The site's assets." },
    "POST /api/sites/:siteId/assets": { is: "Add an asset." },
    "GET /api/assets/:id": { is: "One asset in full." },
    "PATCH /api/assets/:id": {
      is: "Change an asset.",
      more: "Send only the fields that change.",
    },
    "GET /api/assets/:id/photos": { is: "An asset's photos." },
    "GET /api/assets/:id/main-photo/:photoId": {
      is: "An asset's main photo.",
      query: { size: sizes },
      file: FILE.picture,
    },
    "GET /api/assets/:id/activity": {
      is: "What has happened to an asset, newest first.",
    },
    "GET /api/assets/:id/flags": { is: "The flags raised on an asset." },
    "GET /api/assets/:id/agent-proposals": {
      is: "The agents' proposals on an asset.",
    },
    "GET /api/assets/:id/documents": { is: "An asset's documents." },
    "GET /api/assets/:id/cost": {
      is: "What an asset and everything under it cost in a period, by kind.",
      query: period,
    },
    "GET /api/assets/:id/cost/lines": {
      is: "The charges behind an asset's cost in a period.",
      query: {
        ...period,
        scope: may(
          id,
          "Only charges to this asset, from the asset or those under it.",
        ),
        kind: may(oneOf(COST_KINDS), "Only this kind of cost."),
      },
    },
    "GET /api/sites/:siteId/assets/:id/meters": {
      is: "An asset's meters and their latest readings.",
    },
    "GET /api/sites/:siteId/assets/:assetId/parts": {
      is: "An asset's spare parts list.",
    },
    "GET /api/sites/:siteId/meters/:id": { is: "One meter and its readings." },
    "POST /api/sites/:siteId/meters/:id/readings": {
      is: "Record a meter reading.",
      more: "Hum checks it as it checks a person's reading. One that looks wrong is saved with its `flag`, and doesn't count towards PMs until a person confirms it. A late reading can be recorded and doesn't replace a newer one. A fixed reading credential requires `approval_id`, `event_id`, `value`, `recorded_at` and `signature`. Set `X-Hum-Request-Id` to `event_id`. Ordinary credentials keep their existing grant and proposal behavior and require `reason`. Extra fields such as a `source`, an author or a work order are refused. Only a person can confirm or void a reading, or record a meter's rollover or replacement.",
    },
    "GET /api/sites/:siteId/nameplate-reads/availability": {
      is: "Whether the site can read an asset's nameplate from a photo now.",
    },
    "GET /api/sites/:siteId/asset-types": {
      is: "The asset types the site can use.",
      query: {
        archived: may(
          oneOf(["include"]),
          "`include` also lists archived types.",
        ),
      },
    },
    "GET /api/sites/:siteId/asset-types/:id": {
      is: "One asset type, its fields and its defaults.",
    },
    "GET /api/sites/:siteId/asset-types/:assetTypeId/parts": {
      is: "The parts that fit an asset type.",
    },
    "GET /api/asset-types/:id/documents": { is: "An asset type's documents." },
    "GET /api/sites/:siteId/flags": {
      is: "The equipment people flagged as not in Hum.",
    },
    "GET /api/flag-photos/:id": { is: "A flag's photo.", file: FILE.picture },
  },
  "Machine feeds": {
    "POST /api/sites/:siteId/machine-events/:feedId": {
      is: "Send what a gateway read from its machines.",
      more: "Only the key of the integration the feed belongs to can send, and only once an Admin turned the feed on in Settings: until then it is refused with `feed_off`. A role or another permission gives no feed. Send 1 to 100 events in `events`, each with an `event_id`, the `signal` name, `observed_at` with its UTC offset, a `value`, its `unit` where the signal has one, and `quality`: `good`, `uncertain` or `bad`. Hum answers each event in `receipts`, in the order sent. `accepted` is saved with its reading, and `evidence` says if that counts. `held` is saved, not used, because it leaves a doubt: no quality, a quality other than good, no value, or no unit. `rejected` is saved, not used, because it is wrong: another unit, an unknown signal or a value that isn't one. Hum never converts a unit. `refused` isn't saved: the signal's setup changed and no Admin turned the change on yet, or the event ID was used for other values. After a lost answer, send the same events again with the same `event_id`: Hum saves each once and answers as before, with `repeated` true. An event ID belongs to its feed, so another feed can use the same one. `result`, `reason` and `mapping` read each event with the signal's setup of now. `evidence` says what it counts as in the history, read with the setup an Admin had approved for the time it happened, which `evidence_mapping` names. It is `live` when it reached Hum within 5 minutes and nothing newer had come from its signal, and `late` when it is good but older: it repairs the history and never replaces a newer reading. Only those two can be the signal's last good reading in Hum. `held` and `rejected` are as in `result`, with `evidence_reason`. `not_eligible` counts for nothing, whatever `result` says: `mapping_not_in_force` when Hum has no record of an approved setup for that time, and `time_too_old` when it happened more than 7 days before it arrived. `unrecorded` was accepted before Hum kept this, and a `refused` event has none. So after an outage, send what was kept, in any order, within 7 days. An accepted event changes no meter, PM, job or stop.",
      example: {
        receipts: [
          {
            event_id: "gw3-000184",
            result: "accepted",
            reason: null,
            message: null,
            received_at: "2026-12-03T14:05:02.000Z",
            mapping: 1,
            repeated: false,
            evidence: "live",
            evidence_reason: null,
            evidence_message: null,
            evidence_mapping: 1,
          },
        ],
      },
    },
    "POST /api/sites/:siteId/machine-events/:feedId/heartbeat": {
      is: "Show that the gateway is there, whether or not its machines have news.",
      more: "Takes the same key as the events, and is refused with `feed_off` while the feed isn't on. Send `sent_at`, the time now with its UTC offset, more often than the time an Admin set for the feed. `heartbeat` is `counted` when it shows the gateway is there, `late` when it was sent longer ago than that time, `ahead` when its clock is more than 5 minutes ahead, and `not_expected` when no Admin had set a time, or turned the feed on, when it was sent. Its `sent_at` says which heartbeat it is, to the millisecond: one sent again changes nothing and answers as it first did, with `repeated` true, and its `periods` are still read. Hum knows it until 2 days after it came and 2 days after its `sent_at`; sent again later than that, it never counts. So give each new heartbeat a later `sent_at`, and keep the gateway's clock right: Hum keeps each one dated ahead until then. Each time an Admin turns the feed on, Hum waits for the first heartbeat sent since. A missed heartbeat leaves a gap, which a later heartbeat doesn't fill. To fill one, send the events of the gap, then name it in `periods`, up to 100 in one call. Each has a `period_id`, `from`, `until` and `says`: `sent` when the gateway was collecting all through it and has sent every event, and Hum refused none of them, `lost` when what happened then can't be sent any more. `lost` stays. While a signal's change waits for an Admin, Hum refuses its events, so it also refuses any new `sent`, with `signal_not_approved`, and keeps its `period_id` free. Once the change is on, send the refused events again first, then the period. `sent` counts from 7 days before it arrives, and `counts` says which part that is. Hum answers each in `periods`, in the order sent. After a lost answer, send the same period again with the same `period_id`: it is saved once. A heartbeat says nothing about a machine, and changes no meter, PM, job or stop.",
      example: {
        heartbeat: "counted",
        received_at: "2026-12-03T14:05:02.000Z",
        repeated: false,
        periods: [
          {
            period_id: "gw3-gap-12",
            result: "saved",
            reason: null,
            message: null,
            counts: {
              from: "2026-12-03T12:10:00.000Z",
              until: "2026-12-03T13:55:00.000Z",
            },
            received_at: "2026-12-03T14:05:02.000Z",
            repeated: false,
          },
        ],
      },
    },
    "POST /api/sites/:siteId/machine-events/:feedId/test": {
      is: "Send events as a test.",
      more: "Takes and answers what the live address does, whether or not the feed is on, with `evidence` always `test`. Hum keeps tests apart for 7 days and shows them only to the site's Admins. They never reach a machine, meter, PM, report, notification, webhook or export, and turning the feed on doesn't bring them in.",
    },
  },
  Locations: {
    "GET /api/sites/:siteId/locations": { is: "The site's locations." },
    "GET /api/sites/:siteId/locations/:id": {
      is: "One location at this site.",
      has: "location",
    },
    "POST /api/sites/:siteId/locations": { is: "Add a location." },
    "PATCH /api/locations/:id": {
      is: "Change a location.",
      more: "Send only the fields that change.",
    },
    "GET /api/locations/:id/activity": {
      is: "What has happened to a location, newest first.",
    },
    "GET /api/locations/:id/agent-proposals": {
      is: "The agents' proposals on a location.",
    },
    "GET /api/locations/:id/documents": { is: "A location's documents." },
    "GET /api/locations/:id/cost": {
      is: "What a location and everything in it cost in a period, by kind.",
      query: period,
    },
  },
  "An agent's own proposals": {
    "GET /api/agent-proposals/mine": {
      is: "This agent's own proposals and what became of them, newest first.",
    },
    "GET /api/agent-proposals/:id": {
      is: "One proposal in full, with what confirming it would change.",
      more: "Only the person who decided sees `undo_until` and the optional `undo_remaining_ms`. The latter counts milliseconds left on Hum’s clock including transit, excluding paused time. Zero means the deadline passed even if the decision is still being saved.",
    },
  },
  Comments: {
    "GET /api/comments": {
      is: "The comments on one record.",
      query: {
        table: must(oneOf(COMMENT_TABLES), "The kind of record."),
        record: must(id, "The record's id."),
      },
      rows: {
        comments: "comment",
        versions: "comment_version",
        media: "media",
      },
    },
    "POST /api/work-orders/:id/comments": {
      is: "Comment on a work order.",
      more: "The comment shows as this agent's own, even when a person edits its words before confirming. Each mention is a person or crew from `mentionable` in `GET /api/comments`, with `at` the place of its `@` in `body`, counted in UTF-16 units from 0. Hum refuses a mention of anyone else. It tells the people only once the comment is posted. Any other field, such as an author, a photo or a requester, is refused with `comment_input_invalid`. Once a proposal is confirmed, `comment_id` in `GET /api/agent-proposals/mine` is the comment's id.",
    },
    "PATCH /api/work-orders/:id/comments/:commentId": {
      is: "Edit this agent's own comment.",
      more: "An edit is taken for 15 minutes after the comment was posted. Without the grant, a person's confirm must also reach Hum in that time. After that the proposal closes, and `closed_reason` in `GET /api/agent-proposals/mine` says why.",
    },
    "POST /api/work-orders/:id/comments/:commentId/withdraw": {
      is: "Withdraw this agent's own comment.",
      more: "Send `{}` as the body. Under V1 the withdrawal happens at once, at any time. The server's dormant review path returns a `comment_withdraw` proposal within the 15-minute window. The original stays visible through review and Undo. Once a withdrawal is saved, waiting edits close.",
    },
  },
  "PMs and routes": {
    "GET /api/sites/:siteId/pms": { is: "The site's PMs." },
    "GET /api/sites/:siteId/pms/:id": {
      is: "One PM in full, with its cycles.",
    },
    "GET /api/sites/:siteId/pms/:id/versions": {
      is: "A PM's versions: what changed, when and by whom.",
    },
    "GET /api/sites/:siteId/pms/:id/versions/:number": {
      is: "One version of a PM, as it was saved.",
    },
    "GET /api/sites/:siteId/pms/:id/interval-proposal": {
      is: "Hum's waiting suggestion to change a PM's interval, or null.",
    },
    "GET /api/pms/:id/documents": { is: "A PM's work instructions." },
    "GET /api/sites/:siteId/pm-drafts": {
      is: "The PM drafts made from the site's documents.",
    },
    "GET /api/sites/:siteId/pm-drafts/:id": {
      is: "One PM draft, with the page each part came from.",
    },
    "GET /api/sites/:siteId/routes": { is: "The site's inspection routes." },
    "GET /api/sites/:siteId/routes/:id": {
      is: "One route in full, with its stops.",
    },
    "GET /api/sites/:siteId/pm-tolerance": {
      is: "How far from its due date a PM still counts as on time, as a share of its interval.",
    },
    "GET /api/sites/:siteId/pm-compliance": {
      is: "The site's PM compliance over a period.",
      query: {
        ...compliance,
        compare_from: may(
          day,
          "The first of the earlier days to compare with. Send `compare_to` as well. With neither, the same number of days just before.",
        ),
        compare_to: may(
          day,
          "The last of the earlier days, before the period starts. When both cover as many days and the period ends today, the earlier one counts only what had happened by the same time of day, given as `until`.",
        ),
      },
    },
    "GET /api/sites/:siteId/pm-compliance/cycles": {
      is: "The PM cycles behind the compliance figure.",
      query: {
        ...compliance,
        outcome: may(oneOf(PM_OUTCOMES), "Only cycles that ended this way."),
      },
    },
    "GET /api/sites/:siteId/pm-coverage": {
      is: "The site's in-service machines now, critical first, and whether an active PM or route stop covers each.",
      more: "Each machine counts once in `counts.in_service`, which is `covered` + `excepted` + `gaps`. An `excepted` machine has nothing covering it and a person's reason why. A `gap` has neither. A machine that gains cover counts as `covered`, and its exception stays on file until a person withdraws it. Machines in storage and out of service are listed apart, with their PMs `paused`. Retired ones are left out. This is the state at `as_of`, never a past day. `may_except` is true for a person who is a Supervisor at the site or for the company, the only ones who add, change or withdraw an exception. A key can only read one.",
    },
    "GET /api/sites/:siteId/pm-compliance/recovery": {
      is: "The overdue PM work that is open now.",
    },
  },
  "Planning and performance": {
    "GET /api/sites/:siteId/reports": {
      is: "The site's published reports shared with the key's site or roles.",
      more: "In each report definition, a combined record filter on `work_order.status` uses `to_plan` for To plan. Other filters keep their own values.",
    },
    "GET /api/sites/:siteId/reports/:id": {
      is: "The definition of a published report the key can read.",
      more: "A combined record filter on `work_order.status` uses `to_plan` for To plan. Other filters keep their own values.",
    },
    "GET /api/sites/:siteId/reports/:id/numbers": {
      is: "The figures and breakdowns for a published report the key can read.",
      more: "Each chart appears in `results` in report order. A chart whose filter refers to a record that has left the site has `error: record_not_here` and a message in place of figures. Other charts and combined records still appear. The figures follow the key's access to the underlying records. A combined record that cannot be calculated can give a problem under its own id. `labour` is null when none of the readable charts use costs. In backlog figures, the To plan status group uses the key `to_plan`. Other groups keep their own keys and labels. Comparisons appear when the report asks for one.",
      example: {
        labour: null,
        results: [
          {
            id: "00000000-0000-4000-8000-000000000001",
            measure: "backlog_count",
            figures: {
              details: {},
              unit: "work_orders",
              calculation: server["server.backlog.definitionToPlan"],
              scope: "site",
              total: { value: 2, records: 2, counted: 2 },
              groups: [
                {
                  key: "to_plan",
                  label: "To plan",
                  value: 2,
                  records: 2,
                  counted: 2,
                },
              ],
              gaps: [],
            },
          },
          {
            id: "00000000-0000-4000-8000-000000000002",
            measure: "backlog_count",
            error: "record_not_here",
            message: server["server.report-numbers.recordNotHere"],
          },
        ],
        combined: [],
        next_cursor: null,
      },
    },
    "GET /api/sites/:siteId/schedule-setup": {
      is: "The site's shifts, crews and the people in them.",
    },
    "GET /api/sites/:siteId/weeks/:weekStart": { is: "One week's schedule." },
    "GET /api/sites/:siteId/weeks/:weekStart/pms": {
      is: "The PMs due in a week.",
    },
    "GET /api/sites/:siteId/weeks/:weekStart/conflicts": {
      is: "People planned on two jobs at once in a week, or who may be, and parts that several jobs want and free stock doesn't cover.",
    },
    "GET /api/sites/:siteId/weeks/:weekStart/draft": {
      is: "Whether Hum can draft this week's schedule now.",
    },
    "GET /api/sites/:siteId/weeks/:weekStart/recovery-plan": {
      is: "Suggested days for the overdue PM work, highest priority first.",
    },
    "GET /api/sites/:siteId/repeat-breakdowns": {
      is: "The breakdowns in a period that had an earlier one in the 30 days before, on the same machine with the same recorded problem.",
      more: "Each breakdown in `repeats` carries its `earlier` jobs, newest first. A problem recorded as Other, or not at all, never matches, and a different failed component doesn't stop a match. The same problem doesn't mean the same cause. `days` and `day` count on the site's calendar, by the day the work was raised: 30 days earlier matches and 31 doesn't. Imported work has a day and no time, so it never comes before or after other work of the same day. `totals` counts only breakdowns in the period and the component asked for. An earlier job outside either is marked `outside_period` or `outside_component` and is in no total. `component` is null when none was recorded, and `cause` has the key `unknown` when the crew recorded that they couldn't tell. Only records the key can read are looked at, which `history.basis` always says. `history.undated` is how many imported breakdowns may belong here but came with no day, so they are in no total. `history.complete` is false when there are any, or when the days looked at start before the site's records in Hum do.",
      query: {
        ...range,
        component: may(
          text,
          "Only breakdowns with this failed component: `asset:` and a component asset's id, or `entry:` and the key of a name on the site's list.",
        ),
      },
    },
    "GET /api/sites/:siteId/work-movement": {
      is: "How unfinished work changed over a period, and what is unfinished now.",
      more: "The unfinished work at the start, plus new and returned work, minus finished and cancelled work, is the unfinished work at the end. One work order can finish more than once, so `jobs` counts each once. When Hum's records don't reach far enough back, `state` is `incomplete` and `opening` or `closing` is null rather than a guess. The same goes for imported work whose dates can't all be true: completed or closed before it was created, closed before it was completed, or a date after the import. Hum doesn't pick a day. It answers `unknown_dates` for each period the work could affect, and counts it in `jobs.unplaced`. Periods that start after the import aren't affected.\n\nWith `series`, the same dates also come by day, week or month, all from one reading, so two sizes agree. Weeks start on Monday, and the first and last are cut to the dates. `closing` is the unfinished work at `counted_at`, and `opening` is where the dates start. `running` marks one that includes today. `records` is `none` where Hum has no records yet, and `part` where they start inside it. A null is unknown, never zero: `closing` is null while any work order's place is uncertain. A count named in `may_be_short` is the least it can be, because a move's day isn't known or Hum's records start later, and it is null when none was seen. A move known to be in a month but not on which day is counted for the month, and leaves its days marked. `quiet` holds days outside the dates, which are in no total and change no other figure. `version` and the answer's `as_of` open the moves in a bucket. The series always comes whole: `limit` doesn't cut it, and dates with more than 500 days, weeks and months together are refused with `too_many_buckets`.",
      query: {
        ...workDates,
        compare: may(
          oneOf(["previous", "none"]),
          "`none` leaves out the period before. `previous` when left out.",
        ),
        ...workFilters,
        series: may(
          {
            type: "string",
            pattern: `^(${workBucketSizes.join("|")})(,(${workBucketSizes.join("|")}))?$`,
          },
          "Also answers the dates by `day`, `week` or `month`, or in two of them with a comma between, such as `day,week`. At most 500 of them together.",
        ),
        quiet_days: may(
          { type: "integer", minimum: 1, maximum: 7 },
          "With `series`, also up to so many days before the dates and after them, none after today.",
        ),
      },
    },
    "GET /api/sites/:siteId/work-movement/jobs": {
      is: "The work orders behind a period's work figures, each once, with every move that counted.",
      more: "They come in pages, by priority, then code, then id. Every page has the whole list's figures in `current` and its length in `total`, whatever the page size, and `current` is the same as in the period's figures read at that moment. The pages together are exactly the list as it was at the first page's `as_of`: dates such as the last 30 days don't move on, and nothing is missing or repeated. If anything these pages say changes before you have it all, on a page you have read or one still to come, the next page is refused with `records_changed`: start again from the first page. A cursor works only for the same site, dates and filters, though `limit` may change. It opens nothing by itself: every page checks what you may read.",
      query: { ...workDates, ...workFilters },
    },
    "GET /api/sites/:siteId/work-movement/moves": {
      is: "The moves behind a period's work figures, or behind one day, week or month of its series, newest first.",
      more: "One row is one move, so a work order that finished twice is here twice. `moves` in a row is everything that work order did in the dates, and `index` says which of them the row is. Moves at the same instant come by work order id, the latest first. A move known to be in the dates but not on which day has a null `at` and comes last. One that may be in the dates or outside them is left out, and `may_be_short` says so.\n\nEvery page has the `totals` of every kind, whichever ones are listed, and the length of the list in `total`. For the same dates, they are what the series says. `jobs` counts each work order once.\n\nTo open what a series counted, send the bucket's `from`, `to` and `version`, or the series' own `version` for all its dates, with the answer's `as_of` and the same filters. Today then ends where it did in the series. If the figures or the moves in those dates changed since, the answer is `figures_changed`: read the series again, then open the list. `as_of` and `version` come together, and what you may read is always checked as it is now.\n\nA cursor works as it does for the work orders behind the figures: if anything in the list changes before you have it all, the next page is refused with `records_changed`.",
      query: {
        ...workDates,
        ...workFilters,
        kind: may(
          {
            type: "string",
            pattern: `^(${workMovementKinds.join("|")})(,(${workMovementKinds.join("|")}))*$`,
          },
          "Only `new`, `returned`, `finished` or `cancelled` moves, or several with commas between. All of them when left out.",
        ),
        as_of: may(
          instant,
          "The `as_of` of the series this was opened from. Send `version` with it.",
        ),
        version: may(
          { type: "string" },
          "The `version` of the bucket or series this was opened from. Send `as_of` with it.",
        ),
      },
    },
    "GET /api/sites/:siteId/backlog": {
      is: "The work waiting to be done, now or at a time in the past.",
      query: {
        at: may(
          instant,
          "The time to read it at, in the past. Leave it out for now.",
        ),
      },
    },
    "GET /api/sites/:siteId/backlog/change": {
      is: "How the backlog changed between two times.",
      query: {
        from: may(instant, "The earlier time. Seven days ago when left out."),
        to: may(instant, "The later time. Now when left out."),
      },
    },
    "GET /api/sites/:siteId/backlog-limits": {
      is: "The most backlog the site aims to carry.",
    },
    "GET /api/sites/:siteId/cost-report": {
      is: "Every maintenance charge over a period, and over the days before.",
      more: "Add up `amount` for the postings without a `currency`: that is what maintenance cost in the site's own currency. One with a `currency` was charged while the site used another, and is never part of that total. A return is negative. A posting with `no_cost` has no price or labour rate, so the total is only what is known so far. `worked_ms`, how long the work took, is only on labour and only for a key that may know which time had no rate.\n\n`excludes_labour` is true for a key that may not see labour cost: no labour is in the answer.\n\n`dates.previous` is the earlier range you asked to compare with, and `previous` is its figures. The range comes even when the figures are withheld: then `previous` is null and `withheld` says why. `labour` means the key may not see labour cost. `rates` means it sees labour cost but may not know which time had no rate, and it is the same whether or not any time lacks one. Only an Admin's key may know. For one, `records` means Hum's records here start after the earlier range did. With `compare=none`, `dates.previous`, `previous` and `withheld` are all null for every key.\n\nDon't compare the two periods when either has a posting with `no_cost`.",
      query: {
        ...workDates,
        compare: may(
          oneOf(["previous", "none"]),
          "`none` leaves out the earlier range and its figures. `previous` when left out.",
        ),
      },
    },
    "GET /api/sites/:siteId/performance": {
      is: "The site's six main measures, against their targets and the period before.",
    },
    "GET /api/sites/:siteId/performance/:measure": {
      is: "What makes up one of the site's measures.",
    },
    "GET /api/sites/:siteId/metric-targets": {
      is: "The site's targets for cost, downtime and repairs.",
    },
    "GET /api/sites/:siteId/home-defaults": {
      is: "The Home layouts the site publishes, and who gets each.",
    },
    "GET /api/sites/:siteId/home-defaults/:id": {
      is: "One published Home layout.",
    },
  },
  "Labour and other cost": {
    "GET /api/sites/:siteId/labour": { is: "The labour rates at the site." },
    "GET /api/sites/:siteId/time-categories": {
      is: "The site's time categories, such as overtime, and their multipliers.",
    },
    "GET /api/sites/:siteId/time-sheet": {
      is: "A time sheet for a period, as CSV.",
      query: { ...period, person: may(id, "Only this person's time.") },
      file: FILE.csv,
    },
    "GET /api/sites/:siteId/time-sheet/people": {
      is: "The people with time logged in a period.",
      query: period,
    },
    "GET /api/sites/:siteId/time-sheet/exports": {
      is: "The latest time sheet export being prepared or ready, or null.",
    },
    "GET /api/sites/:siteId/time-sheet/exports/:pressId": {
      is: "A finished time sheet export.",
      file: FILE.csv,
    },
    "GET /api/sites/:siteId/other-cost-categories": {
      is: "The site's categories for other costs.",
    },
  },
  "Parts, stock and vendors": {
    "GET /api/sites/:siteId/part-transfers": {
      is: "Transfers visible to the key at this site.",
      query: { part_id: may(id, "Only transfers of this part.") },
      has: "transfers",
    },
    "GET /api/sites/:siteId/part-transfers/:id": {
      is: "One stock transfer, from the site's side of the move.",
    },
    "GET /api/sites/:siteId/purchase-approval-settings": {
      is: "The site's purchase approval settings.",
    },
    "GET /api/sites/:siteId/purchase-requests": {
      is: "Purchase requests visible to the key at this site.",
    },
    "GET /api/sites/:siteId/purchase-requests/:requestId": {
      is: "One purchase request and the details the key can read.",
    },
    "GET /api/sites/:siteId/purchase-suggestions/:suggestionId": {
      is: "The part and quantity an automation rule suggested asking for, with the request already submitted from it.",
    },
    "GET /api/sites/:siteId/purchase-orders/receivable": {
      is: "Purchase orders with something left to receive.",
      query: {
        search: may(
          { ...text, maxLength: 200 },
          "Only matching purchase orders.",
        ),
      },
    },
    "GET /api/sites/:siteId/purchase-orders/:orderId": {
      is: "One purchase order and the details the key can read.",
    },
    "GET /api/sites/:siteId/purchase-orders/:orderId/receipts/:receiptId/held-amendment":
      {
        is: "The possible amendment for units held on a purchase receipt.",
        has: "preview",
      },
    "GET /api/sites/:siteId/purchase-allocated-orders/:requestId": {
      is: "The orders allocated to a purchase request.",
    },
    "GET /api/sites/:siteId/purchase-allocated-orders/:requestId/lines/:lineId/receipts/:receiptId/held-amendment":
      {
        is: "The possible amendment for units held on one allocated order line.",
        has: "preview",
      },
    "GET /api/sites/:siteId/parts": {
      is: "The parts the site can use, and what is in stock.",
      query: { q: search("parts") },
    },
    "GET /api/sites/:siteId/parts/:id": { is: "One part in full." },
    "GET /api/sites/:siteId/parts/:id/vendors": {
      is: "The vendors who sell a part, with their prices and lead times.",
      query: {
        order_date: may(
          day,
          "The day the order would go out. Today at the site when left out.",
        ),
        needed: may(
          { type: "integer", minimum: 0 },
          "How many stock units are needed, to work out how many to order.",
        ),
        available: may(
          { type: "number" },
          "How many stock units are free now, used with `needed`.",
        ),
        maximum: may(
          { type: "number", minimum: 0 },
          "The most stock units to hold, used with `needed`.",
        ),
      },
    },
    "GET /api/sites/:siteId/parts/:partId/usage": {
      is: "How much of a part a storeroom used in a period, and each movement.",
      query: {
        storeroom_id: must(id, "The storeroom's id."),
        from: must(instant, "The start of the period, in UTC, ending in `Z`."),
        until: must(
          instant,
          "The end of the period, in UTC, ending in `Z`. Not included.",
        ),
        mode: may(
          oneOf(["usage", "all"]),
          "`usage`, the default, lists only issues and returns. `all` lists every movement.",
        ),
      },
    },
    "GET /api/sites/:siteId/parts/:partId/stock-target-suggestion": {
      is: "How much of a part was used and how long it takes to arrive, for setting its minimum and maximum stock.",
      query: { storeroom_id: must(id, "The storeroom's id.") },
    },
    "GET /api/sites/:siteId/parts/:partId/serial-spares": {
      is: "A part's serialised spares and where each one is in its repair.",
    },
    "GET /api/sites/:siteId/serial-spare-cycles/:cycleId": {
      is: "One serialised spare's current cycle.",
    },
    "GET /api/sites/:siteId/part-bins/:binId/available-serials": {
      is: "The serial numbers that can be issued from a bin.",
    },
    "GET /api/sites/:siteId/work-orders/:orderId/serial-repair": {
      is: "The serialised spare a repair work order is for, and what the repair cost.",
    },
    "GET /api/sites/:siteId/parts/opening-balances": {
      is: "The opening stock balances booked at the site.",
      query: { part_id: may(id, "Only this part's.") },
    },
    "GET /api/parts/:id/documents": { is: "A part's documents." },
    "GET /api/sites/:siteId/part-suggestions": {
      is: "Part names used at the site before, for typing one in.",
      query: {
        q: may({ ...text, maxLength: 200 }, "What has been typed so far."),
      },
    },
    "GET /api/sites/:siteId/part-issues": {
      is: "The parts issued from the site's storerooms.",
      query: {
        work_order_id: may(id, "Only the parts issued to this work order."),
        part_id: may(id, "Only this part's issues."),
      },
    },
    "GET /api/sites/:siteId/part-issues/:issueId": {
      is: "One issue of a part, and what was returned from it.",
    },
    "GET /api/sites/:siteId/part-costs": {
      is: "What the parts used on one work order, asset or location cost.",
      more: "Send exactly one of the three ids.",
      query: {
        work_order_id: may(id, "The work order's id."),
        asset_id: may(id, "The asset's id."),
        location_id: may(id, "The location's id."),
      },
    },
    "GET /api/sites/:siteId/storerooms": {
      is: "The site's storerooms and their bins.",
    },
    "GET /api/sites/:siteId/pick-list": {
      is: "The parts to pick for coming work.",
    },
    "GET /api/sites/:siteId/part-kitting": {
      is: "How the site decides that a work order's parts are ready.",
    },
    "GET /api/sites/:siteId/stock-alerts/:alertId": {
      is: "What to buy for a part that fell below its minimum.",
    },
    "GET /api/sites/:siteId/vendors": {
      is: "The vendors the site can use.",
      query: { q: search("vendors") },
    },
    "GET /api/sites/:siteId/vendors/:id": { is: "One vendor in full." },
  },
  "Files, documents and labels": {
    "GET /api/documents/:id": { is: "One document and its versions." },
    "GET /api/document-versions/:id/parts": {
      is: "Which parts of a document's file have reached Hum.",
    },
    "GET /api/document-versions/:id/content": {
      is: "A document's file.",
      more: "Takes a `Range` header, so a large file can be fetched in pieces.",
      query: {
        download: may(
          text,
          "Any value asks for the file as a download, not to show in a browser.",
        ),
      },
      file: FILE.any,
    },
    "GET /api/phone-documents": {
      is: "The documents a phone keeps for the work assigned to the caller.",
    },
    "GET /api/media/:id/parts": {
      is: "Which parts of a photo or recording have reached Hum.",
    },
    "GET /api/media/:id/content": {
      is: "A photo's or recording's file.",
      more: "Takes a `Range` header, so a large file can be fetched in pieces.",
      file: FILE.any,
    },
    "GET /api/media/:id/peaks": {
      is: "A recording's waveform.",
      more: "Always whole, never in pages.",
    },
    "GET /api/labels/:token": {
      is: "Which record a scanned QR label belongs to.",
      has: "outcome",
    },
    "POST /api/sites/:siteId/labels": {
      is: "Make a PDF of QR labels.",
      more: `At most ${MAX_LABEL_ENTRIES} records, ${MAX_LABEL_COPIES} copies of each and ${MAX_LABELS} labels in all. Printing changes no record, so it needs no grant. Kinds of record: ${labelKinds.map((k) => `\`${k}\``).join(", ")}.`,
      file: FILE.pdf,
    },
  },
  "Audit trail, conflicts and sync": {
    "GET /api/sites/:siteId/audit": {
      is: "The site's audit trail, newest first: who changed what, and when.",
      more: "A key gets no approval of a work order, no change to an automation rule that started from one before or after that change, no run that one started, and no decision about a rule AI drafted. Its exports leave the same entries out.",
      query: {
        q: may(
          { ...text, minLength: 2 },
          "Only records whose code or name contains this.",
        ),
        actor: may(id, "Only changes by this person or agent."),
        record: may(id, "Only this record's changes. Send `table` as well."),
        table: may(
          oneOf([...auditTables, "pm"]),
          "The kind of record. Needs `record`.",
        ),
        kind: may(oneOf(auditKinds), "Only this kind of change."),
        source: may(
          text,
          `Only changes made this way: one or more of ${auditSources.map((s) => `\`${s}\``).join(", ")}, with commas between them.`,
        ),
        from: may(day, "The first day, on the site's calendar."),
        to: may(day, "The last day, on the site's calendar."),
        activity: may(
          text,
          "One of the record's own Activity kinds, as `activityCounts` in the answer names them. Needs `record` and `table`.",
        ),
      },
    },
    "POST /api/sites/:siteId/audit/exports": {
      is: "Start a CSV export of the audit trail.",
      more: "Takes the same filters as `GET /api/sites/{siteId}/audit`. Exporting changes no record, so it needs no grant. A small export comes back at once as the file; a larger one is prepared, so ask `GET /api/sites/{siteId}/audit/exports` until it is ready.",
      file: FILE.csv,
    },
    "GET /api/sites/:siteId/audit/exports": {
      is: "The latest audit trail export being prepared or ready, or null.",
    },
    "GET /api/sites/:siteId/audit/exports/:id": {
      is: "A finished audit trail export.",
      file: FILE.csv,
    },
    "GET /api/sites/:siteId/conflicts": {
      is: "Changes made offline that clashed, and the ones waiting for a person to review.",
    },
    "POST /api/sync/pull": {
      is: "Everything at the caller's sites that changed since last time, as the phone app reads it.",
      more: "Send back each page's `cursor` for its site until `more` is false. It keeps its own pages of 500 rows a site, changes nothing and needs no request ID.",
    },
  },
  "Site settings and notifications": {
    "GET /api/sites/:siteId/checklist-templates": {
      is: "The site's checklist templates.",
    },
    "GET /api/sites/:siteId/approval-rules": {
      is: "A site's approval rules, in the order they are read.",
      more: "The first rule switched on that matches a work order names who decides. on is the site's own switch. choices, the people and places a rule can name, comes only to an Admin.",
    },
    "GET /api/sites/:siteId/automation-rules": {
      is: "A site's automation rules, in the order they run.",
      more: "Only an agent whose role there may build rules reads them. If Hum cannot read a rule, unavailable lists its id, name, version and one-based position in the full list. An unavailable rule still off since the restore includes restored_on, the site date or null when unknown. The other rules stay in rules. A person adds, changes, orders, switches on, pauses and removes them. runs counts every run since the site's Monday, also one that found nothing to do, but for a key never one that an approval of a work order started. choices, what a rule can name, and can_describe, whether AI can draft one, never come to a key, and neither does a rule that starts from an approval of a work order.",
    },
    "GET /api/sites/:siteId/automation-rules/:ruleId/runs": {
      is: "What one automation rule did, newest first.",
      more: "A run is here only when it did something and its record is one the caller may open now. A rule that was removed answers `not_found`; what it did stays in the audit trail. A rule that starts from an approval of a work order answers `not_found` to a key, and a key gets no run that an approval started, whatever the rule starts from now.",
    },
    "GET /api/sites/:siteId/close-out-settings": {
      is: "What the site asks for when work is closed out.",
    },
    "GET /api/sites/:siteId/hold-reasons": {
      is: "The site's reasons for putting work on hold, and how often each was used.",
    },
    "GET /api/sites/:siteId/priority-setting": {
      is: "The site's table of priorities.",
    },
    "GET /api/sites/:siteId/ai": {
      is: "The site's AI settings. A provider's key is never shown. Older servers may omit `import_matching`, `rule_drafts`, `first_week_suggestions` or `approver_brief`. Show a switch only for a feature the client recognises and the server returns in `features`. A missing switch differs from a switch set to false.",
    },
    "GET /api/sites/:siteId/ai-acceptance": {
      is: "How often people keep each AI feature's drafts as they are.",
      query: {
        features: may(
          text,
          "Additional features to include, separated by commas. Request `import_matching` for import matching, `rule_drafts` for rule drafts, `first_week_suggestions` for first week suggestions and `approver_brief` for the approver’s brief. Without this parameter Hum returns the original ten features. Hum ignores unknown names.",
        ),
      },
    },
    "GET /api/sites/:siteId/mail-service": {
      is: "The site's mail settings. The password is never shown.",
      more: "A key has no login email, so its `recipient` is null.",
      has: "status",
    },
    "GET /api/sites/:siteId/mail-service/waiting": {
      is: "How many emails are waiting to be sent.",
      has: "count",
    },
    "GET /api/sites/:siteId/notification-defaults": {
      is: "Which notifications people at the site get unless they choose otherwise.",
    },
    "GET /api/sites/:siteId/delivery-log": {
      is: "The notifications Hum sent for the site, and whether each arrived.",
      query: {
        person_id: may(id, "Only those sent to this person."),
        recipient: may(
          oneOf(["outside"]),
          "`outside`: only those sent to an address outside Hum. Not together with `person_id`.",
        ),
        outcome: may(
          text,
          "Only these outcomes: one or more of `sent`, `delivered`, `failed`, `not_sent`, with commas between them.",
        ),
        channel: may(oneOf(["push", "email"]), "Only this way of sending."),
        report_id: may(id, "Only those carrying this report."),
        schedule_id: may(id, "Only those from this report schedule."),
      },
    },
    "GET /api/sites/:siteId/delivery-log/recipients": {
      is: "The people and addresses in the delivery log.",
      query: {
        q: may(
          { ...text, maxLength: 254 },
          "Only those whose name or address contains this.",
        ),
      },
    },
    "GET /api/push/mode": { is: "How this Hum sends push notifications." },
    "GET /api/push/log": {
      is: "The push notifications sent to phones, without their words.",
      query: {
        person_id: may(id, "Only those sent to this person."),
        status: may(oneOf(pushLogStatuses), "Only those in this state."),
      },
    },
  },
};

/** What each event a webhook can pick from Hum's one event list means. @type {Record<string, string>} */
export const EVENTS = {
  work_assigned: "A work order was assigned to someone or to a crew.",
  work_on_hold: "A work order was put on hold.",
  work_moved_back: "A work order was moved back to an earlier status.",
  work_cancelled: "A work order was cancelled.",
  work_reopened: "A finished work order was reopened.",
  work_rescheduled: "A work order's day or shift changed.",
  breakdown_on_the_spot: "Someone raised a Breakdown work order on the spot.",
  safety_on_the_spot: "Someone raised a Safety work order on the spot.",
  priority_one_created: "A Priority 1 work order was created.",
  approval_waiting: "A work order is waiting for approval.",
  approval_approved: "A work order's approval was given.",
  approval_rejected: "A work order's approval was rejected.",
  approval_reassigned:
    "A work order's waiting approval was given to another approver.",
  safety_procedure_waiting:
    "A safety procedure on a work order is waiting for approval.",
  document_needs_update: "A document was marked “Needs update”.",
  equipment_flagged: "Someone flagged equipment that is not in Hum.",
  flag_handled: "An equipment flag was handled.",
  request_waiting: "A new request is waiting for triage.",
  request_decided: "A request was approved, merged or rejected.",
  requester_message: "A message was posted to the person who sent a request.",
  conflict_waiting:
    "A change made offline clashed with another and is waiting to be settled.",
  review_entry_waiting: "A new entry is waiting in the review queue.",
  pm_cycle_outcome_recorded: "A PM cycle's outcome was recorded.",
  mentioned: "A comment mentioned a person or a crew.",
  work_commented: "Someone commented on a work order.",
  work_due: "A work order is due today or overdue.",
  pm_work_order_created: "Hum created a work order from a PM.",
  pm_work_orders_summary:
    "The site's daily summary of work orders created from PMs.",
  home_default_changed:
    "A published Home layout was added, changed or withdrawn.",
  meter_reading_recorded:
    "A meter reading was recorded. One held for review gives this once a supervisor accepts it, and nothing if they refuse it.",
  meter_reading_flagged:
    "A meter reading looks wrong and is waiting for a person.",
  meter_reading_confirmed:
    "A meter reading counts: Hum didn't flag it when it was saved, or a person confirmed it or recorded a rollover or replacement for it. Each reading gives this once at most.",
  meter_reading_voided: "A meter reading was voided.",
  agent_added: "An agent was added.",
  agent_key_issued: "An agent was given a new key.",
  agent_key_revoked: "An agent's key was revoked.",
  agent_proposal_made: "An agent made a proposal.",
  agent_proposal_decided: "An agent's proposal was decided.",
  agent_grant_given: "An agent was granted a kind of direct write.",
  agent_grant_removed: "An agent's direct-write grant was removed.",
  agent_read_only_on: "An agent was made read-only.",
  agent_read_only_off: "An agent stopped being read-only.",
  part_created: "A part was created.",
  part_placed: "A part was given a place in a storeroom.",
  pm_part_linked: "A part planned on a PM was linked to the parts catalogue.",
  part_fit_linked:
    "A part was added to the parts that fit an asset or asset type.",
  part_fit_removed:
    "A part was removed from the parts that fit an asset or asset type.",
  stock_below_minimum: "A part's stock fell below its minimum.",
  purchase_request_needs_approval:
    "A purchase request is waiting for approval.",
  purchase_request_decided: "A purchase request was approved or rejected.",
  purchase_order_changed: "A purchase order changed.",
  purchase_plan_changed: "What is being bought for a work order changed.",
  vendor_created: "A vendor was created.",
  part_vendor_updated: "A part's vendor details changed.",
  part_opening_balance_posted: "A part's opening stock balance was booked.",
  work_parts_reserved: "Parts were reserved for a work order.",
  work_parts_moved: "Reserved parts were moved to another work order.",
  serial_spare_inspection_failed:
    "A repaired serialised spare failed its inspection.",
  work_parts_short: "There are not enough parts for a work order.",
  work_parts_issued: "Parts were issued to a work order.",
  work_parts_returned: "Parts from a work order were returned to stock.",
  part_issued: "A part was issued without a work order.",
  part_returned: "A part issued without a work order was returned.",
  work_parts_picked: "Parts for a work order were picked.",
  part_transfer_dispatched: "A stock transfer between sites was dispatched.",
  part_transfer_received: "A stock transfer between sites was received.",
  part_transfer_rate_recorded:
    "An exchange rate was recorded for a stock transfer.",
  work_parts_kit_ready: "A work order's parts are ready to collect.",
  report_ready: "A report someone asked for is ready.",
  report_failed: "A report someone asked for couldn't be prepared.",
  report_export_ready: "A report's file is ready to download.",
  report_export_failed: "A report's file couldn't be made.",
  work_order_created: "A work order was created.",
  work_order_status_moved: "A work order moved from one status to another.",
  asset_created: "An asset was created.",
  asset_changed: "An asset's details changed.",
  location_created: "A location was created.",
  location_changed: "A location's details changed.",
  pm_created: "A preventive maintenance plan was created.",
  pm_changed: "A preventive maintenance plan's details changed.",
};
