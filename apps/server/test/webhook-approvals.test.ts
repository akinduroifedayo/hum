import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import { NOTIFICATION_EVENTS, type Role, roles } from "@hum/session";
import { type HeldRoles, rolesAt } from "../src/access.ts";
import type { ReadEvent } from "../src/event-readers.ts";
import type { EventChange, Json } from "../src/events.ts";
import { type ChangeReader, changesFor } from "../src/webhook-changes.ts";
import { webhookPayload } from "../src/webhook-payload.ts";
import {
  callHeaders,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// #1488's kinds and tables aren't here yet, so every approval event in this
// file is invented. Its owner adds tests on the real tables.
const KINDS = [
  "approval_waiting",
  "approval_approved",
  "approval_rejected",
  "approval_reassigned",
] as const;
type Kind = (typeof KINDS)[number];

let h: SyncHarness;
let site: string;
let away: string;
let order: string;
let otherOrder: string;
const people = new Map<Role, { id: string; token: string }>();
const reader = (role: Role) => people.get(role)?.id as string;

const APPROVAL = randomUUID();
const DECISION = randomUUID();
const RULE = randomUUID();
const APPROVER = randomUUID();
const BACKUP = randomUUID();
/** What no webhook may say, each under a word of its own. */
const secret = {
  reason: `reason-${randomUUID()}`,
  cost: 918_273.64,
  matched: `matched-${randomUUID()}`,
  decided_on: `decided-on-${randomUUID()}`,
  own_request: `own-request-${randomUUID()}`,
  invented: `invented-${randomUUID()}`,
  waits: randomUUID(),
  outcome: randomUUID(),
  to_person: randomUUID(),
  started: randomUUID(),
  resubmitted: randomUUID(),
  asked_order: 515_263,
  forbid: `forbid-${randomUUID()}`,
  decided_as: `decided-as-${randomUUID()}`,
};
const canaries = Object.values(secret).map(String);

type Fields = EventChange["fields"];
const made = (row: Record<string, Json>): Fields =>
  Object.fromEntries(
    Object.entries(row).map(([field, after]) => [
      field,
      { before: null, after },
    ]),
  );

const change = (
  table: string,
  record_id: string,
  fields: Fields,
): EventChange => ({
  table,
  record_id,
  audit_entry_id: 1,
  site_id: site,
  fields,
});
const asked = (row: Record<string, Json> = {}) =>
  change(
    "work_order_approval",
    APPROVAL,
    made({
      id: APPROVAL,
      site_id: site,
      work_order_id: order,
      rule_id: RULE,
      rule_name: "Big jobs",
      state: "waiting",
      end_cause: null,
      approver_person_id: null,
      approver_role: "Manager",
      backup_person_id: BACKUP,
      forbid_own_request: secret.forbid,
      started_event_id: secret.started,
      resubmitted_from: secret.resubmitted,
      asked_order: secret.asked_order,
      matched: { cost: secret.matched },
      invented: secret.invented,
      ...row,
    }),
  );
const became = (fields: Fields) =>
  change("work_order_approval", APPROVAL, fields);
const decided = (row: Record<string, Json> = {}) =>
  change(
    "work_order_approval_decision",
    DECISION,
    made({
      id: DECISION,
      site_id: site,
      approval_id: APPROVAL,
      work_order_id: order,
      decision: "rejected",
      reason: secret.reason,
      estimated_cost: secret.cost,
      decided_as: secret.decided_as,
      own_request: secret.own_request,
      decided_on: { title: secret.decided_on },
      invented: secret.invented,
      ...row,
    }),
  );

const changesOf = (kind: Kind): EventChange[] => {
  switch (kind) {
    case "approval_waiting":
      return [asked()];
    case "approval_reassigned":
      return [
        became({
          approver_person_id: { before: null, after: APPROVER },
          approver_role: { before: "Manager", after: null },
          matched: { before: null, after: secret.matched },
        }),
      ];
    default: {
      const word = kind === "approval_approved" ? "approved" : "rejected";
      return [
        became({ state: { before: "waiting", after: word } }),
        decided({ decision: word }),
      ];
    }
  }
};
const approvalSent = (fields: object) => ({
  record: { type: "work_order_approval", id: APPROVAL },
  fields,
});
const decisionSent = (fields: Record<string, Json>) => ({
  record: { type: "work_order_approval_decision", id: DECISION },
  fields: made(fields),
});
const expected = (kind: Kind) => {
  switch (kind) {
    case "approval_waiting":
      return [
        approvalSent(
          made({
            work_order_id: order,
            rule_id: RULE,
            rule_name: "Big jobs",
            state: "waiting",
            end_cause: null,
            approver_person_id: null,
            approver_role: "Manager",
            backup_person_id: BACKUP,
          }),
        ),
      ];
    case "approval_reassigned":
      return [
        approvalSent({
          approver_person_id: { before: null, after: APPROVER },
          approver_role: { before: "Manager", after: null },
        }),
      ];
    default: {
      const word = kind === "approval_approved" ? "approved" : "rejected";
      return [
        approvalSent({ state: { before: "waiting", after: word } }),
        decisionSent({
          approval_id: APPROVAL,
          work_order_id: order,
          decision: word,
        }),
      ];
    }
  }
};

/** An event with its `payload`, which Hum hands no reader; a webhook must not read it if it did. */
const eventOf = (
  kind: string,
  changes: EventChange[],
  over: Partial<ReadEvent> = {},
): ReadEvent & { payload: object } => ({
  id: randomUUID(),
  organisation_id: organisation,
  site_id: site,
  kind,
  record_table: "work_order",
  record_id: order,
  actor: reader("Manager"),
  actor_person_id: reader("Manager"),
  actor_role: "Manager",
  source: "person",
  made_offline: false,
  made_at: null,
  created_at: new Date(),
  changes,
  payload: {
    approval_id: APPROVAL,
    waits: [secret.waits],
    outcome: [secret.outcome],
    to_person_id: secret.to_person,
  },
  ...over,
});

/** The exact bytes one try sends, or null for nothing. */
async function bytes(
  event: ReadEvent,
  accountId: string,
  { siteId = site, held }: { siteId?: string; held?: HeldRoles } = {},
): Promise<string | null> {
  const envelope = await webhookPayload(h.appPool, {
    deliveryId: randomUUID(),
    event,
    target: {
      siteId,
      accountId,
      held: held ?? (await rolesAt(h.appPool, accountId, siteId)),
    },
  });
  const body = envelope && Buffer.from(JSON.stringify(envelope)).toString();
  if (body) clean(body);
  return body;
}
const clean = (body: string) => {
  for (const canary of canaries)
    assert.ok(!body.includes(canary), `${canary} in ${body}`);
};
const changesIn = (body: string | null) => {
  assert.ok(body, "nothing sent");
  return JSON.parse(body).data.event.changes;
};

/** The changes alone, with an answer Hum doesn't give a key today. */
async function given(
  changes: EventChange[],
  approval: Json,
  over: Partial<ChangeReader> = {},
): Promise<string> {
  return JSON.stringify(
    await changesFor({
      pool: h.appPool,
      account: reader("Admin"),
      site,
      staff: true,
      guest: false,
      event: eventOf("approval_rejected", changes),
      answer: { work_order: [{ id: order, approval }] },
      ...over,
    }),
  );
}
const shows = (over: Record<string, Json> = {}): Json => ({
  id: APPROVAL,
  state: "rejected",
  decided: {
    approval_id: APPROVAL,
    work_order_id: order,
    decision: "rejected",
    reason: secret.reason,
    estimated_cost: secret.cost,
    ...over,
  },
});

async function call(token: string, method: string, path: string, body: object) {
  const res = await h.app.request(
    `http://hum.test${path}`,
    {
      method,
      headers: callHeaders(h.bearer(token)),
      body: JSON.stringify(body),
    },
    { incoming: { socket: { remoteAddress: "192.0.2.10" } } },
  );
  // biome-ignore lint/suspicious/noExplicitAny: test answers are read loosely
  const answer: any = await res.json();
  assert.ok(res.ok, `${method} ${path}: ${JSON.stringify(answer)}`);
  return answer;
}
const planner = (method: string, path: string, body: object) =>
  call(people.get("Planner")?.token as string, method, path, body);

const setRoles = (person: string, held: Role[]) =>
  withActor(h.appPool, h.admin, async (tx) => {
    const { rows } = await tx.client.query<{ id: string }>(
      "SELECT id FROM site_member WHERE person_id = $1 AND site_id = $2",
      [person, site],
    );
    await updateRecord(tx, "site_member", rows[0]?.id as string, {
      roles: held,
    });
  });
async function member(role: Role, name: string, at: string) {
  const id = await h.person(name);
  await withActor(h.appPool, h.admin, (tx) =>
    createRecord(tx, "site_member", {
      site_id: at,
      person_id: id,
      roles: [role],
    }),
  );
  return { id, token: (await h.signIn(id)).token };
}

let organisation: string;
before(async () => {
  h = await startSyncHarness();
  const plant = await h.createSite("Example Plant 31", []);
  site = plant.id;
  organisation = plant.organisation_id;
  away = (await h.createSite("Example Plant 32", [])).id;
  for (const role of roles)
    people.set(role, await member(role, `Sample ${role}`, site));
  const asset = await withActor(h.appPool, h.admin, async (tx) => {
    const hall = await createRecord(tx, "location", {
      site_id: site,
      name: "Hall",
    });
    return createRecord(tx, "asset", {
      site_id: site,
      name: "Feed pump",
      location_id: hall.id,
    });
  });
  const create = async (title: string) =>
    (
      await planner("POST", `/api/sites/${site}/work-orders`, {
        asset_id: asset.id,
        location_id: null,
        work_type: "corrective",
        sub_type_id: null,
        title,
        description: null,
        estimated_hours: 2,
        urgency: "normal",
      })
    ).work_order.id as string;
  order = await create("Replace the guard");
  otherOrder = await create("Balance the pump");
});
after(() => h?.close());

test("until #1488 places its kinds nothing is sent of them, nor ever of a start before approval", async () => {
  for (const kind of [...KINDS, "approval_started_first"])
    assert.equal(
      await bytes(eventOf(kind, [asked(), decided()]), reader("Admin")),
      null,
      kind,
    );
});

/** The kinds as #1488 will add them, for the rest of this file only. */
test("with the kinds placed", async (t) => {
  for (const kind of KINDS)
    Object.assign(NOTIFICATION_EVENTS, { [kind]: { record: "work_order" } });

  await t.test(
    "a start before approval still isn't an event to send",
    async () =>
      assert.equal(
        await bytes(
          eventOf("approval_started_first", [asked()]),
          reader("Admin"),
        ),
        null,
      ),
  );

  await t.test(
    "each role that reads the site is sent the approval, and a Requester nothing",
    async () => {
      for (const kind of KINDS)
        for (const role of roles) {
          const body = await bytes(
            eventOf(kind, changesOf(kind)),
            reader(role),
          );
          if (role === "Requester") assert.equal(body, null, kind);
          else
            assert.deepEqual(
              changesIn(body),
              expected(kind),
              `${kind} ${role}`,
            );
        }
    },
  );

  await t.test(
    "a guest, an account with no role there and another site's account are sent nothing",
    async () => {
      const link = await planner("POST", `/api/sites/${site}/guests`, {
        name: "Example Contractor",
        email: `guest-${randomUUID()}@example.test`,
        ends_on: "2099-12-31",
      });
      const guest = link.guest.id as string;
      await planner("PATCH", `/api/work-orders/${order}`, {
        lead_id: reader("Technician"),
        assignee_ids: [guest],
      });
      const { rows } = await h.pool.query(
        "SELECT hum_guest_on_work($1, $2) AS works",
        [site, guest],
      );
      assert.deepEqual(
        rows,
        [{ works: true }],
        "the guest reads the work order",
      );
      const stranger = await h.person("Sample Stranger");
      const elsewhere = await member("Admin", "Sample Far Admin", away);
      for (const kind of KINDS) {
        const event = eventOf(kind, changesOf(kind));
        for (const held of [
          undefined,
          { company: null, site: ["Admin" as const], guest: true as const },
        ])
          assert.equal(await bytes(event, guest, { held }), null, kind);
        assert.equal(await bytes(event, stranger), null, kind);
        assert.equal(await bytes(event, elsewhere.id), null, kind);
        assert.equal(await bytes(event, elsewhere.id, { siteId: away }), null);
      }
      const guestHeld: HeldRoles = {
        company: null,
        site: ["Admin"],
        guest: true,
      };
      for (const kind of KINDS) {
        const body = await bytes(
          eventOf(kind, changesOf(kind)),
          reader("Admin"),
          { held: guestHeld },
        );
        assert.ok(
          !body?.includes(APPROVAL),
          "one that was a guest when it began",
        );
      }
    },
  );

  await t.test(
    "a role taken away or lowered between two tries stops it",
    async () => {
      const who = await member("Planner", "Sample Moving Planner", site);
      const began = await rolesAt(h.appPool, who.id, site);
      for (const kind of KINDS) {
        const event = eventOf(kind, changesOf(kind));
        const retry = () => bytes(event, who.id, { held: began });
        assert.deepEqual(changesIn(await retry()), expected(kind));
        for (const left of [["Requester"], []] as Role[][]) {
          await setRoles(who.id, left);
          assert.equal(await retry(), null, `${kind}, ${left}`);
        }
        await setRoles(who.id, ["Viewer"]);
        assert.deepEqual(changesIn(await retry()), expected(kind));
        await setRoles(who.id, ["Planner"]);
        // It began as a Requester and rose since.
        assert.equal(
          await bytes(event, who.id, {
            held: { company: null, site: ["Requester"] },
          }),
          null,
        );
      }
    },
  );

  await t.test(
    "a value Hum doesn't know, or of the wrong type, is dropped",
    async () => {
      const admin = reader("Admin");
      const odd = [
        ["state", "invented_state"],
        ["state", null],
        ["state", ["waiting"]],
        ["end_cause", "invented_cause"],
        ["rule_id", "not-an-id"],
        ["rule_name", { name: "Big jobs" }],
        ["approver_person_id", 12],
        ["approver_role", "Invented role"],
        ["backup_person_id", null],
      ] as const;
      const { fields } = expected("approval_waiting")[0] as {
        fields: Record<string, Json>;
      };
      for (const [field, value] of odd) {
        const body = await bytes(
          eventOf("approval_waiting", [asked({ [field]: value as Json })]),
          admin,
        );
        const { [field]: _dropped, ...rest } = fields;
        assert.deepEqual(changesIn(body), [approvalSent(rest)], field);
      }
      const before = await bytes(
        eventOf("approval_approved", [
          became({ state: { before: "invented_state", after: "approved" } }),
        ]),
        admin,
      );
      assert.deepEqual(
        changesIn(before),
        [],
        "nor one that was unknown before",
      );
      for (const broken of [null, "approved", ["approved"]])
        assert.deepEqual(
          changesIn(
            await bytes(
              eventOf("approval_approved", [
                became({ state: broken } as unknown as Fields),
              ]),
              admin,
            ),
          ),
          [],
        );
      for (const decision of ["invented_decision", null, 1, ["rejected"]]) {
        const body = await bytes(
          eventOf("approval_rejected", [decided({ decision })]),
          admin,
        );
        assert.deepEqual(changesIn(body), [
          decisionSent({ approval_id: APPROVAL, work_order_id: order }),
        ]);
      }
    },
  );

  await t.test(
    "a row of another work order or site, or that doesn't say, is left out",
    async () => {
      const rows = [
        asked({ work_order_id: otherOrder }),
        asked({ work_order_id: null }),
        asked({ site_id: away }),
        { ...asked(), site_id: away },
        { ...asked(), site_id: null },
        decided({ work_order_id: otherOrder }),
        decided({ site_id: away }),
        { ...decided(), site_id: null },
      ];
      const { work_order_id, ...unsaid } = decided().fields;
      rows.push({ ...decided(), fields: unsaid });
      const { work_order_id: names, ...rest } = asked().fields;
      assert.ok(names);
      rows.push({
        ...asked(),
        fields: {
          ...rest,
          work_order_id: { before: otherOrder, after: order },
        },
      });
      for (const row of rows) {
        const kind =
          row.table === "work_order_approval"
            ? "approval_waiting"
            : "approval_rejected";
        assert.deepEqual(
          changesIn(await bytes(eventOf(kind, [row]), reader("Admin"))),
          [],
          JSON.stringify(row),
        );
      }
      // Two rows of one record contradict each other, so neither is believed.
      const twice = [asked(), asked({ work_order_id: otherOrder })];
      assert.deepEqual(
        changesIn(
          await bytes(eventOf("approval_waiting", twice), reader("Admin")),
        ),
        [],
      );
    },
  );
});

test("under any other event, or about another record, an approval's rows are left out", async () => {
  const rows = () => [asked(), decided()];
  for (const kind of ["work_order_created", "work_assigned"]) {
    const body = await bytes(eventOf(kind, rows()), reader("Admin"));
    assert.deepEqual(changesIn(body), [], kind);
  }
  const cases: Record<string, Partial<ChangeReader>> = {
    kind: { event: eventOf("approval_waiting_too", rows()) },
    started: { event: eventOf("approval_started_first", rows()) },
    table: {
      event: eventOf("approval_waiting", rows(), { record_table: "asset" }),
    },
    "another work order's answer": {
      answer: { work_order: [{ id: otherOrder }] },
    },
    "no answer": { answer: {} },
    "a reader of requests only": { staff: false },
    "a guest": { guest: true },
  };
  for (const [what, over] of Object.entries(cases))
    assert.equal(await given(rows(), shows(), over), "[]", what);
});

test("a decision's reason and cost go only where the answer shows that decision with them", async () => {
  const facts = {
    approval_id: APPROVAL,
    work_order_id: order,
    decision: "rejected",
  };
  const only = (more: Record<string, Json> = {}) =>
    JSON.stringify([decisionSent({ ...facts, ...more })]);
  assert.equal(
    await given([decided()], shows()),
    only({ reason: secret.reason, estimated_cost: secret.cost }),
  );
  const { reason, estimated_cost, ...bare } = (
    shows() as { decided: Record<string, Json> }
  ).decided;
  assert.equal(
    await given([decided()], { decided: { ...bare, estimated_cost } } as Json),
    only({ estimated_cost: secret.cost }),
  );
  assert.equal(
    await given([decided()], { decided: { ...bare, reason } } as Json),
    only({ reason: secret.reason }),
  );
  for (const [what, approval] of Object.entries({
    "another approval's decision": shows({ approval_id: randomUUID() }),
    "neither field": { decided: bare },
    "fields kept back": shows({ reason: null, estimated_cost: null }),
    "one that names no approval": { decided: { reason, estimated_cost } },
    "a held start": { state: "held" },
    "no approval": null,
  } as Record<string, Json>)) {
    const body = await given([decided()], approval);
    assert.equal(body, only(), what);
    clean(body);
  }
  // Their types are checked even then.
  for (const wrong of [
    { reason: 7, estimated_cost: `${secret.cost}` },
    { reason: { text: secret.reason }, estimated_cost: [secret.cost] },
  ])
    assert.equal(await given([decided(wrong)], shows()), only());
  const body = await given([asked(), decided()], shows());
  for (const canary of canaries)
    if (canary !== secret.reason && canary !== String(secret.cost))
      assert.ok(!body.includes(canary), canary);
});
