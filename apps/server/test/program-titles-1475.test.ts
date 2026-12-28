import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import {
  AGENT_WRITES_HEADER,
  type AgentKind,
  addDays,
  agentWrites,
  monitorPath,
  openingBacklogView,
  parseAgentProposalQueue,
  parseAgentWithKey,
  parseAgentWrittenAnswer,
  parseApprovalItem,
  parseApprovalQueue,
  parseApprovalRules,
  parseGuestWork,
  parseMonitorAnswer,
  parsePersonWithLink,
  parsePhoneSignIn,
  parseSimilarFixes,
  parseUpgradeOrdersPage,
  parseWorkOrderDetail,
  parseWorkOrdersView,
  type Role,
  shortagesPath,
  siteToday,
  titleFromRequest,
  upgradeOrdersPath,
  weekStartOf,
} from "@hum/session";
import { mediaDigest, sha256 } from "@hum/sync";
import { parseAiConfig } from "../src/ai.ts";
import { APPROVAL_UPGRADE_SUMMARY } from "../src/approval-notices.ts";
import { APPROVAL_UPGRADE_ACTOR } from "../src/approval-upgrade.ts";
import { emitForSender } from "../src/events.ts";
import { notificationView } from "../src/notification-inbox.ts";
import { notificationMessage } from "../src/notification-mail.ts";
import { dispatchEvents } from "../src/notifications.ts";
import { namedJobs, purchaseDestination } from "../src/purchasing-data.ts";
import { wakeText } from "../src/push.ts";
import { createReportRelationshipsService } from "../src/report-relationships.ts";
import {
  callHeaders,
  noCloseOutRequired,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// A program's words keep its name wherever they are read (#1475; DESIGN.md,
// "Never a person's words"): a work order's title while it still quotes the
// request, and the request itself. Each surface is read with a kept title, a
// rewritten one, one typed back, and a person's own.

const ENV = { incoming: { socket: { remoteAddress: "192.0.2.10" } } };
const LINE = { agent_name: "Line Watch", kind: "integration" };
const SAID = " · by Integration Line Watch";
const NONE = openingBacklogView.filters;

/** Ask Hum on, with a provider that is never called. */
const ai = {
  config: parseAiConfig(
    {
      install: "cloud",
      managed: {
        id: "sample",
        label: "Sample provider",
        base_url: "https://ai.example.test",
        check_path: "/check",
        request_path: "/run",
        no_training: true,
      },
    },
    { HUM_AI_MANAGED_KEY: "sample-key" },
  ),
  fetch: async () => Response.json({}),
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function at(answer: unknown, ...path: string[]): unknown {
  let here = answer;
  for (const key of path) {
    assert.ok(isObject(here), `no ${key} in ${JSON.stringify(answer)}`);
    here = here[key];
  }
  return here;
}
function textAt(answer: unknown, ...path: string[]): string {
  const text = at(answer, ...path);
  assert.ok(typeof text === "string", `${path.join(".")} is not text`);
  return text;
}

/** Where an answer puts a title, and the key its mark comes under. */
const PLACES = [
  ["title", "title_by"],
  ["name", "name_by"],
  ["work_order_title", "work_order_title_by"],
  ["before", "before_by"],
  ["after", "after_by"],
  ["problem", "problem_by"],
] as const;

/** The mark beside every place in the answer that holds exactly these words. */
function marksOn(answer: unknown, words: string): unknown[] {
  if (Array.isArray(answer)) return answer.flatMap((v) => marksOn(v, words));
  if (!isObject(answer)) return [];
  return [
    ...PLACES.flatMap(([text, mark]) =>
      answer[text] === words ? [mark in answer ? answer[mark] : null] : [],
    ),
    ...Object.values(answer).flatMap((v) => marksOn(v, words)),
  ];
}

describe("a program's words on every surface (#1475)", () => {
  let h: SyncHarness;
  let north: string;
  let bay: string;
  let filler: string;
  let shift: string;
  let bin: string;
  const today = siteToday(new Date(), "Europe/Berlin");
  const week = weekStartOf(today);
  const people = new Map<string, string>();
  const who = new Map<string, Record<string, string>>();
  const programs = new Map<string, string>();
  /** Work orders whose title still quotes, one a program's request and one a person's. */
  let theirs: { id: string; title: string; request: string };
  let ours: { id: string; title: string; request: string };

  const as = (name: string) => who.get(name) ?? {};
  const personId = (name: string) => people.get(name) ?? "";

  async function send(
    name: string,
    method: string,
    path: string,
    body?: unknown,
  ) {
    const res = await h.app.request(
      `http://hum.test${path}`,
      {
        method,
        headers: callHeaders({
          ...as(name),
          [AGENT_WRITES_HEADER]: agentWrites.join(),
        }),
        body: body === undefined ? undefined : JSON.stringify(body),
      },
      ENV,
    );
    return { status: res.status, text: await res.text() };
  }
  async function call(
    name: string,
    method: string,
    path: string,
    body?: unknown,
    status = 200,
  ): Promise<unknown> {
    const res = await send(name, method, path, body);
    assert.equal(res.status, status, `${method} ${path}: ${res.text}`);
    const answer: unknown = res.text ? JSON.parse(res.text) : null;
    return answer;
  }

  async function addProgram(name: string, roles: Role[], kind: AgentKind) {
    const added = parseAgentWithKey(
      await call(
        "Ada",
        "POST",
        "/api/agents",
        {
          name,
          kind,
          acts_for_id: null,
          sites: [{ site_id: north, roles }],
          company_role: null,
        },
        201,
      ),
    );
    programs.set(name, added.agent.id);
    who.set(name, { authorization: `Bearer ${added.key.key}` });
  }

  /** A request in triage: the program's under its grant, or Marco's own. */
  async function ask(from: "Line Watch" | "Marco", description: string) {
    if (from === "Line Watch")
      return parseAgentWrittenAnswer(
        await call(from, "POST", `/api/sites/${north}/requests`, {
          asset_id: filler,
          description,
          reason: "Vibration over its limit",
        }),
      ).written.record_id;
    const made = await withActor(h.pool, personId(from), (tx) =>
      createRecord(tx, "request", {
        id: randomUUID(),
        site_id: north,
        asset_id: filler,
        location_id: bay,
        description,
        token_hash: randomBytes(32).toString("hex"),
        device_hash: "a".repeat(64),
        ip_hash: "b".repeat(64),
        from_staff: true,
      }),
    );
    return made.id;
  }

  /** Approves it as triage does when the planner keeps what Hum filled in. */
  async function approve(request: string, title: string) {
    const id = randomUUID();
    await call("Priya", "POST", `/api/requests/${request}/decision`, {
      kind: "approve",
      work_order_id: id,
      title,
      work_type: "corrective",
      urgency: "normal",
    });
    return id;
  }

  async function quoted(from: "Line Watch" | "Marco", description: string) {
    const request = await ask(from, description);
    const title = titleFromRequest(description);
    return { id: await approve(request, title), title, request };
  }

  const patch = (id: string, fields: object) =>
    call("Priya", "PATCH", `/api/work-orders/${id}`, fields);

  const titleOf = async (id: string): Promise<string> =>
    (await h.pool.query("SELECT title FROM work_order WHERE id = $1", [id]))
      .rows[0].title;

  /**
   * Reads one surface with the title kept, rewritten and typed back, and a
   * person's beside it. `read` gives an answer, or plain text with the title.
   */
  async function follows(read: (id: string) => Promise<unknown>) {
    const kept = await read(theirs.id);
    const own = await read(ours.id);
    const rewritten = `Swap the drive belt ${randomUUID().slice(0, 8)}`;
    await patch(theirs.id, { title: rewritten });
    const changed = await read(theirs.id);
    await patch(theirs.id, { title: theirs.title });
    const back = await read(theirs.id);
    if (typeof kept === "string") {
      assert.ok(String(kept).includes(theirs.title + SAID), kept);
      assert.ok(String(own).includes(ours.title), String(own));
      assert.ok(!String(own).includes(ours.title + SAID), String(own));
      assert.ok(String(changed).includes(rewritten), String(changed));
      assert.ok(!String(changed).includes(rewritten + SAID), String(changed));
      assert.ok(String(back).includes(theirs.title + SAID), String(back));
      return;
    }
    const allAre = (answer: unknown, title: string, mark: unknown) => {
      const marks = marksOn(answer, title);
      assert.ok(marks.length > 0, `no "${title}" in ${JSON.stringify(answer)}`);
      for (const each of marks) assert.deepEqual(each, mark, title);
    };
    allAre(kept, theirs.title, LINE);
    allAre(own, ours.title, null);
    allAre(changed, rewritten, null);
    allAre(back, theirs.title, LINE);
  }

  before(async () => {
    h = await startSyncHarness({ ai });
    who.set("Ada", h.bearer((await h.signIn(h.admin)).token));
    people.set("Ada", h.admin);
    north = (await h.createSite("North Works", [])).id;
    await noCloseOutRequired(h.pool, north);
    const south = (await h.createSite("South Works", [])).id;
    for (const [name, role, site_id] of [
      ["Priya", "Planner", north],
      ["Marco", "Technician", north],
      ["Tess", "Technician", north],
      ["Mia", "Manager", north],
      ["Stan", "Storekeeper", north],
      ["Sam", "Supervisor", north],
      ["Vic", "Viewer", north],
      ["Rae", "Requester", north],
      ["Sol", "Planner", south],
    ] as const) {
      const person = await h.person(`${name} Sample`);
      people.set(name, person);
      who.set(name, h.bearer((await h.signIn(person)).token));
      await withActor(h.pool, h.admin, (tx) =>
        createRecord(tx, "site_member", {
          site_id,
          person_id: person,
          roles: [role],
        }),
      );
    }
    await withActor(h.pool, h.admin, async (tx) => {
      const add = async (table: string, fields: Record<string, unknown>) =>
        (await createRecord(tx, table, { site_id: north, ...fields })).id;
      bay = await add("location", { name: "Bay 2" });
      filler = await add("asset", { location_id: bay, name: "Filler" });
      shift = await add("site_shift", {
        name: "Every day",
        start_time: "06:00",
        end_time: "14:00",
        rotation_kind: "weekly",
        days_of_week: [1, 2, 3, 4, 5, 6, 7],
        effective_on: "2000-01-01",
      });
      const room = await add("storeroom", { name: "Seal Store" });
      const shelf = await add("storeroom_bin", {
        storeroom_id: room,
        name: "Seal Rack",
      });
      const { rows } = await tx.client.query<{ organisation_id: string }>(
        "SELECT organisation_id FROM site WHERE id = $1",
        [north],
      );
      const part = await add("part", {
        organisation_id: rows[0]?.organisation_id,
        name: "Return Seal",
        stock_unit: "each",
      });
      bin = await add("part_bin", {
        storeroom_id: room,
        bin_id: shelf,
        part_id: part,
        on_hand: 0,
        reserved: 0,
      });
    });
    await addProgram("Line Watch", ["Technician"], "integration");
    await addProgram("Plan Bot", ["Planner"], "agent");
    await call(
      "Ada",
      "PUT",
      `/api/agents/${programs.get("Line Watch")}/grants`,
      { site_id: north, action: "sendAppRequest", on: true },
    );
    theirs = await quoted(
      "Line Watch",
      "Outfeed bearing is hot. Smell of burning grease near the guard.",
    );
    ours = await quoted("Marco", "Guard rattles at speed. It is loose.");
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_crew", {
        site_id: north,
        name: "Crew A",
        member_ids: JSON.stringify([personId("Sam"), personId("Tess")]),
      }),
    );
    for (const { id } of [theirs, ours]) {
      await patch(id, { lead_id: personId("Tess"), estimated_hours: 2 });
      await patch(id, { scheduled_day: today, scheduled_shift_id: shift });
      await withActor(h.pool, h.admin, (tx) =>
        createRecord(tx, "work_order_part_reservation", {
          id: randomUUID(),
          site_id: north,
          work_order_id: id,
          part_bin_id: bin,
          requested: 2,
          reserved: 0,
        }),
      );
    }
    await dispatchEvents(h.appPool);
  });
  after(() => h?.close());

  const reads: [string, string, (id: string) => string][] = [
    ["the work order page", "Vic", (id) => `/api/work-orders/${id}`],
    ["the work order list", "Vic", () => `/api/sites/${north}/work-orders`],
    ["an asset's work", "Vic", () => `/api/assets/${filler}/work-orders`],
    ["the backlog", "Priya", () => `/api/sites/${north}/backlog`],
    ["assigned work", "Tess", () => monitorPath(north, "assigned_work", NONE)],
    ["a crew's work", "Sam", () => monitorPath(north, "crew", NONE)],
    [
      "recent activity on a monitor",
      "Priya",
      () => monitorPath(north, "recent_activity", NONE),
    ],
    ["the pick list", "Priya", () => `/api/sites/${north}/pick-list`],
    ["shortages", "Stan", () => shortagesPath(north)],
    ["notifications", "Tess", () => "/api/notifications"],
  ];
  for (const [surface, reader, path] of reads)
    it(`names the program in ${surface}, only while the title quotes it`, () =>
      follows((id) => call(reader, "GET", path(id))));

  it("names it in the answer that approves the request", async () => {
    const request = await ask("Line Watch", "Belt squeals");
    const answer = await call(
      "Priya",
      "POST",
      `/api/requests/${request}/decision`,
      {
        kind: "approve",
        work_order_id: randomUUID(),
        title: "Belt squeals",
        work_type: "corrective",
        urgency: "normal",
      },
    );
    assert.deepEqual(marksOn(at(answer, "work_order"), "Belt squeals"), [LINE]);
  });

  it("names it in a report's work orders", () =>
    follows(async () => {
      const found = await createReportRelationshipsService({
        pool: h.appPool,
      }).combine(personId("Vic"), north, {
        period: { from: today, to: today },
        report: {
          activity: "all",
          filters: [],
          group: null,
          measures: [{ kind: "count", record: "work_order" }],
        },
      });
      return found;
    }));

  it("names it on a purchase's jobs", () =>
    follows((id) =>
      namedJobs(h.pool, north, [{ work_order_id: id, units: 1 }]),
    ));

  it("names it on the work order a purchase goes straight to", () =>
    follows((id) =>
      purchaseDestination(h.pool, {
        line_kind: "item",
        part_id: "",
        destination_work_order_id: id,
        site_id: north,
      }),
    ));

  it("names it in a downtime figure's jobs", async () => {
    await withActor(h.pool, h.admin, async (tx) => {
      for (const { id } of [theirs, ours])
        await createRecord(tx, "asset_downtime", {
          site_id: north,
          asset_id: filler,
          work_order_id: id,
          stopped_at: new Date(Date.now() - 3 * 3_600_000).toISOString(),
          restarted_at: new Date(Date.now() - 2 * 3_600_000).toISOString(),
        });
    });
    await follows(() =>
      call("Mia", "GET", `/api/sites/${north}/performance/downtime`),
    );
  });

  it("names it in Ask Hum's scope and its draft's source", async () => {
    const asked = (id: string) =>
      call("Priya", "POST", `/api/sites/${north}/ask`, {
        access: null,
        scope: { source: "work_order", id },
        questions: ["Draft a follow-up: Check the coupling"],
      });
    const scope = await asked(theirs.id);
    assert.ok(JSON.stringify(scope).includes(SAID), JSON.stringify(scope));
    await follows(asked);
  });

  it("names it beside a work order's photo and document", async () => {
    const owner = (id: string) => ({ kind: "work_order", id });
    const bytes = randomBytes(100);
    const hash = sha256(bytes);
    const digest = mediaDigest([hash]);
    const ids = new Map<string, string>();
    for (const { id } of [theirs, ours]) {
      const photo = randomUUID();
      const { receipts } = await h
        .httpTransport(as("Tess").authorization?.slice(7) ?? "")
        .push({
          changes: [
            {
              change_id: randomUUID(),
              table: "media",
              record_id: photo,
              site_id: north,
              op: "create",
              fields: {
                work_order_id: id,
                kind: "photo",
                mime_type: "image/jpeg",
                byte_size: bytes.length,
                part_size: 256 * 1024,
                part_count: 1,
                duration_ms: null,
                digest,
              },
              base: {},
              made_at: new Date().toISOString(),
            },
          ],
        });
      assert.equal(receipts[0]?.outcome, "applied", JSON.stringify(receipts));
      const put = await h.app.request(`/api/media/${photo}/parts/0`, {
        method: "PUT",
        headers: {
          ...as("Tess"),
          "content-type": "application/octet-stream",
          "x-hum-part-sha256": Buffer.from(hash).toString("hex"),
        },
        body: bytes,
      });
      assert.equal(put.status, 200, await put.text());
      const made = await call(
        "Priya",
        "POST",
        "/api/documents",
        {
          owner: owner(id),
          title: "Bearing sheet",
          file: {
            version_id: randomUUID(),
            file_name: "sheet.pdf",
            mime_type: "application/pdf",
            byte_size: bytes.length,
            part_size: 256 * 1024,
            part_count: 1,
            digest,
          },
        },
        201,
      );
      ids.set(id, textAt(made, "document_id"));
    }
    await follows(() => call("Priya", "GET", `/api/assets/${filler}/photos`));
    await follows((id) =>
      call("Priya", "GET", `/api/documents/${ids.get(id)}`),
    );
  });

  it("names it in a locked week's plan", async () => {
    await call("Priya", "POST", `/api/sites/${north}/weeks/${week}/lock`, {});
    const plan = await call("Vic", "GET", `/api/sites/${north}/weeks/${week}`);
    assert.deepEqual(new Set(marksOn(plan, ours.title)), new Set([null]));
    const marks = marksOn(plan, theirs.title);
    assert.ok(marks.length > 0);
    for (const mark of marks) assert.deepEqual(mark, LINE);
    await call("Priya", "POST", `/api/sites/${north}/weeks/${week}/unlock`, {
      reason: "More work",
    });
  });

  it("names it in the push, the email and the send log of an assignment", async () => {
    const noticeOf = async (id: string) => {
      const { rows } = await h.pool.query<{ id: string }>(
        `SELECT id FROM notification WHERE record_id = $1 AND person_id = $2
         ORDER BY last_event_at DESC LIMIT 1`,
        [id, personId("Tess")],
      );
      const view = await notificationView(
        h.pool,
        personId("Tess"),
        rows[0]?.id ?? "",
      );
      assert.ok(view && !("error" in view));
      return view;
    };
    await follows(async (id) => wakeText(await noticeOf(id)).title);
    const place = {
      organisation_name: "Sample Works",
      site_name: "North Works",
      time_zone: "Europe/Berlin",
    };
    await follows(
      async (id) =>
        notificationMessage(await noticeOf(id), place, "https://hum.test")
          .subject,
    );
    await follows(
      async (id) =>
        notificationMessage(await noticeOf(id), place, "https://hum.test").text,
    );

    const long = wakeText({
      ...(await noticeOf(theirs.id)),
      title: "Bearing ".repeat(60),
    }).title;
    assert.ok(long.endsWith(`…${SAID}`), long);

    await call("Tess", "POST", "/api/push/device", {
      platform: "ios",
      token: "sample-push-device-1475",
    });
    await h.pool.query(
      `INSERT INTO push_wake (notification_id, push_device_id, person_id, sealed, outcome, created_at, sent_at)
       SELECT n.id, d.id, n.person_id, false, 'failed', now(), now()
       FROM notification n JOIN push_device d ON d.person_id = n.person_id
       WHERE n.person_id = $1 AND n.record_id = ANY($2::uuid[])`,
      [personId("Tess"), [theirs.id, ours.id]],
    );
    await follows(() => call("Ada", "GET", `/api/sites/${north}/delivery-log`));
  });

  it("names it in the time sheet's CSV", async () => {
    for (const { id } of [theirs, ours])
      await withActor(h.pool, personId("Tess"), (tx) =>
        createRecord(tx, "work_order_time", {
          site_id: north,
          work_order_id: id,
          person_id: personId("Tess"),
          kind: "manual",
          started_at: new Date(Date.now() - 3_600_000).toISOString(),
          ended_at: new Date().toISOString(),
        }),
      );
    const from = addDays(today, -1);
    await follows(async () => {
      const res = await send(
        "Mia",
        "GET",
        `/api/sites/${north}/time-sheet?from=${from}&to=${today}`,
      );
      assert.equal(res.status, 200, res.text);
      return res.text;
    });
  });

  it("names it on the audit page, in Activity and in the export", async () => {
    const audit = (table: string, id: string) =>
      call(
        "Mia",
        "GET",
        `/api/sites/${north}/audit?table=${table}&record=${id}`,
      );
    const page = () => call("Mia", "GET", `/api/sites/${north}/audit`);
    const csv = async () => {
      const res = await send(
        "Ada",
        "POST",
        `/api/sites/${north}/audit/exports`,
        {},
      );
      assert.equal(res.status, 200, res.text);
      return res.text;
    };
    await follows(csv);
    const activity = await audit("work_order", theirs.id);
    const titled = marksOn(activity, theirs.title);
    assert.ok(titled.length > 0);
    for (const mark of titled) assert.deepEqual(mark, LINE);
    const whole = await page();
    for (const mark of marksOn(whole, ours.title)) assert.equal(mark, null);
    assert.ok(marksOn(whole, theirs.title).length > 0);
    // Rewritten titles and descriptions name the program only on its words.
    await patch(theirs.id, { description: "Bearing replaced last week" });
    const after = await audit("work_order", theirs.id);
    assert.deepEqual(marksOn(after, "Bearing replaced last week"), [null]);
    // The program's own entry is already under its name.
    const entries = at(after, "entries");
    assert.ok(Array.isArray(entries));
    const said = marksOn(
      entries.filter((e) => at(e, "actorName") !== "Line Watch"),
      "Outfeed bearing is hot. Smell of burning grease near the guard.",
    );
    assert.ok(said.length > 0);
    for (const mark of said) assert.deepEqual(mark, LINE);
  });

  it("names it in an agent's proposals about the work order or the request", async () => {
    const fresh = await quoted("Line Watch", "Chain is slack");
    const about = await ask("Line Watch", "Pump leaks at the seal");
    const why = { reason: "Seen on the last round" };
    const order = await call(
      "Plan Bot",
      "PATCH",
      `/api/work-orders/${fresh.id}`,
      { estimated_hours: 3, ...why },
      202,
    );
    const triage = await call(
      "Plan Bot",
      "POST",
      `/api/requests/${about}/decision`,
      { kind: "reject", requester_reason: "Already fixed", ...why },
      202,
    );
    const queue = await call(
      "Priya",
      "GET",
      `/api/sites/${north}/agent-proposals`,
    );
    parseAgentProposalQueue(queue);
    assert.deepEqual(marksOn(queue, "Chain is slack"), [LINE]);
    assert.deepEqual(marksOn(queue, "Pump leaks at the seal"), [LINE]);
    for (const [made, words] of [
      [order, "Chain is slack"],
      [triage, "Pump leaks at the seal"],
    ] as const) {
      const id = textAt(made, "proposal", "id");
      const page = await call("Priya", "GET", `/api/agent-proposals/${id}`);
      const marks = marksOn(page, words);
      assert.ok(marks.length > 0, JSON.stringify(page));
      for (const mark of marks) assert.deepEqual(mark, LINE);
    }
  });

  it("names it with a comment on the work order: its audit line, the export and the mention", async () => {
    const line = async (id: string) => {
      const body = `Ask @Tess Sample ${randomUUID().slice(0, 8)}`;
      await call(
        "Priya",
        "POST",
        "/api/comments",
        {
          id: randomUUID(),
          table: "work_order",
          record: id,
          body,
          mentions: [
            {
              kind: "person",
              id: personId("Tess"),
              label: "Tess Sample",
              at: 4,
            },
          ],
        },
        201,
      );
      return body;
    };
    await follows(async (id) => {
      const body = await line(id);
      const page = await call("Mia", "GET", `/api/sites/${north}/audit`);
      const entries = at(page, "entries");
      assert.ok(Array.isArray(entries));
      const said = entries.filter((e) => JSON.stringify(e).includes(body));
      assert.equal(said.length, 1);
      return said;
    });
    await follows(async (id) => {
      const body = await line(id);
      const { text } = await send(
        "Ada",
        "POST",
        `/api/sites/${north}/audit/exports`,
        {},
      );
      const said = text.split("\r\n").filter((row) => row.includes(body));
      assert.equal(said.length, 1, body);
      return said.join();
    });
    await follows(async (id) => {
      await line(id);
      await dispatchEvents(h.appPool);
      const inbox = await call("Tess", "GET", "/api/notifications");
      const rows = at(inbox, "notifications");
      assert.ok(Array.isArray(rows));
      const said = rows.filter(
        (row) => at(row, "record_id") === id && at(row, "comment_id") !== null,
      );
      assert.ok(said.length > 0, "a mention row");
      return said;
    });
  });

  it("names it on a status move and a comment a program proposes there", async () => {
    const why = { reason: "Shift handover" };
    const base = (id: string) => `/api/work-orders/${id}`;
    for (const [path, body] of [
      ["/plan", { from: "to_plan" }],
      ["/comments", { body: "Belt is worn" }],
    ] as const)
      await follows(async (id) => {
        const made = await call(
          "Plan Bot",
          "POST",
          `${base(id)}${path}`,
          { ...body, ...why },
          202,
        );
        const proposal = textAt(made, "proposal", "id");
        const queue = at(
          await call("Priya", "GET", `/api/sites/${north}/agent-proposals`),
          "proposals",
        );
        assert.ok(Array.isArray(queue));
        const row = queue.filter((r) => at(r, "id") === proposal);
        const page = await call(
          "Priya",
          "GET",
          `/api/agent-proposals/${proposal}`,
        );
        for (const read of [row, page])
          assert.ok(marksOn(read, await titleOf(id)).length > 0, path);
        return [row, page];
      });
  });

  it("names it in Needs review and on a clash, for the title and the request", async () => {
    const late = "Door sensor is loose";
    const { rows } = await h.pool.query<{ v: number | null }>(
      "SELECT (field_versions ->> 'estimated_hours')::int AS v FROM work_order WHERE id = $1",
      [theirs.id],
    );
    const seen = rows[0]?.v ?? 0;
    await patch(theirs.id, { estimated_hours: 5 });
    const { receipts } = await h
      .httpTransport(as("Priya").authorization?.slice(7) ?? "")
      .push({
        changes: [
          {
            change_id: randomUUID(),
            table: "work_order",
            record_id: theirs.id,
            site_id: north,
            op: "update",
            fields: { estimated_hours: 7 },
            base: { estimated_hours: seen },
            made_at: new Date().toISOString(),
          },
        ],
      });
    assert.equal(receipts[0]?.outcome, "conflict", JSON.stringify(receipts));
    const inbox = () => call("Priya", "GET", `/api/sites/${north}/conflicts`);
    assert.deepEqual(marksOn(await inbox(), theirs.title), [LINE]);
    await patch(theirs.id, { title: "Swap the belt" });
    assert.deepEqual(marksOn(await inbox(), "Swap the belt"), [null]);
    await patch(theirs.id, { title: theirs.title });

    // Lena decided it offline, before her access ended.
    const about = await ask("Line Watch", late);
    const lena = await h.person("Lena Sample");
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: north,
        person_id: lena,
        roles: ["Planner"],
      }),
    );
    const phone = await h.signIn(lena);
    const { access } = await h.httpTransport(phone.token).pull({ cursors: {} });
    const made_at = new Date().toISOString();
    await call("Ada", "POST", `/api/people/${lena}/end-access`);
    const { link } = parsePersonWithLink(
      await call("Ada", "POST", `/api/people/${lena}/restore`),
    );
    const back = await call("nobody", "POST", `/api/links/${link.token}`, {
      password: "restored sample password",
      client: "phone",
      device_id: phone.device_id,
    });
    const { token } = parsePhoneSignIn(back);
    const sent = await h.httpTransport(token).push({
      changes: [
        {
          change_id: randomUUID(),
          table: "request",
          record_id: about,
          site_id: north,
          op: "command",
          fields: { kind: "reject", reason: "Already fixed" },
          base: {},
          made_at,
          made_offline: true,
          access,
        },
      ],
    });
    assert.equal(
      sent.receipts[0]?.outcome,
      "late",
      JSON.stringify(sent.receipts),
    );
    const waiting = await call("Sam", "GET", `/api/sites/${north}/conflicts`);
    assert.deepEqual(
      marksOn(at(waiting, "review"), late),
      [LINE],
      JSON.stringify(at(waiting, "review")),
    );
  });

  it("names it in a similar past fix that shows the title, never on a close-out's problem", async () => {
    const kept = await quoted("Line Watch", "Seal weeps oil");
    const changed = await quoted("Line Watch", "Chain is slack");
    await patch(changed.id, { title: "Tension the chain" });
    const own = await quoted("Marco", "Lamp is out");
    const open = await quoted("Marco", "Motor trips");
    const direct = async (sql: string, values: unknown[]) => {
      const client = await h.pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL session_replication_role = replica");
        await client.query("SELECT set_config('hum.actor', $1, true)", [
          h.admin,
        ]);
        await client.query(sql, values);
        await client.query("COMMIT");
      } finally {
        client.release();
      }
    };
    await direct(
      "UPDATE work_order SET status = 'closed' WHERE id = ANY($1::uuid[])",
      [[kept.id, changed.id, own.id]],
    );
    const read = () =>
      call("Tess", "GET", `/api/work-orders/${open.id}/similar-fixes`);
    const answer = await read();
    assert.deepEqual(marksOn(answer, kept.title), [LINE]);
    assert.deepEqual(marksOn(answer, "Tension the chain"), [null]);
    assert.deepEqual(marksOn(answer, own.title), [null]);
    const fixes = parseSimilarFixes(answer);
    assert.deepEqual(fixes.find((f) => f.id === kept.id)?.problem_by, LINE);
    assert.ok(!("problem_by" in (fixes.find((f) => f.id === own.id) ?? {})));

    // The person who closed it wrote this one, even in the same words.
    await direct(
      "INSERT INTO work_order_closeout (id, site_id, problem) VALUES ($1, $2, $3)",
      [kept.id, north, JSON.stringify({ key: "other", text: kept.title })],
    );
    assert.deepEqual(marksOn(await read(), kept.title), [null]);
  });

  it("judges the title and the description apart, a long title as cut, and never a merged order", async () => {
    const read = async (id: string) => {
      const order = parseWorkOrderDetail(
        await call("Vic", "GET", `/api/work-orders/${id}`),
      )?.work_order;
      return [order?.title_by, order?.request_raised_by?.agent_name];
    };
    const long = `${"Vibration on the outfeed drive ".repeat(5)}again`;
    const { id, title } = await quoted("Line Watch", long);
    assert.ok(title.endsWith("…"));
    assert.deepEqual(await read(id), [LINE, "Line Watch"]);
    await patch(id, { description: "Coupling is worn" });
    assert.deepEqual(await read(id), [LINE, undefined]);
    await patch(id, { description: long, title: "Check the coupling" });
    assert.deepEqual(await read(id), [undefined, "Line Watch"]);

    const own = randomUUID();
    await call(
      "Priya",
      "POST",
      `/api/sites/${north}/work-orders`,
      {
        id: own,
        title: "Hose drips",
        description: "Hose drips",
        work_type: "corrective",
        asset_id: filler,
        urgency: "normal",
      },
      201,
    );
    const merged = await ask("Line Watch", "Hose drips");
    await call("Priya", "POST", `/api/requests/${merged}/decision`, {
      kind: "merge",
      work_order_id: own,
    });
    assert.deepEqual(await read(own), [undefined, undefined]);
  });

  it("names it to whoever approves the work, and to a guest whose start is held", async () => {
    const rulesPath = `/api/sites/${north}/approval-rules`;
    await call("Ada", "PATCH", rulesPath, { on: true });
    await call("Ada", "POST", rulesPath, {
      name: "Costly work",
      work_type: null,
      cost_over: 2500,
      location_id: null,
      asset_id: null,
      approver_person_id: personId("Mia"),
      approver_role: null,
      backup_person_id: personId("Sam"),
      forbid_own_request: false,
    });
    for (const { id } of [theirs, ours])
      await patch(id, { estimated_cost: 9000 });
    const waits = async () =>
      parseApprovalQueue(
        await call(
          "Mia",
          "GET",
          `/api/sites/${north}/work-order-approvals?for=me`,
        ),
      ).items;
    await follows(waits);
    await follows(async (id) => {
      const waiting = (await waits()).find((i) => i.work_order.id === id);
      return parseApprovalItem(
        await call(
          "Mia",
          "GET",
          `/api/work-order-approvals/${waiting?.approval_id}`,
        ),
      );
    });
    await follows(async () =>
      parseApprovalRules(await call("Ada", "GET", rulesPath)),
    );

    const ids = (await waits()).map((i) => i.approval_id);
    await withActor(h.pool, APPROVAL_UPGRADE_ACTOR, (tx) =>
      emitForSender(tx, {
        kind: APPROVAL_UPGRADE_SUMMARY,
        table: "site",
        siteId: north,
        recordId: north,
        payload: {
          approvals: Object.fromEntries(ids.map((i) => [i, [personId("Mia")]])),
        },
      }),
    );
    await dispatchEvents(h.appPool);
    const { rows } = await h.pool.query<{ id: string }>(
      `SELECT n.id FROM notification n
       JOIN notification_item i ON i.notification_id = n.id
       JOIN hum_event e ON e.id = i.event_id
       WHERE n.person_id = $1 AND e.kind = $2`,
      [personId("Mia"), APPROVAL_UPGRADE_SUMMARY],
    );
    await follows(async () =>
      parseUpgradeOrdersPage(
        await call("Mia", "GET", upgradeOrdersPath(rows[0]?.id ?? "", north)),
      ),
    );

    const itemOf = async (id: string) =>
      parseApprovalItem(
        await call(
          "Mia",
          "GET",
          `/api/work-order-approvals/${
            (await waits()).find((i) => i.work_order.id === id)?.approval_id
          }`,
        ),
      );
    // The words of the request, which an earlier test wrote over.
    const { rows: asked } = await h.pool.query<{ description: string }>(
      "SELECT description FROM request WHERE id = $1",
      [theirs.request],
    );
    await patch(theirs.id, { description: asked[0]?.description });
    const before = await itemOf(theirs.id);
    assert.deepEqual(before.facts.description_by, LINE);
    assert.equal((await itemOf(ours.id)).facts.description_by, undefined);
    await patch(theirs.id, { description: "Bearing housing is worn" });
    const after = await itemOf(theirs.id);
    assert.equal(after.facts.description_by, undefined);
    assert.notEqual(after.facts_version, before.facts_version);
    await patch(theirs.id, { description: asked[0]?.description });

    const list = parseWorkOrdersView(
      await call("Vic", "GET", `/api/sites/${north}/work-orders`),
    );
    const row = list?.work_orders.find((o) => o.id === theirs.id);
    assert.equal(row?.approval?.state, "waiting");
    assert.deepEqual(row?.title_by, LINE);
    assert.equal(row?.request_raised_by?.agent_name, "Line Watch");
  });

  it("tells a guest the program and no person, and others nothing new", async () => {
    const proposed = await call(
      "Ada",
      "PUT",
      `/api/agents/${programs.get("Line Watch")}/grants`,
      { site_id: north, action: "sendAppRequest", on: false },
    );
    assert.ok(proposed);
    const waiting = await call(
      "Line Watch",
      "POST",
      `/api/sites/${north}/requests`,
      { asset_id: filler, description: "Fan is noisy", reason: "Over 90 dB" },
      202,
    );
    const request = textAt(waiting, "proposal", "id");
    await call("Tess", "POST", `/api/agent-proposals/${request}/confirm`, {
      seen: {},
    });
    const id = await approve(request, "Fan is noisy");
    const invited = await call(
      "Ada",
      "POST",
      `/api/sites/${north}/guests`,
      {
        name: "Emery Contractor",
        email: "emery@example.test",
        ends_on: "2099-12-31",
      },
      201,
    );
    const joined = await call(
      "nobody",
      "POST",
      `/api/links/${textAt(invited, "link", "token")}`,
      {
        device_id: randomUUID(),
        client: "phone",
        password: "correct horse battery",
      },
    );
    const token = textAt(joined, "token");
    who.set("Emery", { authorization: `Bearer ${token}` });
    await patch(id, { assignee_ids: [textAt(invited, "guest", "id")] });
    // The rule the test before set up asks about it too.
    await patch(id, { estimated_cost: 9000 });

    const noPerson = (answer: unknown) => {
      const text = JSON.stringify(answer);
      assert.ok(!text.includes("Tess Sample"), text);
      assert.ok(!/token|hash/.test(text), text);
    };
    const list = await call("Emery", "GET", "/api/guest/work-orders");
    noPerson(list);
    parseGuestWork(list);
    assert.deepEqual(marksOn(list, "Fan is noisy"), [LINE]);
    const [guestRow] = parseGuestWork(list).work_orders;
    assert.deepEqual(guestRow?.approval, { state: "held" });
    const page = parseWorkOrderDetail(
      await call("Emery", "GET", `/api/work-orders/${id}`),
    )?.work_order;
    assert.deepEqual(page?.title_by, LINE);
    assert.deepEqual(page?.approval, { state: "held" });
    assert.equal(page?.request_raised_by?.agent_name, "Line Watch");
    assert.equal(page?.request_raised_by?.confirmed_by_name, null);
    assert.equal(page?.request_raised_by?.edited, false);

    const { pages } = await h.httpTransport(token).pull({ cursors: {} });
    const rows = pages.flatMap((p) => p.rows);
    assert.ok(!rows.some((r) => r.table === "request"));
    const held = rows.find((r) => r.table === "work_order")?.row;
    assert.deepEqual(held?.title_by, LINE);
    assert.equal(at(held, "request_raised_by", "agent_name"), "Line Watch");
    assert.equal(at(held, "request_raised_by", "confirmed_by_name"), null);
    noPerson(at(held, "request_raised_by"));

    for (const reader of ["Rae", "Sol"]) {
      const res = await send(reader, "GET", `/api/work-orders/${id}`);
      assert.equal(res.status, 404, reader);
      const listed = await send(
        reader,
        "GET",
        `/api/sites/${north}/work-orders`,
      );
      assert.ok(!listed.text.includes("Line Watch"), reader);
    }
  });

  it("gives a crew's Home the program's name and the approval, and nobody who confirmed it", async () => {
    const answer = await call("Sam", "GET", monitorPath(north, "crew", NONE));
    const sent = at(answer, "data", "orders");
    assert.ok(Array.isArray(sent));
    for (const row of sent) {
      assert.ok(isObject(row));
      assert.ok("approval" in row);
      for (const key of ["request_raised_by", "created_by", "grant_id"])
        assert.ok(!(key in row), key);
    }
    const { orders } = parseMonitorAnswer("crew", answer, {
      site: north,
      filters: NONE,
    }).data;
    const shown = (id: string) => orders.find((order) => order.id === id);
    assert.deepEqual(shown(theirs.id)?.title_by, LINE);
    const own = shown(ours.id);
    assert.ok(own && !("title_by" in own));
  });

  it("answers what an older reader takes, with nothing extra on a person's rows", async () => {
    const list = await call("Vic", "GET", `/api/sites/${north}/work-orders`);
    assert.ok(parseWorkOrdersView(list));
    const monitor = await call(
      "Tess",
      "GET",
      monitorPath(north, "assigned_work", NONE),
    );
    parseMonitorAnswer("assigned_work", monitor, {
      site: north,
      filters: NONE,
    });
    const orders = at(list, "work_orders");
    assert.ok(Array.isArray(orders));
    const row: unknown = orders.find((o) => at(o, "id") === ours.id);
    assert.ok(isObject(row));
    for (const key of ["title_by", "request_raised_by"])
      assert.ok(!(key in row), key);
  });
});
