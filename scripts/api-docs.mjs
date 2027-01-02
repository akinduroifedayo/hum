// Writes the API reference every Hum serves (#1468): apps/server/data/api/
// reference.html for people and openapi.json for programs. Everything in them
// comes from the code: the route rules, the handlers' own types, the MCP tools
// and the event list. The words around that are written by people, in
// scripts/api-docs/words.mjs, docs/api-version-1.md and docs/api-changelog.md.
//
//   node scripts/api-docs.mjs          write both files
//   node scripts/api-docs.mjs --check  fail if either is out of date

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { agentCall, needsRequestId } from "../apps/server/src/agent-policy.ts";
import { isApprovalKind } from "../apps/server/src/approval-notices.ts";
import {
  API_VERSION,
  API_VERSION_HEADER,
  KEY_ERROR_CODES,
  keyError,
  shapeKeyError,
} from "../apps/server/src/key-errors.ts";
import {
  API_PAGE_MAX,
  API_PAGE_SIZE,
  WHOLE,
} from "../apps/server/src/key-pages.ts";
import { REQUEST_ID_HEADER } from "../apps/server/src/key-requests.ts";
import { MCP_TOOL_NAMES, serveMcp } from "../apps/server/src/mcp.ts";
import { ROUTE_RULES } from "../apps/server/src/permissions.ts";
import {
  AUDIT_SOURCES_HEADER,
  agentRowLabel,
  agentTextFields,
  GRANT_ACTIONS,
  grantNeeds,
  holdRule,
  NOTIFICATION_EVENTS,
  notOffered,
  permissions,
  proposalActions,
  roles,
  workOrderMoveAction,
  workOrderMoveKinds,
} from "../packages/session/src/index.ts";
import { SYNC_REGISTRY } from "../packages/sync/src/index.ts";
import { createAnalyzer, createProgram } from "./api-docs/analyze.mjs";
import { renderPage } from "./api-docs/page.mjs";
import { createSchemas } from "./api-docs/schemas.mjs";
import * as authored from "./api-docs/words.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "apps/server/data/api");

const GUIDE = [
  "The promise",
  "Version",
  "Keys",
  "Roles",
  "Proposals and direct writes",
  "Safe repeats",
  "Pages",
  "Errors",
  "Slow down",
  "Audit trail sources",
  "MCP",
  "Events and webhooks",
];

/** @typedef {{ query?: Record<string, any>, is: string, more?: string, file?: string[], has?: string, rows?: Record<string, string>, example?: object }} Words */

/**
 * The calls that become a proposal: the kind of proposal, the type naming what
 * its record's rules refuse, and the ones of those another field causes.
 */
const PROPOSALS = {
  ...Object.fromEntries(
    [...workOrderMoveKinds, "hold", "resume"].map((move) => [
      `POST /api/work-orders/:id/${move}`,
      {
        kind: "status_move",
        move,
        refusals: "WorkOrderError",
        never:
          /asset_missing|location_missing|sub_type|place_fixed|follow_up|priority_changed|schedule_incomplete|shift_|crew_|person_invalid|lead_twice|id_taken/,
      },
    ]),
  ),
  "POST /api/sites/:siteId/work-orders": {
    kind: "create",
    refusals: "WorkOrderError",
    never:
      /place_fixed|follow_up|_changed$|_locked$|not_assigned|waiting_approval|approval_rejected/,
  },
  "PATCH /api/work-orders/:id": {
    kind: "change",
    refusals: "WorkOrderError",
    never: /follow_up|id_taken|not_assigned|waiting_approval|approval_rejected/,
  },
  "POST /api/work-orders/:id/priority": {
    kind: "priority",
    refusals: "WorkOrderError",
    never:
      /asset|location|sub_type|place|follow_up|schedule|shift|crew|person|lead|not_assigned|id_taken|waiting_approval|approval_rejected/,
  },
  "POST /api/sites/:siteId/assets": {
    kind: "asset_create",
    refusals: "AssetError",
    never: /^asset_retired$/,
  },
  "PATCH /api/assets/:id": {
    kind: "asset_change",
    refusals: "AssetError",
    never: /id_taken|created_retired/,
  },
  "POST /api/sites/:siteId/locations": {
    kind: "location_create",
    refusals: "LocationError",
    never: /cycle/,
  },
  "PATCH /api/locations/:id": {
    kind: "location_change",
    refusals: "LocationError",
    never: /id_taken/,
  },
  "POST /api/requests/:id/decision": {
    kind: "triage",
    refusals: "TriageError",
    never: /^work_order_|id_taken/,
  },
  "POST /api/sites/:siteId/meters/:id/readings": {
    kind: "meter_reading",
    refusals: "ReadingError",
  },
  "POST /api/work-orders/:id/comments": {
    kind: "comment",
    refusals: "CommentRefusal",
    never: /not_author|edit_window|withdrawn/,
  },
  "PATCH /api/work-orders/:id/comments/:commentId": {
    kind: "comment_edit",
    refusals: "CommentRefusal",
  },
  "POST /api/sites/:siteId/requests": {
    kind: "request_create",
    refusals: "RequestRaiseError",
    never: /id_taken/,
  },
};

function moveCanRefuse(move, code) {
  switch (code) {
    case "work_order_waiting_approval":
    case "work_order_approval_rejected":
      return move === "start" || move === "resume";
    case "work_order_permit_not_met":
      return move === "start";
    case "work_order_not_assigned":
      return ["start", "complete", "hold", "resume"].includes(move);
    case "work_order_asset_retired":
    case "work_order_checkpoints_undecided":
      return move === "complete";
    case "work_order_closeout_no_checklist":
    case "work_order_closeout_incomplete":
    case "work_order_closeout_unconfirmed":
    case "work_order_media_uploading":
      return move === "complete" || move === "close";
    case "work_order_hold_changed":
      return move === "resume";
    case "work_order_hold_reason_invalid":
      return move === "hold";
    case "work_order_needs_schedule":
      return move === "schedule" || move === "back";
    case "work_order_reason_required":
      return ["back", "cancel", "reopen"].includes(move);
    case "invalid":
      return ["hold", "back", "cancel", "reopen"].includes(move);
    default:
      return true;
  }
}

const BODIES = {
  "POST /api/sites/:siteId/audit/exports": {
    type: "AuditFilter",
    without: ["cursor"],
    optional: true,
  },
  "POST /api/sites/:siteId/labels": { type: "LabelPrintRequest" },
  "POST /api/sync/pull": { type: "PullRequest" },
  "POST /api/work-orders/:id/comments/:commentId/withdraw": { empty: true },
};

/** Answers whose type the route's own code doesn't say. */
const ANSWERS = { "POST /api/sync/pull": "PullResponse" };

const ANY_CALL = {
  401: [["key_refused"], ["person_access_ended"]],
  429: [["too_many_requests", "retry_after"]],
  500: [["internal_error"]],
};

/** Answered before a key is looked at, so none of a key's rules apply. */
const NEEDS_NO_KEY = new Set([
  "/health",
  "/api/health",
  "/api/docs",
  "/api/openapi.json",
]);

const MCP_ROUTE = "POST /api/mcp";
const versionHeader = {
  [API_VERSION_HEADER]: { $ref: `#/components/headers/${API_VERSION_HEADER}` },
};
const openPath = (route) => route.replace(/:(\w+)/g, "{$1}");
const anchor = (text) =>
  text
    .replace(/[{}:]/g, "")
    .replace(/[^A-Za-z0-9_]+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase();

/** One JSON-RPC message to the real MCP server, whose API calls go to `callApi`. */
async function mcp(method, params, callApi) {
  const res = await serveMcp(
    new Request("http://hum.invalid/api/mcp", {
      method: "POST",
      headers: {
        accept: "application/json, text/event-stream",
        "content-type": "application/json",
      },
    }),
    { jsonrpc: "2.0", id: 1, method, params },
    callApi,
  );
  const text = await res.text();
  const data = text.startsWith("{")
    ? text
    : text
        .split("\n")
        .findLast((line) => line.startsWith("data: "))
        ?.slice(6);
  return JSON.parse(data ?? "null").result;
}

/** Each MCP tool as an agent sees it, with the call it makes and which of its values go in the body. */
async function mcpTools(calls) {
  const { tools } = await mcp("tools/list", {}, () => {
    throw new Error("listing the tools called the API");
  });
  const read = [];
  for (const tool of tools) {
    const names = Object.keys(tool.inputSchema.properties);
    const mark = (name) =>
      `00000000-0000-4000-8000-${String(names.indexOf(name)).padStart(12, "0")}`;
    const variants =
      tool.name === "propose_work_order_status"
        ? tool.inputSchema.properties.move.enum
        : [undefined];
    const routes = [];
    let sent;
    for (const move of variants) {
      await mcp(
        "tools/call",
        {
          name: tool.name,
          arguments: Object.fromEntries(
            names.map((n) => [n, n === "move" && move ? move : mark(n)]),
          ),
        },
        async (call) => {
          sent = call;
          return Response.json({});
        },
      );
      const parts = new URL(sent.path, "http://hum.invalid").pathname.split(
        "/",
      );
      const route = calls.find((key) => {
        const [verb, pattern] = key.split(" ");
        const wanted = pattern.split("/");
        return (
          verb === sent.method &&
          wanted.length === parts.length &&
          wanted.every((w, i) =>
            w.startsWith(":")
              ? parts[i].startsWith("00000000-")
              : w === parts[i],
          )
        );
      });
      if (!route)
        throw new Error(
          `The MCP tool ${tool.name} makes a call the reference lacks: ${sent.method} ${sent.path}`,
        );
      routes.push(route);
    }
    read.push({
      name: tool.name,
      title: tool.title,
      description: tool.description,
      routes,
      input: tool.inputSchema,
      body: Object.keys(sent.body ?? {}),
    });
  }
  const listed = read.map((t) => t.name);
  if (listed.join() !== MCP_TOOL_NAMES.join())
    throw new Error("The MCP server lists other tools than MCP_TOOL_NAMES");
  return read;
}

const list = (items, last = "or") =>
  items.length < 2
    ? items.join("")
    : `${items.slice(0, -1).join(", ")} ${last} ${items.at(-1)}`;
const labelOf = (action) => permissions[action].specLabel;
const rolesFor = (actions) =>
  roles.filter((role) =>
    actions.some((a) => permissions[a].allowed.includes(role)),
  );

/** What a key needs for a call: the role, and for a write, how a grant changes it. */
function accessOf(call, rule, proposal, fields) {
  if (proposal) {
    if (proposal.kind === "status_move") {
      const action = workOrderMoveAction[proposal.move];
      const actions = action
        ? [action]
        : [holdRule("planned").action, holdRule("scheduled").action];
      const role = (a) => `“${labelOf(a)}”: ${list(rolesFor([a]))}.`;
      return {
        actions,
        roles: rolesFor(actions),
        words: action
          ? role(action)
          : `For To plan or Planned, ${role(actions[0])} For Scheduled or In progress, ${role(actions[1])} Resume uses the status before the hold.`,
        grants: ["moveWorkOrderStatus"],
        write: `A proposal (202 with \`proposal\`) unless an Admin granted “${agentRowLabel("moveWorkOrderStatus")}” at this site (200 with \`written\`). Planning or editing grants do not cover moves.`,
      };
    }
    const actions = proposalActions(proposal.kind, fields);
    const always = proposal.kind === "create";
    const grants = always
      ? []
      : actions.flatMap((a) =>
          GRANT_ACTIONS.filter((g) => grantNeeds(g) === a),
        );
    return {
      actions,
      roles: rolesFor(actions),
      words:
        actions.length > 1
          ? actions
              .map((a) => {
                const own = fields.filter((f) =>
                  proposalActions(proposal.kind, [f]).includes(a),
                );
                return `“${labelOf(a)}” (${list(rolesFor([a]))}) to change ${list(own.map((f) => `\`${f}\``))}.`;
              })
              .join(" ")
          : `“${labelOf(actions[0])}”: ${list(rolesFor(actions))}.`,
      grants,
      write: always
        ? "Always a proposal: 202 with `proposal`. No grant changes that."
        : `A proposal, 202 with \`proposal\`, unless an Admin granted this agent the required direct writes at the site. Then it is saved at once: 200 with \`written\`.${
            actions.length > 1
              ? " Each changed field needs the grant named for it under Role. If the changed fields need different grants, this call needs each of those grants."
              : ` This change needs the “${agentRowLabel(grants[0])}” grant.`
          }${
            fields.some(
              (f) => proposal.kind === "change" && agentTextFields.includes(f),
            )
              ? ` A change to ${list(agentTextFields.map((f) => `\`${f}\``))} stays a proposal even then.`
              : proposal.kind === "triage"
                ? " An approval stays a proposal even then."
                : ""
          }`,
    };
  }
  const write =
    call === "write_allowed" ? "Needs no proposal and no grant." : undefined;
  switch (rule.kind) {
    case "action":
    case "anyOf": {
      const actions =
        rule.kind === "action" ? [rule.action] : [...rule.actions];
      return {
        actions,
        roles: rolesFor(actions),
        words: actions
          .map((a) => `“${labelOf(a)}”: ${list(rolesFor([a]))}.`)
          .join(" Or "),
        write,
      };
    }
    case "roles":
      return {
        actions: [],
        roles: [...rule.roles],
        words: `${list([...rule.roles])}.`,
        write,
      };
    case "identity":
      return {
        actions: [],
        roles: [],
        words: "Any role. The answer holds only what the caller may see.",
        write,
      };
    default:
      return { actions: [], roles: [], words: "No role.", write };
  }
}

/** Refuses words that name nothing, and things with no words. */
function matched(what, wanted, given, where) {
  const missing = wanted.filter((name) => !given.includes(name));
  const stale = given.filter((name) => !wanted.includes(name));
  if (missing.length + stale.length === 0) return;
  throw new Error(
    [
      missing.length > 0 &&
        `The API reference has no words for ${what}: ${missing.join(", ")}.`,
      stale.length > 0 &&
        `The API reference describes ${what} that ${stale.length > 1 ? "are" : "is"} gone: ${stale.join(", ")}.`,
      `Fix it in ${where}, then run: node scripts/api-docs.mjs`,
    ]
      .filter(Boolean)
      .join("\n"),
  );
}

function sectionsOf(file) {
  const text = fs.readFileSync(path.join(root, file), "utf8");
  return new Map(
    text
      .split(/^## /m)
      .slice(1)
      .map((part) => {
        const end = part.indexOf("\n");
        return [
          part.slice(0, end).trim(),
          part
            .slice(end + 1)
            .split(/^### /m)[0]
            .trim(),
        ];
      }),
  );
}

/** Read once: a test builds the reference several times. @type {ReturnType<typeof createProgram> | undefined} */
let held;
const program = () => {
  held ??= createProgram(root);
  return held;
};

/**
 * The whole reference as one OpenAPI 3.1 document. The rules, words and
 * events can be passed in, so a test can add one the reference lacks.
 */
export async function buildReference({
  rules = ROUTE_RULES,
  areas = authored.AREAS,
  events: every = NOTIFICATION_EVENTS,
  eventWords = authored.EVENTS,
} = {}) {
  // The names a webhook can pick. No answer to a key names an approval's.
  const events = Object.fromEntries(
    Object.entries(every).filter(([name]) => !notOffered.has(name)),
  );
  const analyzer = createAnalyzer(program(), root);
  const { shared, schemaOf } = createSchemas(analyzer.checker, root);
  const served = analyzer.routes();

  const allowed = Object.keys(rules).filter((key) => {
    const [verb, route] = key.split(" ");
    if (!["read", "write_allowed"].includes(agentCall(verb, route)))
      return false;
    const found = served.get(key);
    return !found?.refusesKeys;
  });
  /** @type {Record<string, Words>} */
  const words = Object.assign({}, ...Object.values(areas));
  matched(
    "calls a key can make",
    allowed,
    Object.keys(words),
    "scripts/api-docs/words.mjs (AREAS)",
  );
  matched(
    "events",
    Object.keys(events),
    Object.keys(eventWords),
    "scripts/api-docs/words.mjs (EVENTS)",
  );

  const tools = await mcpTools(allowed);
  const errorCodes = Object.fromEntries(
    KEY_ERROR_CODES.map((code) => {
      const message = keyError(code, {
        max: API_PAGE_MAX,
        retry_after: 12,
      }).message;
      return [
        code,
        code === "too_many_requests"
          ? `retry_after in the body and the Retry-After header both give the seconds to wait. Example message: ${message}`
          : message,
      ];
    }),
  );
  const paths = {};
  for (const [area, calls] of Object.entries(areas))
    for (const [key, said] of Object.entries(calls)) {
      const [verb, route] = key.split(" ");
      paths[openPath(route)] ??= {};
      paths[openPath(route)][verb.toLowerCase()] = operation({
        key,
        area,
        said,
        verb,
        route,
      });
    }

  function operation({ key, area, said, verb, route }) {
    const get = verb === "GET";
    const found = served.get(key);
    if (!found) throw new Error(`${key} has a rule but no route answers it`);
    const proposal = PROPOSALS[key];
    const outside = NEEDS_NO_KEY.has(route);
    const tokenAccess =
      rules[key].kind === "public" && route.startsWith("/api/public/");
    const parameters = pathParameters(route);
    /** @type {Map<number, Map<string, Set<string>>>} */
    const errors = new Map();
    const refuse = (status, code, fields = []) => {
      if (!errors.has(status)) errors.set(status, new Map());
      const codes = errors.get(status);
      codes.set(code, new Set([...(codes.get(code) ?? []), ...fields]));
    };
    /** @type {Map<number, any[]>} */
    const good = new Map();
    const answer = (status, content) =>
      good.set(status, [...(good.get(status) ?? []), content]);

    let inputs = { query: new Set(), headers: new Set() };
    if (key === MCP_ROUTE) {
      answer(200, {
        json: {
          type: "object",
          description:
            "The JSON-RPC answer. A refused tool call has `isError: true` and the refusal's JSON as its text.",
        },
      });
      answer(202, {});
    } else {
      const read = analyzer.answers(found.handler, found.env, verb);
      inputs = analyzer.inputs(read.calls);
      const possible =
        proposal &&
        new Set([
          ...analyzer
            .errorsIn(analyzer.typeNamed(proposal.refusals))
            .codes.filter((c) => !proposal.never?.test(c)),
          ...analyzer.errorsIn(analyzer.typeNamed("AgentProposeError")).codes,
          ...(["complete", "close"].includes(proposal.move)
            ? ["checklist_not_signed"]
            : []),
          "not_found",
        ]);
      for (const one of read.answers) {
        if (!one.type) {
          for (const status of one.status(null)) {
            if (status < 400 && one.body === "none") answer(status, {});
            else if (status < 300) answer(status, { file: true });
            else if (status >= 400 && status !== 401)
              refuse(status, shapeKeyError(status, null).error);
          }
          continue;
        }
        const { others, errors: refusals } = analyzer.errorsIn(one.type);
        for (const code of refusals.length > 0 ? one.codes() : []) {
          if (
            possible &&
            !(KEY_ERROR_CODES.includes(code) && possible.has(code))
          )
            continue;
          if (
            !possible &&
            !get &&
            !KEY_ERROR_CODES.includes(code) &&
            code !== "cursor_refused"
          )
            continue;
          if (proposal?.move && !moveCanRefuse(proposal.move, code)) continue;
          if (
            code === "proposal_client_required" &&
            ![
              "create",
              "change",
              "priority",
              "status_move",
              "request_create",
              "triage",
            ].includes(proposal?.kind)
          )
            continue;
          const fields = refusals
            .filter((t) => analyzer.errorsIn(t).codes.includes(code))
            .flatMap((t) =>
              analyzer.checker.getPropertiesOfType(t).map((p) => p.name),
            )
            .filter((name) => name !== "error" && name !== "message");
          for (const status of one.status(code))
            if (status >= 400 && status !== 401)
              refuse(
                status,
                shapeKeyError(status, { error: code }).error,
                fields,
              );
        }
        const statuses = one.status(null).filter((s) => s < 300 || outside);
        const kept = said.has
          ? others.filter((t) => t.getProperty(said.has))
          : proposal?.kind === "create"
            ? others.filter((t) => !t.getProperty("written"))
            : others;
        const named = ANSWERS[key] && [analyzer.typeNamed(ANSWERS[key])];
        for (const status of statuses)
          for (const type of named ?? kept)
            answer(status, { json: schemaOf(type) });
      }
    }

    if (!outside) {
      if (found.gated) {
        refuse(404, "not_found");
        const rule = rules[key];
        if (
          rule.kind !== "action" ||
          !["readSiteRecords", "readPurchases"].includes(rule.action)
        )
          refuse(403, "role_refused");
      }
    }
    const body = bodyOf(key);
    if (body) refuse(415, "unsupported_media_type");
    const repeats = needsRequestId(verb, route);
    if (repeats) {
      refuse(400, "request_id_required");
      refuse(400, "request_id_invalid");
      refuse(409, "request_id_reused");
      refuse(404, "not_found");
      refuse(403, "role_refused");
      if (proposal && proposal.kind !== "create") refuse(403, "grant_ended");
      parameters.push({
        name: REQUEST_ID_HEADER,
        in: "header",
        required: true,
        description:
          "Your own ID for this write: 1 to 128 visible ASCII characters with no spaces. Send the same one to repeat the same request safely.",
        schema: { type: "string", minLength: 1, maxLength: 128 },
      });
    }

    const query = said.query ?? {};
    const pages =
      get &&
      !outside &&
      !WHOLE.has(route) &&
      [...good.values()].flat().some((a) => a.json && holdsList(a.json));
    matched(
      `query values of ${key}`,
      [...inputs.query].filter(
        (name) => !get || !["limit", "cursor", "before"].includes(name),
      ),
      Object.keys(query),
      "scripts/api-docs/words.mjs (AREAS)",
    );
    for (const [
      name,
      { schema, description, required = false },
    ] of Object.entries(query))
      parameters.push({ name, in: "query", required, description, schema });
    if (inputs.headers.has("range"))
      parameters.push({
        name: "Range",
        in: "header",
        required: false,
        description: "The bytes wanted, such as `bytes=0-65535`.",
        schema: { type: "string" },
      });
    if (inputs.headers.has("if-none-match"))
      parameters.push({
        name: "If-None-Match",
        in: "header",
        required: false,
        description:
          "The last response's `ETag`. If it still matches, Hum returns 304 with no body.",
        schema: { type: "string" },
      });
    if (inputs.headers.has(AUDIT_SOURCES_HEADER))
      parameters.push({
        name: "X-Hum-Audit-Sources",
        in: "header",
        required: false,
        description:
          "Comma-separated audit source names your client understands. Include `Integration` and `Automation rule` to read or filter by those names. Otherwise Hum uses `Agent` and `Hum` for them. CSV always uses the exact names.",
        schema: { type: "string" },
      });
    if (get && !outside && !WHOLE.has(route)) {
      for (const code of [
        "page_limit_invalid",
        "cursor_invalid",
        "cursor_expired",
      ])
        refuse(400, code, code === "page_limit_invalid" ? ["max"] : []);
      parameters.push(
        {
          name: "limit",
          in: "query",
          required: false,
          description:
            "How many items a page holds when the response contains a list.",
          schema: {
            type: "integer",
            minimum: 1,
            maximum: API_PAGE_MAX,
            default: API_PAGE_SIZE,
          },
        },
        {
          name: "cursor",
          in: "query",
          required: false,
          description: "`next_cursor` from the page before, for the next one.",
          schema: { type: "string" },
        },
      );
    }
    if (key !== "GET /api/mcp" && good.size === 0)
      throw new Error(`${key}: found no answer that succeeds`);

    const access = accessOf(
      agentCall(verb, route),
      rules[key],
      proposal,
      body?.fields ?? [],
    );
    if (outside) access.words = "No key and no role.";
    else if (tokenAccess)
      access.words =
        "No site role. The link token grants access to its own record.";
    else if (route.startsWith("/api/mcp"))
      access.words = "Any role. Each tool call needs what its own call needs.";
    return {
      operationId: anchor(key),
      tags: [area],
      summary: said.is,
      ...(said.more && { description: said.more }),
      ...(outside && { security: [] }),
      ...(tokenAccess && { security: [{}, { key: [] }] }),
      ...(parameters.length > 0 && { parameters }),
      ...(body && {
        requestBody: {
          required: body.required,
          content: { "application/json": { schema: body.schema } },
        },
      }),
      responses: {
        ...Object.fromEntries(
          [...good]
            .sort(([a], [b]) => a - b)
            .map(([status, answers]) => [
              status,
              {
                ...success(status, answers, said, pages),
                ...(!outside && { headers: versionHeader }),
              },
            ]),
        ),
        ...Object.fromEntries(
          [...errors]
            .sort(([a], [b]) => a - b)
            .map(([status, codes]) => [status, refusal(codes, tokenAccess)]),
        ),
        ...(!outside &&
          Object.fromEntries(
            Object.keys(ANY_CALL).map((status) => [
              status,
              { $ref: `#/components/responses/${status}` },
            ]),
          )),
        ...(key === MCP_ROUTE && {
          400: rpcRefusal(
            "Invalid JSON-RPC message. A batch gives code -32600. Invalid JSON gives -32700.",
          ),
          413: rpcRefusal(
            "The JSON-RPC request exceeds the body size limit.",
            [-32000],
          ),
        }),
      },
      "x-hum-access": access,
      ...(tools.some((t) => t.routes.includes(key)) && {
        "x-hum-mcp-tools": tools
          .filter((t) => t.routes.includes(key))
          .map((t) => t.name),
      }),
    };
  }

  function bodyOf(key) {
    if (key === MCP_ROUTE)
      return {
        required: true,
        fields: [],
        schema: {
          type: "object",
          description:
            "One JSON-RPC 2.0 message, as MCP defines it, such as `tools/list` or `tools/call`.",
        },
      };
    if (PROPOSALS[key]) {
      const tool = tools.find(
        (t) =>
          t.routes.includes(key) &&
          (PROPOSALS[key].kind !== "meter_reading" ||
            t.name === "propose_meter_reading"),
      );
      if (!tool)
        throw new Error(`${key} has no MCP tool to read its body from`);
      const { properties, required } = tool.input;
      const move = PROPOSALS[key].move;
      if (move) {
        const fields =
          move === "resume"
            ? ["hold_id"]
            : move === "hold"
              ? ["from", "reason_key", "note"]
              : ["from"];
        const names = [...fields, "reason", "sources", "accept_proposal"];
        return {
          required: true,
          fields,
          schema: {
            type: "object",
            additionalProperties: false,
            properties: Object.fromEntries(
              names.map((n) => [n, properties[n]]),
            ),
            required: names.filter(
              (n) => !["sources", "note", "accept_proposal"].includes(n),
            ),
          },
        };
      }
      const fields = tool.body.filter(
        (name) => !["reason", "sources", "accept_proposal"].includes(name),
      );
      const schema = {
        type: "object",
        properties: Object.fromEntries(
          tool.body.map((name) => [name, properties[name]]),
        ),
        required: required.filter((name) => tool.body.includes(name)),
      };
      if (PROPOSALS[key].kind !== "meter_reading")
        return { required: true, fields, schema };

      const signed = tools.find((t) => t.name === "submit_fixed_meter_reading");
      if (!signed?.routes.includes(key))
        throw new Error(`${key} has no signed reading MCP tool`);
      return {
        required: true,
        fields,
        schema: {
          oneOf: [
            {
              ...schema,
              title: "Ordinary program reading",
              additionalProperties: false,
            },
            {
              title: "Signed fixed integration reading",
              type: "object",
              additionalProperties: false,
              properties: Object.fromEntries(
                signed.body.map((name) => [
                  name,
                  signed.input.properties[name],
                ]),
              ),
              required: signed.input.required.filter((name) =>
                signed.body.includes(name),
              ),
            },
          ],
        },
      };
    }
    const own = BODIES[key];
    if (!own) return null;
    if (own.empty) return { required: true, schema: { type: "object" } };
    const { $ref } = schemaOf(analyzer.typeNamed(own.type));
    if (!own.without) return { required: true, schema: { $ref } };
    const { properties, ...rest } = shared[$ref.split("/").at(-1)];
    return {
      required: !own.optional,
      schema: {
        ...rest,
        properties: Object.fromEntries(
          Object.entries(properties).filter(([n]) => !own.without.includes(n)),
        ),
      },
    };
  }

  function follow(schema) {
    return schema.$ref ? shared[schema.$ref.split("/").at(-1)] : schema;
  }
  /** Whether a page can be cut from this answer: it holds a list, at any depth of objects. */
  function holdsList(schema, seen = new Set()) {
    const at = follow(schema);
    if (seen.has(at)) return false;
    seen.add(at);
    if (at.anyOf) return at.anyOf.some((s) => holdsList(s, seen));
    return Object.values(at.properties ?? {}).some(
      (p) => follow(p).type === "array" || holdsList(p, seen),
    );
  }

  function success(status, answers, said, pages) {
    const content = {};
    if (answers.some((a) => a.file)) {
      if (!said.file)
        throw new Error(
          `${said.is} answers with a file: name its types in words.mjs`,
        );
      for (const type of said.file)
        content[type] = {
          schema:
            type === "application/json"
              ? { type: "object" }
              : { type: "string", format: "binary" },
        };
    }
    const json = answers.flatMap((a) => (a.json ? [a.json] : []));
    const texts = [...new Set(json.map((s) => JSON.stringify(s)))];
    if (texts.length > 0) {
      let options = texts.map((t) => JSON.parse(t));
      if (said.has)
        options = options.filter(
          (o) =>
            options.length === 1 ||
            !(
              o.properties?.[said.has]?.type === "string" &&
              !o.properties[said.has].enum
            ),
        );
      let schema = options.length === 1 ? options[0] : { anyOf: options };
      if (said.rows) {
        for (const [field, table] of Object.entries(said.rows)) {
          shared[`${table}_row`] ??= {
            type: "object",
            description: `A \`${table}\` row, as Hum stores it.`,
            properties: { ...authored.ROWS[table], ...authored.ADDED[table] },
          };
          schema.properties[field] = {
            type: "array",
            items: { $ref: `#/components/schemas/${table}_row` },
          };
        }
      }
      if (pages)
        schema = {
          allOf: [
            schema,
            {
              type: "object",
              properties: {
                next_cursor: {
                  type: ["string", "null"],
                  description:
                    "Send it back as `cursor` for the next page. Null on the last one.",
                },
              },
            },
          ],
        };
      content["application/json"] = {
        schema,
        ...(status === 200 && said.example && { example: said.example }),
      };
    }
    const why = {
      200: "Done.",
      202:
        said === words[MCP_ROUTE]
          ? "Notification accepted. No response body."
          : "Accepted: it isn't finished yet.",
      206: "The part of the file asked for.",
      304: "The file is unchanged.",
    };
    return {
      description:
        status === 503 ? "Something is wrong." : (why[status] ?? "Done."),
      ...(Object.keys(content).length > 0 && { content }),
    };
  }

  function rpcRefusal(description, codes) {
    return {
      description,
      headers: versionHeader,
      "x-hum-rpc-error": true,
      content: {
        "application/json": {
          schema: {
            type: "object",
            required: ["jsonrpc", "error", "id"],
            properties: {
              jsonrpc: { const: "2.0" },
              id: { type: ["null", "string", "number"] },
              error: {
                type: "object",
                required: ["code", "message"],
                properties: {
                  code: { type: "integer", ...(codes && { enum: codes }) },
                  message: { type: "string" },
                },
              },
            },
          },
        },
      },
    };
  }

  function refusal(codes, tokenAccess = false) {
    const keyed = { $ref: "#/components/schemas/Error" };
    return {
      description: [...codes.keys()]
        .map((code) => `\`${code}\`: ${errorCodes[code]}`)
        .join("\n\n"),
      content: {
        "application/json": {
          schema: tokenAccess
            ? {
                anyOf: [
                  keyed,
                  {
                    type: "object",
                    description:
                      "Refusal when called with the link token alone.",
                    properties: { error: { type: "string" } },
                    required: ["error"],
                  },
                ],
              }
            : keyed,
        },
      },
      headers: versionHeader,
      "x-hum-errors": [...codes].map(([code, fields]) => ({
        code,
        ...(fields.size > 0 && { fields: [...fields].sort() }),
      })),
    };
  }

  const guide = sectionsOf("docs/api-version-1.md");
  for (const heading of GUIDE)
    if (!guide.has(heading))
      throw new Error(`docs/api-version-1.md has no “${heading}” section`);
  const changes = sectionsOf("docs/api-changelog.md");
  if ([...changes.keys()].at(-1) !== `Version ${API_VERSION}`)
    throw new Error(
      `docs/api-changelog.md must start, at its end, with “Version ${API_VERSION}”`,
    );

  if (shared.SyncedRow)
    shared.SyncedRow.properties.table = {
      type: "string",
      enum: SYNC_REGISTRY.map((entry) => entry.table).sort(),
      description:
        "The kind of record. `row` holds its fields as Hum stores them.",
    };
  const reference = {
    openapi: "3.1.0",
    info: {
      title: "Hum API",
      version: API_VERSION,
      description: GUIDE.map(
        (heading) => `## ${heading}\n\n${guide.get(heading)}`,
      ).join("\n\n"),
    },
    servers: [{ url: "/", description: "This Hum" }],
    security: [{ key: [] }],
    tags: Object.keys(areas).map((name) => ({ name })),
    paths,
    components: {
      securitySchemes: {
        key: { type: "http", scheme: "bearer", description: "An agent's key." },
      },
      responses: Object.fromEntries(
        Object.entries(ANY_CALL).map(([status, all]) => [
          status,
          {
            ...refusal(
              new Map(all.map(([code, ...fields]) => [code, new Set(fields)])),
            ),
            "x-hum-status": Number(status),
          },
        ]),
      ),
      headers: {
        [API_VERSION_HEADER]: {
          description: "API version on responses to calls made with a key.",
          schema: { type: "string", enum: [API_VERSION] },
        },
      },
      schemas: {
        Error: {
          type: "object",
          description:
            "Every refusal. Some carry more fields, named with each error.",
          properties: {
            error: {
              type: "string",
              enum: KEY_ERROR_CODES,
              description: "A stable code to act on.",
            },
            message: { type: "string", description: "Plain words to show." },
          },
          required: ["error", "message"],
          additionalProperties: true,
        },
        ...Object.fromEntries(
          Object.entries(shared).sort(([a], [b]) => (a < b ? -1 : 1)),
        ),
      },
    },
    "x-hum-errors": Object.entries(errorCodes).map(([code, message]) => ({
      code,
      message,
    })),
    "x-hum-mcp-tools": tools.map(
      ({ name, title, description, routes, input }) => ({
        name,
        title,
        description,
        ...(routes.length === 1 ? { call: routes[0] } : { calls: routes }),
        input,
      }),
    ),
    "x-hum-events": Object.entries(events).map(([name, { record }]) => ({
      name,
      description: eventWords[name],
      record: [record].flat(),
      ...(isApprovalKind(name) && { webhook_only: true }),
    })),
    "x-hum-changelog": [...changes].map(([title, text]) => ({ title, text })),
  };
  return reference;

  function pathParameters(route) {
    const parts = route.split("/").slice(1);
    return parts.flatMap((part, i) => {
      if (!part.startsWith(":")) return [];
      const name = part.slice(1);
      const before = parts[i - 1];
      const [description, schema] =
        authored.PATH_WORDS[name] ??
        authored.PATH_WORDS[`${parts[i - 2]}/${before}`] ??
        authored.PATH_WORDS[before] ??
        [];
      if (!description)
        throw new Error(
          `${route}: say what {${name}} is in scripts/api-docs/words.mjs (PATH_WORDS)`,
        );
      return [{ name, in: "path", required: true, description, schema }];
    });
  }
}

export async function buildFiles() {
  const reference = await buildReference();
  return {
    "openapi.json": `${JSON.stringify(reference, null, 1)}\n`,
    "reference.html": renderPage(reference),
  };
}

/** The files a rebuild would change. @param {Record<string, string>} files */
export const outOfDate = (files) =>
  Object.keys(files).filter((name) => {
    const file = path.join(out, name);
    return (
      !fs.existsSync(file) || fs.readFileSync(file, "utf8") !== files[name]
    );
  });

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = await buildFiles();
  const stale = outOfDate(files);
  if (process.argv.includes("--check")) {
    if (stale.length > 0) {
      console.error(
        `The API reference is out of date (${stale.join(", ")}). Run: node scripts/api-docs.mjs`,
      );
      process.exit(1);
    }
  } else {
    fs.mkdirSync(out, { recursive: true });
    for (const name of stale)
      fs.writeFileSync(path.join(out, name), files[name]);
    console.log(
      stale.length > 0 ? `Wrote ${stale.join(" and ")}` : "Already up to date",
    );
  }
}
