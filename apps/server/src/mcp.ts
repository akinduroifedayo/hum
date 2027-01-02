import {
  agentProposalSourceKinds,
  COMMENT_TABLES,
  creatableAssetStates,
  type editableWorkOrderFields,
  MAX_PROPOSAL_REASON_LENGTH,
  MAX_REQUEST_TEXT,
  MAX_TRIAGE_REASON_LENGTH,
  MAX_WORK_ORDER_TITLE_LENGTH,
  type nameplateFields,
  type planFields,
  priorities,
  urgencies,
  workOrderMoveKinds,
  workTypes,
} from "@hum/session";
import {
  createMcpHandler,
  fromJsonSchema,
  type JsonSchemaType,
  type JsonSchemaValidator,
  type jsonSchemaValidator,
  McpServer,
} from "@modelcontextprotocol/server";
import { API_VERSION, keyError } from "./key-errors.ts";
import { REQUEST_ID } from "./key-requests.ts";
import { keyWorkOrderStatuses } from "./key-status.ts";
import { MCP_READS, type ReadTool } from "./mcp-reads.ts";

/**
 * Hum's MCP server (#574). Each tool is one existing `/api` call, made by
 * `callApi` as the same agent, so the API's own rules and answers apply.
 */
export type CallApi = (
  call: ApiCall & { requestId?: string },
) => Promise<Response>;

type Args = Record<string, unknown>;
type ApiCall = { method: "GET" | "POST" | "PATCH"; path: string; body?: Args };

interface Tool {
  name: string;
  title: string;
  description: string;
  input: JsonSchemaType;
  read: boolean;
  /** What it does is done at once and can't be undone. */
  final?: true;
  call: (args: Args) => ApiCall;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Anything but a UUID becomes one segment the API answers with its own not_found.
const pathId = (value: unknown) =>
  typeof value === "string" && UUID.test(value) ? value : "not-a-uuid";

function withQuery(path: string, params: Args) {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(params))
    if (value !== undefined && value !== null) query.set(name, String(value));
  const text = query.toString();
  return text ? `${path}${path.includes("?") ? "&" : "?"}${text}` : path;
}

// i18n-ignore: protocol text for a program, not words for a person
const uuid = { type: "string", format: "uuid" } as const;

function object(
  properties: Record<string, JsonSchemaType>,
  required: string[] = [],
): JsonSchemaType {
  return { type: "object", properties, required, additionalProperties: false };
}

// i18n-ignore: protocol text for a program, not words for a person
const siteId = { ...uuid, description: "The site's id, from list_sites." };

// i18n-ignore: protocol text for a program, not words for a person
const workOrderId = { ...uuid, description: "The work order's id." };

// i18n-ignore: protocol text for a program, not words for a person
const why: Record<string, JsonSchemaType> = {
  reason: {
    type: "string",
    minLength: 1,
    maxLength: MAX_PROPOSAL_REASON_LENGTH,
    description:
      "Why you want this, for the people who read or decide it. Every write needs one.",
  },
  sources: {
    type: "array",
    maxItems: 20,
    description: "Optional records you based this on.",
    items: object(
      {
        kind: { type: "string", enum: [...agentProposalSourceKinds] },
        id: uuid,
      },
      ["kind", "id"],
    ),
  },
};

// i18n-ignore: protocol text for a program, not words for a person
const ownCommentId = {
  ...uuid,
  description:
    "The comment's id, from `written`, list_my_proposals or list_comments.",
};

// i18n-ignore: protocol text for a program, not words for a person
const commentWords: Record<string, JsonSchemaType> = {
  body: { type: "string", minLength: 1, description: "The comment's text." },
  mentions: {
    type: "array",
    description:
      "Optional people and crews to tell, from `mentionable` in list_comments for this work order. Naming anyone else is refused.",
    items: object(
      {
        kind: { type: "string", enum: ["person", "crew"] },
        id: uuid,
        label: {
          type: "string",
          description: "The name exactly as the text has it after the @.",
        },
        at: {
          type: "integer",
          minimum: 0,
          description:
            "Where that @ is in the text, counted in UTF-16 units from 0.",
        },
      },
      ["kind", "id", "label", "at"],
    ),
  },
};

// i18n-ignore: protocol text for a program, not words for a person
const pages: Record<string, JsonSchemaType> = {
  limit: {
    type: "integer",
    minimum: 1,
    description:
      "The most items to return in each list: 100 when left out, 500 at most, unless this Hum sets other numbers.",
  },
  cursor: {
    type: "string",
    description:
      "For the next page: `next_cursor` from the last answer. It is null once you have everything.",
  },
};

// i18n-ignore: protocol text for a program, not words for a person
const callId: JsonSchemaType = {
  type: "string",
  minLength: 1,
  maxLength: 128,
  description:
    "Your own ID for this write, such as a new UUID. Send the same ID and content again if you didn't get the answer: Hum gives the first answer and changes nothing twice. Every write needs one.",
};

const nullable = (schema: JsonSchemaType): JsonSchemaType => ({
  anyOf: [schema, { type: "null" }],
});

// i18n-ignore: protocol text for a program, not words for a person
const workOrderFields: Record<
  (typeof editableWorkOrderFields)[number],
  JsonSchemaType
> = {
  title: { type: "string" },
  work_type: { type: "string", enum: [...workTypes] },
  sub_type_id: nullable({
    ...uuid,
    description: "A sub-type of the work type, from list_work_orders.",
  }),
  description: nullable({ type: "string" }),
  estimated_hours: nullable({ type: "number" }),
};

// i18n-ignore: protocol text for a program, not words for a person
const planFieldSchemas: Record<(typeof planFields)[number], JsonSchemaType> = {
  lead_id: nullable({
    ...uuid,
    description: "A person, from list_work_orders.",
  }),
  assignee_ids: {
    type: "array",
    items: uuid,
    description: "People, from list_work_orders.",
  },
  crew_id: nullable({ ...uuid, description: "A crew, from list_work_orders." }),
  scheduled_day: nullable({ type: "string", format: "date" }),
  scheduled_shift_id: nullable({
    ...uuid,
    description: "A shift, from list_work_orders.",
  }),
  scheduled_start_time: nullable({
    type: "string",
    pattern: "^([01][0-9]|2[0-3]):[0-5][0-9]$",
    description: "HH:MM",
  }),
};

// i18n-ignore: protocol text for a program, not words for a person
const assetId = { ...uuid, description: "The asset's id." };

// i18n-ignore: protocol text for a program, not words for a person
const nameplate: Record<(typeof nameplateFields)[number], JsonSchemaType> = {
  make: nullable({ type: "string" }),
  model: nullable({ type: "string" }),
  serial_number: nullable({ type: "string" }),
  installed_on: nullable({ type: "string", format: "date" }),
};

// i18n-ignore: protocol text for a program, not words for a person
const fieldValues: JsonSchemaType = {
  type: "object",
  description:
    "The asset type's own fields, by field id (from get_asset): text, a number or true/false each.",
  additionalProperties: { type: ["string", "number", "boolean"] },
};

const acceptProposal = {
  type: "boolean",
  // i18n-ignore: MCP tool schema description for program clients
  description:
    "Set true if your client handles a pending proposal. Required for work-order writes at sites that review outside changes.",
};

const acceptRequestProposal = {
  ...acceptProposal,
  // i18n-ignore: MCP tool schema description for program clients
  description:
    "Set true if your client handles a pending proposal. Required for request intake writes at sites that review outside changes.",
};

function bodyOf(args: Args, ...pathArgs: string[]) {
  return Object.fromEntries(
    Object.entries(args).filter(
      ([name]) => name !== "call_id" && !pathArgs.includes(name),
    ),
  );
}

function readTool({
  name,
  path,
  id,
  query = [],
  required = [],
  values = {},
  description,
}: ReadTool): Tool {
  const fields: Record<string, JsonSchemaType> = {};
  const filters = [...required, ...query];
  const needed = [...required];
  const argument = (key: string) =>
    key === "id" && id
      ? id
      : key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
  for (const [, key] of path.matchAll(/:(\w+)/g))
    if (key) needed.push(argument(key));
  for (const key of [...needed, ...query])
    fields[key] = key.endsWith("_id")
      ? uuid
      : { type: "string", ...(values[key] && { enum: [...values[key]] }) };
  const words = name.replaceAll("_", " ");
  const title = `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
  return {
    name,
    title,
    description: description ?? `${title}.`,
    read: true,
    input: object(fields, needed),
    call(args) {
      const route = path.replace(/:(\w+)/g, (_, key: string) => {
        const value = args[argument(key)];
        if (key === "number" && Number.isSafeInteger(value))
          return String(value);
        if (
          key === "token" ||
          key === "measure" ||
          key === "weekStart" ||
          key === "number"
        )
          return typeof value === "string" && /^[a-zA-Z0-9_-]+$/.test(value)
            ? value
            : "invalid";
        return pathId(value);
      });
      const params = Object.fromEntries(
        filters.map((k) => [k === "site_id" ? "site" : k, args[k]]),
      );
      return { method: "GET", path: withQuery(route, params) };
    },
  };
}

const statusMoves: string[] = [...workOrderMoveKinds, "hold", "resume"];

// i18n-ignore: protocol text for a program, not words for a person
const TOOLS: readonly Tool[] = [
  ...MCP_READS.map(readTool),
  {
    name: "list_comments",
    title: "List comments",
    description: "The comments on one record.",
    input: object(
      {
        record_type: { type: "string", enum: [...COMMENT_TABLES] },
        record_id: { ...uuid, description: "The record's id." },
      },
      ["record_type", "record_id"],
    ),
    read: true,
    call: (a) => ({
      method: "GET",
      path: withQuery("/api/comments", {
        table: a.record_type,
        record: a.record_id,
      }),
    }),
  },
  {
    name: "propose_work_order",
    title: "Propose a work order",
    description:
      "Proposes a new work order at a site. Nothing is created until a person confirms it; the person also picks the urgency.",
    input: object(
      {
        site_id: siteId,
        id: {
          ...uuid,
          description:
            "Optional. The proposal's id, and the work order's id once confirmed. Sending the same id and content again returns the same proposal, so a retry is safe.",
        },
        asset_id: nullable({
          ...uuid,
          description: "Give an asset or a location.",
        }),
        location_id: nullable({
          ...uuid,
          description: "Give an asset or a location.",
        }),
        ...workOrderFields,
        urgency: {
          type: "string",
          enum: [...urgencies],
          description: "Your suggestion; a person picks the urgency.",
        },
        accept_proposal: acceptProposal,
        ...why,
      },
      ["site_id", "title", "work_type", "urgency", "reason"],
    ),
    read: false,
    call: (a) => ({
      method: "POST",
      path: `/api/sites/${pathId(a.site_id)}/work-orders`,
      body: bodyOf(a, "site_id"),
    }),
  },
  {
    name: "propose_work_order_changes",
    title: "Propose work order changes",
    description:
      "Proposes changes to a work order's details, assignment or schedule. Nothing changes until a person confirms, except where an Admin granted this agent direct writes: then the change is saved at once and the answer is `written`. A title or description always waits for a person.",
    input: object(
      {
        work_order_id: workOrderId,
        ...workOrderFields,
        ...planFieldSchemas,
        accept_proposal: acceptProposal,
        ...why,
      },
      ["work_order_id", "reason"],
    ),
    read: false,
    call: (a) => ({
      method: "PATCH",
      path: `/api/work-orders/${pathId(a.work_order_id)}`,
      body: bodyOf(a, "work_order_id"),
    }),
  },
  {
    name: "propose_priority",
    title: "Propose a priority",
    description:
      "Proposes overriding a work order's priority. Nothing changes until a person confirms, except where an Admin granted this agent direct writes: then the change is saved at once and the answer is `written`.",
    input: object(
      {
        work_order_id: workOrderId,
        from: {
          type: "integer",
          enum: [...priorities],
          description: "The priority the work order has now.",
        },
        to: { type: "integer", enum: [...priorities] },
        accept_proposal: acceptProposal,
        ...why,
      },
      ["work_order_id", "from", "to", "reason"],
    ),
    read: false,
    call: (a) => ({
      method: "POST",
      path: `/api/work-orders/${pathId(a.work_order_id)}/priority`,
      body: bodyOf(a, "work_order_id"),
    }),
  },
  {
    name: "propose_asset",
    title: "Propose an asset",
    description:
      "Proposes a new asset at a site. Nothing is created until a person confirms it, except where an Admin granted this agent direct writes: then the asset is saved at once and the answer is `written`. Hum assigns the code.",
    input: object(
      {
        site_id: siteId,
        id: {
          ...uuid,
          description:
            "Optional. The proposal's id, and the asset's id once made. Sending the same id and content again returns the same proposal, so a retry is safe.",
        },
        name: { type: "string" },
        location_id: {
          ...uuid,
          description: "A location, from list_locations.",
        },
        parent_id: nullable({
          ...uuid,
          description: "The asset this one is part of, from list_assets.",
        }),
        asset_type_id: nullable({
          ...uuid,
          description: "An asset type, from get_asset.",
        }),
        state: { type: "string", enum: [...creatableAssetStates] },
        ...nameplate,
        field_values: fieldValues,
        ...why,
      },
      ["site_id", "name", "location_id", "reason"],
    ),
    read: false,
    call: (a) => ({
      method: "POST",
      path: `/api/sites/${pathId(a.site_id)}/assets`,
      body: bodyOf(a, "site_id"),
    }),
  },
  {
    name: "propose_asset_changes",
    title: "Propose asset changes",
    description:
      "Proposes changes to an asset's name, code, type, nameplate or field values. Nothing changes until a person confirms, except where an Admin granted this agent direct writes: then the change is saved at once and the answer is `written`. A Retired asset refuses changes.",
    input: object(
      {
        asset_id: assetId,
        name: { type: "string" },
        code: { type: "string" },
        asset_type_id: nullable({ ...uuid, description: "An asset type." }),
        ...nameplate,
        field_values: fieldValues,
        ...why,
      },
      ["asset_id", "reason"],
    ),
    read: false,
    call: (a) => ({
      method: "PATCH",
      path: `/api/assets/${pathId(a.asset_id)}`,
      body: bodyOf(a, "asset_id"),
    }),
  },
  {
    name: "propose_location",
    title: "Propose a location",
    description:
      "Proposes a new location at a site. Nothing is created until a person confirms it, except where an Admin granted this agent direct writes: then the location is saved at once and the answer is `written`. Hum assigns the code.",
    input: object(
      {
        site_id: siteId,
        id: {
          ...uuid,
          description:
            "Optional. The proposal's id, and the location's id once made. Sending the same id and content again returns the same proposal, so a retry is safe.",
        },
        name: { type: "string" },
        parent_id: nullable({
          ...uuid,
          description: "The location this one is inside, from list_locations.",
        }),
        ...why,
      },
      ["site_id", "name", "reason"],
    ),
    read: false,
    call: (a) => ({
      method: "POST",
      path: `/api/sites/${pathId(a.site_id)}/locations`,
      body: bodyOf(a, "site_id"),
    }),
  },
  {
    name: "propose_location_changes",
    title: "Propose location changes",
    description:
      "Proposes renaming, recoding or moving a location. Nothing changes until a person confirms, except where an Admin granted this agent direct writes: then the change is saved at once and the answer is `written`.",
    input: object(
      {
        location_id: { ...uuid, description: "The location's id." },
        name: { type: "string" },
        code: { type: "string" },
        parent_id: nullable({
          ...uuid,
          description: "The location to move it inside, or null for the top.",
        }),
        ...why,
      },
      ["location_id", "reason"],
    ),
    read: false,
    call: (a) => ({
      method: "PATCH",
      path: `/api/locations/${pathId(a.location_id)}`,
      body: bodyOf(a, "location_id"),
    }),
  },
  {
    name: "propose_triage",
    title: "Propose a triage decision",
    description:
      "Propose an approval, merge or rejection for a Sent request. Approval always waits for a person who picks urgency. Legacy direct grants can save a merge or rejection immediately as `written`. At sites that review outside writes, set `accept_proposal: true` to receive a pending proposal. `reason` is yours; a reject’s `requester_reason` is what the requester reads.",
    input: object(
      {
        request_id: {
          ...uuid,
          description: "The request's id, from list_requests.",
        },
        kind: { type: "string", enum: ["approve", "merge", "reject"] },
        title: {
          type: "string",
          maxLength: MAX_WORK_ORDER_TITLE_LENGTH,
          description: "Approve only: the new work order's title.",
        },
        work_type: {
          type: "string",
          enum: [...workTypes],
          description: "Approve only.",
        },
        urgency: {
          type: "string",
          enum: [...urgencies],
          description:
            "Approve only, optional: your suggestion; a person picks the urgency.",
        },
        work_order_id: {
          ...workOrderId,
          description: "Merge only: the open work order to merge into.",
        },
        requester_reason: {
          type: "string",
          maxLength: MAX_TRIAGE_REASON_LENGTH,
          description: "Reject only: what the requester reads.",
        },
        accept_proposal: acceptRequestProposal,
        ...why,
      },
      ["request_id", "kind", "reason"],
    ),
    read: false,
    call: (a) => ({
      method: "POST",
      path: `/api/requests/${pathId(a.request_id)}/decision`,
      body: bodyOf(a, "request_id"),
    }),
  },
  {
    name: "propose_work_order_status",
    title: "Move a work order’s status",
    description:
      "Propose a move, or make it immediately with the status grant. Supply the current status as from (to_plan before planning). For hold supply reason_key and optionally note. For resume supply only the open hold_id instead of from. A person must satisfy permit and checklist gates. Work waiting for a person's approval, or rejected, can't start.",
    input: object(
      {
        work_order_id: workOrderId,
        move: {
          type: "string",
          enum: statusMoves,
        },
        from: { type: "string", enum: keyWorkOrderStatuses },
        reason_key: { type: "string" },
        note: { type: "string" },
        hold_id: uuid,
        accept_proposal: acceptProposal,
        ...why,
      },
      ["work_order_id", "move", "reason"],
    ),
    read: false,
    call: (a) => ({
      method: "POST",
      path: `/api/work-orders/${pathId(a.work_order_id)}/${encodeURIComponent(String(a.move))}`,
      body: bodyOf(a, "work_order_id", "move"),
    }),
  },
  {
    name: "propose_meter_reading",
    title: "Propose a meter reading",
    description:
      "Proposes a reading for a meter on an asset. It isn't recorded until a person confirms it, except where an Admin granted this agent or integration direct writes: then it is recorded at once and the answer is `written`. A reading that looks wrong is still recorded, flagged for a person to check, and doesn't count towards PMs until they do.",
    input: object(
      {
        site_id: siteId,
        meter_id: {
          ...uuid,
          description: "The meter's id, from list_meters.",
        },
        value: {
          type: "number",
          description: "What the meter showed, in the meter's own unit.",
        },
        recorded_at: {
          type: "string",
          format: "date-time",
          description: "When it was read, with its time zone.",
        },
        ...why,
      },
      ["site_id", "meter_id", "value", "recorded_at", "reason"],
    ),
    read: false,
    call: (a) => ({
      method: "POST",
      path: `/api/sites/${pathId(a.site_id)}/meters/${pathId(a.meter_id)}/readings`,
      body: bodyOf(a, "site_id", "meter_id"),
    }),
  },
  {
    name: "submit_fixed_meter_reading",
    title: "Submit a signed meter reading",
    description:
      "Records one signed reading against a site Admin's fixed integration approval. Requires the dedicated approval credential and a signature from the pinned device.",
    input: object(
      {
        site_id: siteId,
        meter_id: uuid,
        approval_id: uuid,
        event_id: uuid,
        value: { type: "number" },
        recorded_at: { type: "string", format: "date-time" },
        signature: { type: "string", minLength: 86, maxLength: 86 },
      },
      [
        "site_id",
        "meter_id",
        "approval_id",
        "event_id",
        "value",
        "recorded_at",
        "signature",
      ],
    ),
    read: false,
    call: (a) => ({
      method: "POST",
      path: `/api/sites/${pathId(a.site_id)}/meters/${pathId(a.meter_id)}/readings`,
      body: bodyOf(a, "site_id", "meter_id"),
    }),
  },
  {
    name: "propose_work_order_comment",
    title: "Propose a comment on a work order",
    description:
      "Proposes a comment on a work order. It isn't posted, and nobody it mentions is told, until a person confirms it, except where an Admin granted this agent or integration direct writes: then it is posted at once and the answer is `written`. Either way it shows as written by this agent or integration.",
    input: object({ work_order_id: workOrderId, ...commentWords, ...why }, [
      "work_order_id",
      "body",
      "reason",
    ]),
    read: false,
    call: (a) => ({
      method: "POST",
      path: `/api/work-orders/${pathId(a.work_order_id)}/comments`,
      body: bodyOf(a, "work_order_id"),
    }),
  },
  {
    name: "propose_work_order_comment_edit",
    title: "Propose an edit of your comment",
    description:
      "Proposes new words for a comment this agent or integration wrote on a work order, within 15 minutes of it being posted. A person must confirm the edit inside the same 15 minutes, except where an Admin granted direct writes: then it is saved at once and the answer is `written`.",
    input: object(
      {
        work_order_id: workOrderId,
        comment_id: ownCommentId,
        ...commentWords,
        ...why,
      },
      ["work_order_id", "comment_id", "body", "reason"],
    ),
    read: false,
    call: (a) => ({
      method: "PATCH",
      path: `/api/work-orders/${pathId(a.work_order_id)}/comments/${pathId(a.comment_id)}`,
      body: bodyOf(a, "work_order_id", "comment_id"),
    }),
  },
  {
    name: "withdraw_work_order_comment",
    title: "Withdraw your comment",
    description:
      "Withdraws a comment this agent or integration wrote on a work order. It is done at once, at any time, and can't be undone. Any edit of it still waiting for a person closes.",
    input: object({ work_order_id: workOrderId, comment_id: ownCommentId }, [
      "work_order_id",
      "comment_id",
    ]),
    read: false,
    final: true,
    call: (a) => ({
      method: "POST",
      path: `/api/work-orders/${pathId(a.work_order_id)}/comments/${pathId(a.comment_id)}/withdraw`,
      body: {},
    }),
  },
  {
    name: "propose_request",
    title: "Propose a request",
    description:
      "Report a problem with an asset or location for triage. The request waits for confirmation unless a legacy direct grant permits an immediate `written` result. At sites that review outside writes, set `accept_proposal: true` to receive a pending proposal. Leave urgency and photos out.",
    input: object(
      {
        site_id: siteId,
        asset_id: {
          ...uuid,
          description: "The asset with the problem. Leave location_id out.",
        },
        location_id: {
          ...uuid,
          description:
            "Where the problem is, when it isn't one asset's. Leave asset_id out.",
        },
        description: {
          type: "string",
          maxLength: MAX_REQUEST_TEXT,
          description:
            "What's wrong, in plain words. The request shows it as this agent's or integration's.",
        },
        accept_proposal: acceptRequestProposal,
        ...why,
      },
      ["site_id", "description", "reason"],
    ),
    read: false,
    call: (a) => ({
      method: "POST",
      path: `/api/sites/${pathId(a.site_id)}/requests`,
      body: bodyOf(a, "site_id"),
    }),
  },
];

// i18n-ignore: protocol text for a program, not words for a person
const INSTRUCTIONS =
  "Hum is a maintenance management system (CMMS) for plant maintenance teams: sites, work orders, assets, locations, requests and comments. Each tool makes one Hum API call as this agent, within its roles at each site, and returns the API's JSON answer. A write (a work order, an asset, a location, their changes, a status move, a priority, a new request, a triage decision on a request, a meter reading or a comment on a work order) becomes a proposal that a person confirms or rejects, and list_my_proposals shows the outcome. A direct-write grant saves a change immediately only when the site policy allows it. A new work order and approval of a request into a work order always wait for a person. At sites that review outside writes, set `accept_proposal: true` on propose_request and propose_triage to acknowledge that the result is a pending proposal. Use list_my_proposals to follow its outcome. While an Admin has set this agent to read-only, every write is refused. This agent can also withdraw its own comment, which is done at once. Every write needs your own call_id and, except a withdrawal, a reason; sources are optional. Other writes are not yet for agents. This is version 1 of Hum's API. Lists come in pages: when next_cursor isn't null, send it as cursor for the next items. An error has a stable code in `error` and plain words in `message`; over the call limit, wait `retry_after` seconds.";

/** Every tool's name, in the order Hum lists them; the README lists the same. */
export const MCP_TOOL_NAMES: readonly string[] = TOOLS.map((t) => t.name);

// Hum's API judges every argument, so a missing reason gets its own reason_required.
const acceptAll: jsonSchemaValidator = {
  getValidator<T>(): JsonSchemaValidator<T> {
    return (input) => ({
      valid: true,
      data: input as T,
      errorMessage: undefined,
    });
  },
};

const argsOf = (value: unknown): Args =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Args)
    : {};

/** The tool's own arguments, and the ones every read or write takes. */
function inputOf({ input, read }: Tool): JsonSchemaType {
  const { properties, required } = input as {
    properties: Record<string, JsonSchemaType>;
    required: string[];
  };
  return read
    ? object({ ...properties, ...pages }, required)
    : object({ call_id: callId, ...properties }, ["call_id", ...required]);
}

/** Kept to what a header can hold: anything else is an ID the API refuses. */
const requestIdOf = (value: unknown): string | undefined =>
  value === undefined || value === null
    ? undefined
    : typeof value === "string" && REQUEST_ID.test(value)
      ? value
      : "";

async function resultText(res: Response) {
  const text = await res.text();
  try {
    JSON.parse(text);
    return text;
  } catch {
    // i18n-ignore: protocol text for a program, not words for a person
    return `Hum answered HTTP ${res.status} with no JSON body.`;
  }
}

function server(callApi: CallApi) {
  const mcp = new McpServer(
    { name: "hum", version: API_VERSION },
    { instructions: INSTRUCTIONS },
  );
  for (const tool of TOOLS)
    mcp.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: fromJsonSchema<Args>(inputOf(tool), acceptAll),
        annotations: tool.read
          ? { readOnlyHint: true }
          : { readOnlyHint: false, destructiveHint: tool.final === true },
      },
      async (args) => {
        const sent = argsOf(args);
        if (
          tool.name === "propose_work_order_status" &&
          (typeof sent.move !== "string" || !statusMoves.includes(sent.move))
        )
          return {
            content: [
              { type: "text", text: JSON.stringify(keyError("bad_request")) },
            ],
            isError: true,
          };
        const call = tool.call(sent);
        const res = await callApi(
          tool.read
            ? {
                ...call,
                path: withQuery(call.path, {
                  limit: sent.limit,
                  cursor: sent.cursor,
                }),
              }
            : { ...call, requestId: requestIdOf(sent.call_id) },
        );
        return {
          content: [{ type: "text", text: await resultText(res) }],
          isError: !res.ok,
        };
      },
    );
  return mcp;
}

/** One HTTP request, served statelessly; `body` is the parsed JSON-RPC message. */
export function serveMcp(
  request: Request,
  body: unknown,
  callApi: CallApi,
): Promise<Response> {
  const handler = createMcpHandler(() => server(callApi), {
    responseMode: "json",
    maxSubscriptions: 0,
    logger: {},
    onerror: (error) => console.error(`mcp: ${error.name}`),
  });
  return handler.fetch(request, { parsedBody: body });
}
