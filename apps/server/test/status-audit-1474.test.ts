import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import { forReader } from "@hum/i18n/server";
import { t } from "@hum/i18n/session";
import {
  AGENT_WRITES_HEADER,
  agentWrites,
  type HoldReason,
  type Role,
  statusProposalFields,
} from "@hum/session";
import { createAgentsService } from "../src/agents.ts";
import { createApp } from "../src/app.ts";
import { showValue } from "../src/audit-columns.ts";
import { REVIEW_UNDO_GRACE_MS } from "../src/undo-time.ts";
import {
  callHeaders,
  noCloseOutRequired,
  PASSWORD,
  readyToSchedule,
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

type Headers = Record<string, string>;
type StatusField = (typeof statusProposalFields)[number];
// biome-ignore lint/suspicious/noExplicitAny: answers are read as JSON
type Answer = any;

const ENV = { incoming: { socket: { remoteAddress: "192.0.2.10" } } };
const WHY = "Agent’s own words";

/** What a program asks for, and what a person makes of it. */
interface Move {
  kind: "plan" | "hold" | "cancel" | "back" | "reopen";
  at?: "in_progress" | "closed";
  sends?: { reason_key: string; note?: string };
  edits: Record<string, string | null>;
}

describe("a proposed status move in the audit trail (#1474)", () => {
  let h: SyncHarness;
  let app: ReturnType<typeof createApp>;
  let proposals: ReturnType<typeof services>["agentProposals"];
  let clock = Date.now();
  let north: string;
  let bay: string;
  /** The key of the reason the site added. */
  let crane: string;
  const ids = new Map<string, string>();
  const who = new Map<string, Headers>();
  const as = (name: string) => who.get(name) as Headers;

  async function call(
    headers: Headers,
    method: string,
    path: string,
    body?: unknown,
  ): Promise<{ status: number; body: Answer }> {
    const res = await app.request(
      `http://hum.test${path}`,
      {
        method,
        headers: {
          ...callHeaders(headers),
          [AGENT_WRITES_HEADER]: agentWrites.join(","),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      },
      ENV,
    );
    const text = await res.text();
    const json = res.headers.get("content-type")?.includes("json");
    return { status: res.status, body: json ? JSON.parse(text) : text };
  }

  async function done(...args: Parameters<typeof call>): Promise<Answer> {
    const res = await call(...args);
    assert.ok(res.status < 300, `${args[2]}: ${JSON.stringify(res)}`);
    return res.body;
  }

  async function staff(name: string, roles: Role[], site = north) {
    const person = await h.person(`${name} Sample`);
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site,
        person_id: person,
        roles,
      }),
    );
    ids.set(name, person);
    who.set(name, h.bearer((await h.signIn(person)).token));
  }

  async function program(name: string, roles: Role[], site = north) {
    const added = await done(as("Ada"), "POST", "/api/agents", {
      name,
      kind: "agent",
      acts_for_id: null,
      sites: [{ site_id: site, roles }],
      company_role: null,
    });
    ids.set(name, added.agent.id);
    who.set(name, { authorization: `Bearer ${added.key.key}` });
  }

  /** The site's list with `change` made to it. */
  async function reasons(change: (rows: HoldReason[]) => object[]) {
    const path = `/api/sites/${north}/hold-reasons`;
    const now = await done(as("Priya"), "GET", path);
    const saved = await done(as("Priya"), "PUT", path, {
      version: now.version,
      reasons: change(now.reasons),
    });
    return saved.reasons as HoldReason[];
  }
  const row = (r: HoldReason) => ({
    key: r.key,
    name: r.name,
    retired: r.retired_at !== null,
  });

  before(async () => {
    const now = () => clock;
    h = await startSyncHarness({ now });
    const { relay: _, ...rest } = services(
      h.appPool,
      undefined,
      undefined,
      now,
    );
    proposals = rest.agentProposals;
    app = createApp({
      checkDatabase: async () => ({ version: "test" }),
      services: {
        ...rest,
        agents: createAgentsService({
          pool: h.appPool,
          callsPerMinute: 10_000,
        }),
      },
    });
    who.set("Ada", h.bearer((await h.signIn(h.admin)).token));
    north = (await h.createSite("North Works", [])).id;
    const south = (await h.createSite("South Works", [])).id;
    bay = await withActor(
      h.pool,
      h.admin,
      async (tx) =>
        (await createRecord(tx, "location", { site_id: north, name: "Bay 2" }))
          .id,
    );
    await noCloseOutRequired(h.pool, north);
    await staff("Priya", ["Planner", "Supervisor", "Admin"]);
    await staff("Mara", ["Manager"]);
    await staff("Tess", ["Technician"]);
    await staff("Vic", ["Viewer"]);
    await staff("Rae", ["Requester"]);
    await staff("Sol", ["Admin"], south);
    await program("Watch", ["Planner", "Supervisor"]);
    await program("Shift Log", ["Planner", "Supervisor"]);
    await program("Lookout", ["Viewer"]);
    await program("Chief", ["Manager"]);
    await program("Southerner", ["Manager"], south);
    await done(as("Ada"), "PUT", `/api/agents/${ids.get("Shift Log")}/grants`, {
      site_id: north,
      action: "moveWorkOrderStatus",
      on: true,
    });
    const saved = await reasons((rows) => [
      ...rows.map(row),
      { key: null, name: "Waiting for crane", retired: false },
    ]);
    crane = saved.at(-1)?.key ?? "";
  });
  after(() => h?.close());

  async function order(at?: Move["at"]): Promise<string> {
    const made = await done(
      as("Priya"),
      "POST",
      `/api/sites/${north}/work-orders`,
      {
        asset_id: null,
        location_id: bay,
        title: "Check the guard",
        work_type: "corrective",
        sub_type_id: null,
        description: null,
        estimated_hours: 2,
        urgency: "normal",
      },
    );
    const id = made.work_order.id;
    const steps = [
      ["plan", "approved"],
      ["schedule", "planned"],
      ["start", "scheduled"],
      ["complete", "in_progress"],
      ["close", "complete"],
    ].slice(0, at === "closed" ? 5 : at ? 3 : 0);
    if (at)
      await done(as("Priya"), "PATCH", `/api/work-orders/${id}`, {
        lead_id: ids.get("Priya"),
      });
    for (const [kind, from] of steps) {
      if (kind === "schedule") await readyToSchedule(h.pool, h.admin, id);
      await done(as("Priya"), "POST", `/api/work-orders/${id}/${kind}`, {
        from,
      });
    }
    return id;
  }

  const send = (id: string, move: Move, by = "Watch") =>
    done(as(by), "POST", `/api/work-orders/${id}/${move.kind}`, {
      from: move.at ?? "to_plan",
      reason: WHY,
      ...move.sends,
    });

  async function confirm(proposal: string, edits?: Move["edits"]) {
    const path = `/api/agent-proposals/${proposal}`;
    const { seen } = (await done(as("Priya"), "GET", path)).proposal;
    await done(as("Priya"), "POST", `${path}/confirm`, {
      seen,
      ...(edits ? { edits } : {}),
    });
  }

  const pastUndo = async () => {
    clock += REVIEW_UNDO_GRACE_MS + 1;
    await proposals.finalizeDue();
  };

  /** Each Activity entry about the proposal, newest first: its fields as [name, was, now]. */
  async function trail(id: string, by = "Priya") {
    const { entries } = await done(
      as(by),
      "GET",
      `/api/sites/${north}/audit?record=${id}&table=work_order`,
    );
    return (entries as Answer[])
      .filter((e) => e.action.startsWith("Agent proposal"))
      .map((e) => ({
        action: e.action,
        fields: e.fields.map((f: Answer) => [f.name, f.before, f.after]),
      }));
  }

  /** The entry a program's proposal makes, by the move it asks for. */
  const made = (...fields: [string, string | null, string][]) => ({
    action: `Agent proposal made · ${fields.length} field${fields.length === 1 ? "" : "s"}`,
    fields: [...fields, ["Agent’s reason", null, WHY]],
  });

  // Every field a move can propose, its value from a program and from a person
  // who edits it, and the words both have in the trail. A new field needs its
  // case here, and its place in STATUS_MOVE_COLUMNS (src/audit.ts).
  const CASES: Record<
    StatusField,
    () => { move: Move; name: string; proposed: string; saved: string }[]
  > = {
    status: () => [
      {
        move: {
          kind: "plan",
          edits: { status: "on_hold", reason_key: "parts" },
        },
        name: "Status",
        proposed: "Planned",
        saved: "On hold",
      },
    ],
    move_reason: () =>
      (
        [
          ["cancel", undefined, "cancelled"],
          ["back", "in_progress", "scheduled"],
          ["reopen", "closed", "in_progress"],
        ] as const
      ).map(([kind, at, status]) => ({
        move: { kind, at, edits: { status, move_reason: `Not a ${kind}` } },
        name: "Reason",
        proposed: WHY,
        saved: `Not a ${kind}`,
      })),
    reason_key: () => [
      {
        move: {
          kind: "hold",
          sends: { reason_key: "parts" },
          edits: { status: "on_hold", reason_key: crane, note: null },
        },
        name: "Hold reason",
        proposed: "Waiting for parts",
        saved: "Waiting for crane",
      },
      {
        move: {
          kind: "hold",
          sends: { reason_key: crane },
          edits: { status: "on_hold", reason_key: "vendor", note: null },
        },
        name: "Hold reason",
        proposed: "Waiting for crane",
        saved: "Waiting for vendor",
      },
    ],
    note: () => [
      {
        move: {
          kind: "hold",
          sends: { reason_key: "parts", note: "Seal due Friday" },
          edits: {
            status: "on_hold",
            reason_key: "parts",
            note: "Seal due Monday",
          },
        },
        name: "Note",
        proposed: "Seal due Friday",
        saved: "Seal due Monday",
      },
    ],
  };

  it("has a case for every field a move can propose", () => {
    assert.deepEqual(Object.keys(CASES), [...statusProposalFields]);
  });

  for (const field of statusProposalFields)
    it(`gives ${field} its words when made, confirmed, edited, rejected, sent back and closed`, async () => {
      for (const { move, name, proposed, saved } of CASES[field]()) {
        const value = (entry: Answer) =>
          entry.fields.find((f: Answer) => f[0] === name);
        for (const step of [
          "confirmed",
          "edited",
          "rejected",
          "back to waiting",
          "closed",
        ]) {
          const id = await order(move.at);
          const { proposal } = await send(id, move);
          const path = `/api/agent-proposals/${proposal.id}`;
          if (step === "rejected")
            await done(as("Priya"), "POST", `${path}/reject`, {
              reason: "Not today",
            });
          // No route closes a proposed move yet; the trail reads one that is.
          else if (step === "closed")
            await withActor(h.pool, h.admin, (tx) =>
              updateRecord(tx, "agent_proposal", proposal.id, {
                status: "closed",
                closed_as: "cancelled",
                decided_by: ids.get("Priya"),
                decided_at: new Date(clock),
              }),
            );
          else
            await confirm(
              proposal.id,
              step === "edited" ? move.edits : undefined,
            );
          if (step === "back to waiting") {
            const next = move.at === "closed" ? "reopen" : "cancel";
            await done(as("Priya"), "POST", `/api/work-orders/${id}/${next}`, {
              from: move.at ?? "approved",
              reason: "Priya was first",
            });
          }
          await pastUndo();

          const [last, first, ...others] = await trail(id);
          const at = `${field}, ${move.kind}, ${step}`;
          assert.deepEqual(others, [], at);
          assert.equal(value(first)?.[2], proposed, at);
          assert.ok(last?.action.startsWith(`Agent proposal ${step}`), at);
          assert.deepEqual(
            value(last),
            step === "confirmed"
              ? [name, null, proposed]
              : step === "edited"
                ? [name, proposed, saved]
                : undefined,
            at,
          );
        }
      }
    });

  async function checkTrail(
    id: string,
    entries: { action: string; fields: (string | null)[][] }[],
  ) {
    assert.deepEqual(await trail(id), entries);
    const page = await done(
      as("Mara"),
      "GET",
      `/api/sites/${north}/audit?record=${id}`,
    );
    assert.deepEqual(
      page.entries
        .filter((e: Answer) => e.action.startsWith("Agent proposal"))
        .map((e: Answer) => ({
          action: e.action,
          fields: e.fields.map((f: Answer) => [f.name, f.before, f.after]),
        })),
      entries,
    );
    const csv: string = await done(
      as("Mara"),
      "POST",
      `/api/sites/${north}/audit/exports`,
      { record: id },
    );
    for (const { action, fields } of entries)
      assert.deepEqual(
        csv
          .split("\r\n")
          .filter((line) => line.includes(`"${action}"`))
          .map((line) => line.split('","').slice(-5, -2)),
        fields.map((cells) => cells.map((c) => c ?? "")),
        action,
      );
  }

  for (const toHold of [true, false])
    it(`shows an edit from ${toHold ? "Plan to Hold" : "Hold to Plan"} only in the authorized trail`, async () => {
      const id = await order();
      const note = "Crane booked for Tuesday";
      const move: Move = toHold
        ? {
            kind: "plan",
            edits: { status: "on_hold", reason_key: crane, note },
          }
        : {
            kind: "hold",
            sends: { reason_key: "parts", note },
            edits: { status: "planned" },
          };
      const { proposal } = await send(id, move);
      await confirm(proposal.id, move.edits);
      await pastUndo();

      // Only proposed fields have outcomes in the program's own readback.
      const mine = await done(as("Watch"), "GET", "/api/agent-proposals/mine");
      const own = mine.proposals.find((p: Answer) => p.id === proposal.id);
      assert.equal(own.state, "edited");
      assert.deepEqual(
        own.fields.map((f: Answer) => [f.field, f.saved, f.outcome]),
        toHold
          ? [["status", "on_hold", "edited"]]
          : [
              ["status", "planned", "edited"],
              ["reason_key", null, "edited"],
              ["note", null, "edited"],
            ],
      );

      const reason = toHold ? "Waiting for crane" : "Waiting for parts";
      const edited = {
        action: "Agent proposal edited · Status, Hold reason and Note",
        fields: [
          ["Proposed by", null, "Watch"],
          [
            "Status",
            ...(toHold ? ["Planned", "On hold"] : ["On hold", "Planned"]),
          ],
          ["Hold reason", toHold ? null : reason, toHold ? reason : null],
          ["Note", toHold ? null : note, toHold ? note : null],
        ],
      };
      await checkTrail(id, [
        edited,
        toHold
          ? made(["Status", "To plan", "Planned"])
          : made(
              ["Status", "To plan", "On hold"],
              ["Hold reason", null, reason],
              ["Note", null, note],
            ),
      ]);
      assert.deepEqual((await trail(id, "Lookout"))[0], edited);

      const path = `/api/sites/${north}/audit`;
      for (const [res, status] of [
        [
          await call(as("Sol"), "GET", `${path}?record=${id}&table=work_order`),
          404,
        ],
        [await call(as("Lookout"), "GET", `${path}?record=${id}`), 403],
        [
          await call(as("Lookout"), "POST", `${path}/exports`, { record: id }),
          403,
        ],
      ] as const) {
        assert.equal(res.status, status);
        for (const word of [reason, note, WHY])
          assert.ok(!JSON.stringify(res.body).includes(word));
      }

      await forReader("pseudo", async () => {
        const { entries } = await done(
          as("Chief"),
          "GET",
          `${path}?record=${id}`,
        );
        const decision = entries.find(
          (e: Answer) => e.fields[0]?.after === "Watch",
        );
        const translated = toHold
          ? reason
          : t("session.work-order-time.DEFAULT_HOLD_REASONS");
        assert.deepEqual(decision.fields.slice(2), [
          {
            name: t("session.statusMove.reason_key"),
            before: toHold ? null : translated,
            after: toHold ? translated : null,
          },
          {
            name: t("session.statusMove.note"),
            before: toHold ? null : note,
            after: toHold ? note : null,
          },
        ]);
      });
    });

  it("reads whole entries the same in Activity, the audit page and the export, and says what a grant wrote", async () => {
    const hold: Move = {
      kind: "hold",
      sends: { reason_key: crane, note: "Crane out of service" },
      edits: { status: "on_hold", reason_key: "vendor", note: null },
    };
    const id = await order();
    const { proposal } = await send(id, hold);
    await confirm(proposal.id, hold.edits);
    await pastUndo();
    const entries = [
      {
        action: "Agent proposal edited · Status, Hold reason and Note",
        fields: [
          ["Proposed by", null, "Watch"],
          ["Status", null, "On hold"],
          ["Hold reason", "Waiting for crane", "Waiting for vendor"],
          ["Note", "Crane out of service", null],
        ],
      },
      made(
        ["Status", "To plan", "On hold"],
        ["Hold reason", null, "Waiting for crane"],
        ["Note", null, "Crane out of service"],
      ),
    ];
    await checkTrail(id, entries);

    // Under a grant there is no proposal: the order's own entry says why.
    const direct = await order();
    await send(direct, hold, "Shift Log");
    assert.deepEqual(await trail(direct), []);
    const written = await done(
      as("Priya"),
      "GET",
      `/api/sites/${north}/audit?record=${direct}&table=work_order`,
    );
    assert.deepEqual(
      [written.entries[0].action, written.entries[0].reason],
      ["Put on hold", "Waiting for crane"],
    );
  });

  it("keeps a hold reason's name as it was when the site renames or retires it, in the reader's language", async () => {
    const before = await order();
    await send(before, {
      kind: "hold",
      sends: { reason_key: crane },
      edits: {},
    });
    const starter = await order();
    await send(starter, {
      kind: "hold",
      sends: { reason_key: "information" },
      edits: {},
    });
    const name = async (id: string) =>
      (await trail(id))
        .at(-1)
        ?.fields.find((f: Answer) => f[0] === "Hold reason")[2];
    await reasons((rows) =>
      rows.map((r) => ({
        ...row(r),
        ...(r.key === crane ? { name: "Waiting for lifting gear" } : {}),
        ...(r.key === "information" ? { name: "Waiting for drawings" } : {}),
      })),
    );
    const renamed = await order();
    await send(renamed, {
      kind: "hold",
      sends: { reason_key: crane },
      edits: {},
    });
    await reasons((rows) =>
      rows.map((r) => ({ ...row(r), retired: r.key === crane })),
    );
    assert.equal(await name(before), "Waiting for crane");
    assert.equal(await name(starter), "Waiting for information");
    assert.equal(await name(renamed), "Waiting for lifting gear");

    // Hum's own words follow the reader; a name the site typed doesn't.
    const fields = (id: string) =>
      forReader("pseudo", async () => {
        const { entries } = await done(
          as("Priya"),
          "GET",
          `/api/sites/${north}/audit?record=${id}&table=work_order`,
        );
        return entries[0].fields.map((f: Answer) => f.after);
      });
    const [status, own, why] = await fields(starter);
    assert.notEqual(status, "On hold");
    assert.notEqual(own, "Waiting for information");
    assert.notEqual(own, "information");
    assert.equal(why, WHY);
    assert.equal((await fields(before))[1], "Waiting for crane");
  });

  it("shows typed words as plain text, and still refuses a column or reason it doesn't know", async () => {
    const typed = '=1+1 <b onclick="x()">Seal</b>';
    const id = await order();
    await send(id, {
      kind: "hold",
      sends: { reason_key: "parts", note: typed },
      edits: {},
    });
    const [entry] = await trail(id);
    assert.deepEqual(
      entry?.fields.find((f: Answer) => f[0] === "Note"),
      ["Note", null, typed],
    );
    const csv: string = await done(
      as("Mara"),
      "POST",
      `/api/sites/${north}/audit/exports`,
      { record: id },
    );
    assert.ok(
      csv.includes(`"Note","","'=1+1 <b onclick=""x()"">Seal</b>"`),
      "a spreadsheet reads it as text",
    );
    const context = {
      names: new Map(),
      timeZone: "UTC",
      entry: {},
      actor: { id: "", name: "" },
      holdReasons: [],
    };
    assert.throws(
      () => showValue("work_order", "move_reason", WHY, context),
      /work_order\.move_reason has no entry in AUDIT_COLUMNS/,
    );
    assert.throws(
      () => showValue("work_order_hold", "reason_key", "parts", context),
      /work_order_hold\.reason_key can't show/,
    );
  });

  it("shows them only to readers of that work order's trail", async () => {
    const id = await order();
    const invited = await done(
      as("Priya"),
      "POST",
      `/api/sites/${north}/guests`,
      {
        name: "Kai Guest",
        email: "kai.guest@northside.example",
        ends_on: "2099-12-31",
      },
    );
    const guest = await done({}, "POST", `/api/links/${invited.link.token}`, {
      password: PASSWORD,
      client: "phone",
      device_id: randomUUID(),
    });
    who.set("Kai", h.bearer(guest.token));
    await done(as("Priya"), "PATCH", `/api/work-orders/${id}`, {
      lead_id: ids.get("Tess"),
      assignee_ids: [invited.guest.id],
    });
    const hold: Move = {
      kind: "hold",
      sends: { reason_key: "parts", note: "Sample hold note" },
      edits: {},
    };
    await send(id, hold);
    await send(id, { kind: "cancel", edits: {} });
    const words = ["Waiting for parts", "Sample hold note", WHY];
    const site = `/api/sites/${north}/audit`;

    async function tool(name: string, args: object) {
      const res = await app.request(
        "http://hum.test/api/mcp",
        {
          method: "POST",
          headers: {
            ...as(name),
            "content-type": "application/json",
            accept: "application/json, text/event-stream",
            "mcp-protocol-version": "2025-11-25",
          },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "tools/call",
            params: { name: "list_audit_entries", arguments: args },
          }),
        },
        ENV,
      );
      const data = (await res.text())
        .split("\n")
        .find((line) => line.startsWith("data: {"));
      const { result } = JSON.parse(data?.slice(6) ?? "{}");
      return {
        status: result.isError ? "refused" : 200,
        body: result.content[0].text,
      };
    }
    // Activity, then the audit page and its export; a key's MCP reads match its API ones.
    const READERS: [name: string, activity: number, audit: number][] = [
      ["Priya", 200, 200],
      ["Mara", 200, 200],
      ["Tess", 200, 403],
      ["Vic", 200, 403],
      ["Rae", 404, 404],
      ["Kai", 404, 404],
      ["Sol", 404, 404],
      ["Watch", 200, 403],
      ["Lookout", 200, 403],
      ["Chief", 200, 200],
      ["Southerner", 404, 404],
    ];
    const KEYS = ["Watch", "Lookout", "Chief", "Southerner"];
    for (const [name, activity, audit] of READERS) {
      const reads: [
        string,
        { status: number | string; body: Answer },
        number,
      ][] = [
        [
          "Activity",
          await call(as(name), "GET", `${site}?record=${id}&table=work_order`),
          activity,
        ],
        [
          "audit page",
          await call(as(name), "GET", `${site}?record=${id}`),
          audit,
        ],
        [
          "export",
          await call(as(name), "POST", `${site}/exports`, { record: id }),
          audit,
        ],
      ];
      for (const [what, answer, status] of reads) {
        assert.equal(answer.status, status, `${name}, ${what}`);
        const text =
          typeof answer.body === "string"
            ? answer.body
            : JSON.stringify(answer.body);
        for (const word of words)
          assert.equal(text.includes(word), status === 200, `${name}, ${what}`);
      }
      if (!KEYS.includes(name)) continue;
      for (const [args, status] of [
        [{ site_id: north, record: id, table: "work_order" }, activity],
        [{ site_id: north, record: id }, audit],
      ] as const) {
        const answer = await tool(name, args);
        assert.equal(answer.status, status === 200 ? 200 : "refused", name);
        for (const word of words)
          assert.equal(answer.body.includes(word), status === 200, name);
      }
    }
  });
});
