import assert from "node:assert/strict";
import { beforeEach, it } from "node:test";
import { createRecord, type RecordFields, updateRecord } from "@hum/db";
import { sumUpUpgrade } from "../src/approval-summary.ts";
import { emitEvent } from "../src/events.ts";
import { jobBefore, madeBefore, upgrade } from "./approval-before.ts";
import {
  approve,
  ask,
  begin,
  type Caller,
  good,
  reassign,
  reject,
  someone,
} from "./approval-calls.ts";
import {
  as,
  byKey,
  call,
  endAccess,
  h,
  id,
  move,
  ok,
  rule,
  rules,
  setRoles,
  site,
  writeAs,
} from "./approval-harness.ts";
import {
  approvalEvents,
  choose,
  dispatch,
  feed,
  mails,
  one,
  opened,
  packets,
  phoneFor,
  phoneOf,
  pushes,
  retryNow,
  sendMails,
  sendPushes,
  settle,
  setUpMail,
  textOf,
  waiting,
  world,
} from "./approval-post.ts";

// The upgrade's one notice to each approver and backup (Ife, 2026-12-26,
// #1481), in place of one for each job. Times are the real clock's.

const costly = (over: object = {}) =>
  rule("Costly work", { cost_over: 2500, ...over });
const says = (n: number) =>
  n === 1
    ? "1 work order from before the upgrade waits for your approval."
    : `${n} work orders from before the upgrade wait for your approval.`;
const SUMMARY = "approval_upgrade_summary";

/** Each person's summary rows in the feed, as their counts. */
async function rows(who: Caller, at = site): Promise<(number | undefined)[]> {
  return (await feed(who, { site: at }))
    .filter(({ kind }) => kind === SUMMARY)
    .map(({ what }) => what.params.count ?? undefined);
}
const summaries = async () =>
  (await approvalEvents()).filter(({ kind }) => kind === SUMMARY);
/** Holds, and sums up. */
async function upgraded() {
  const { held } = await upgrade();
  await sumUpUpgrade(h.appPool);
  return held;
}
async function phones(...who: Caller[]) {
  for (const caller of who) {
    const name = typeof caller === "string" ? caller : "Third";
    await phoneOf(name, typeof caller === "string" ? as(caller) : caller);
  }
}
/** What phones show, but for the Technician's: scheduling a job tells them. */
const heard = async () =>
  (await pushes()).filter((text) => !text.startsWith("Technician"));
const age = async (sql: string, params: unknown[] = []) => {
  const client = await h.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL session_replication_role = replica");
    await client.query(sql, params);
    await client.query("COMMIT");
  } finally {
    client.release();
  }
};

const DAY = { quiet_from: "00:00", quiet_to: "23:59", quiet_time_zone: "UTC" };

beforeEach(async () => {
  for (const { id } of (await rules("GET")).rules)
    await rules("DELETE", `/${id}`);
  world.now = () => new Date();
  await sumUpUpgrade(h.appPool);
  await settle();
  await h.pool.query("UPDATE notification SET read_at = now()");
});

it("tells an approver, a backup and someone who is both one thing each, with each job once", async () => {
  await phones("Manager", "Supervisor", "Planner", "Admin");
  await costly();
  // The Supervisor backs up the first rule and decides under the second.
  await rule("Safety work", {
    work_type: "safety",
    approver_person_id: id("Supervisor"),
    backup_person_id: id("Planner"),
  });
  const jobs = [await jobBefore(5200), await jobBefore(6000)];
  const safety = await jobBefore(100, { work_type: "safety" });
  assert.equal(await upgraded(), 3);
  assert.deepEqual(await heard(), [
    `Manager: ${says(2)}`,
    `Planner: ${says(1)}`,
    `Supervisor: ${says(3)}`,
  ]);
  assert.deepEqual(await rows("Manager"), [2]);
  assert.deepEqual(await rows("Supervisor"), [3]);
  assert.deepEqual(await rows("Planner"), [1]);
  assert.deepEqual(await rows("Admin"), []);
  assert.deepEqual(await rows("Technician"), []);
  // One row that says it, and the jobs count once, under Waiting for you.
  const [row] = await feed("Supervisor", { filter: "unread" });
  assert.equal(row?.kind, SUMMARY);
  assert.equal(row?.title, "Approvals");
  assert.equal(row?.code, null);
  assert.equal(row?.update_count, 1);
  assert.deepEqual([row?.record_table, row?.record_id], ["site", site]);
  assert.equal((await waiting("Supervisor"))?.count, 3);
  const path = `/api/notifications/${row.id}/work-orders?site=${site}`;
  assert.ok((await ask(byKey(), "GET", path)).status >= 400);
  const detail = await good(ask("Supervisor", "GET", path));
  assert.doesNotMatch(
    JSON.stringify(detail.body),
    /approval|reason|cost|approver/i,
  );
  assert.equal((await feed("Supervisor", { filter: "unread" })).length, 1);
  // The same event includes Safety, but the Manager never had that grant.
  const [manager] = await feed("Manager");
  assert.ok(manager);
  assert.equal(
    (
      await ask(
        "Manager",
        "GET",
        `/api/notifications/${manager.id}/work-orders?site=${site}&after=${safety}`,
      )
    ).status,
    404,
  );
  // Decided by the Supervisor, a job leaves both people's number.
  await good(approve("Supervisor", jobs[0] ?? ""));
  assert.deepEqual(await rows("Manager"), [1]);
  assert.deepEqual(await rows("Supervisor"), [2]);
  await good(reject("Manager", jobs[1] ?? ""));
  await good(approve("Supervisor", safety));
  assert.equal((await ask("Supervisor", "GET", path)).status, 404);
  for (const who of ["Manager", "Supervisor", "Planner"] as const)
    assert.deepEqual(await rows(who), [], "an empty row");
});

it("tells every holder of a role, and never who the own-request bar excludes or an agent", async () => {
  const third = await someone("Holder Sample", "Manager");
  await phones("Manager", third.by, "Supervisor");
  await costly({
    approver_person_id: null,
    approver_role: "Manager",
    forbid_own_request: true,
  });
  await jobBefore(5200);
  await jobBefore(5300, {});
  await madeBefore(5400, {}, id("Manager"));
  assert.equal(await upgraded(), 3);
  assert.deepEqual(await heard(), [
    `Manager: ${says(2)}`,
    `Supervisor: ${says(3)}`,
    `Third: ${says(3)}`,
  ]);
  const [manager] = await feed("Manager");
  assert.ok(manager);
  const path = `/api/notifications/${manager.id}/work-orders?site=${site}`;
  const extra = await someone("Later Holder", "Manager");
  assert.deepEqual(await rows(extra.by), []);
  assert.equal((await ask(extra.by, "GET", path)).status, 404);
  await endAccess(extra.person);
  await endAccess(third.person);
});

it("writes nothing for a job nobody can decide, and the next one gets its own", async () => {
  const leaver = await someone("Leaver Sample", "Manager");
  const second = await someone("Second Sample", "Manager");
  await costly({
    approver_person_id: leaver.person,
    backup_person_id: second.person,
  });
  await jobBefore(5200);
  await endAccess(leaver.person);
  await endAccess(second.person);
  assert.equal(await upgraded(), 1);
  assert.deepEqual(await heard(), []);
  const written = (await summaries()).length;
  for (let i = 0; i < 2; i += 1) assert.equal(await upgraded(), 0);
  assert.equal((await summaries()).length, written, "a restart wrote one");
  // A later upgrade that finds more names only those.
  await rules("DELETE", `/${(await rules("GET")).rules[0]?.id}`);
  await costly();
  await jobBefore(5300);
  assert.equal(await upgraded(), 1);
  await dispatch();
  assert.deepEqual(await rows("Manager"), [1]);
  await jobBefore(5400);
  await jobBefore(5500);
  assert.equal(await upgraded(), 2);
  await dispatch();
  assert.deepEqual(await rows("Manager"), [2, 1]);
  assert.equal((await waiting("Manager"))?.count, 3);
});

it("sends one for each site to someone who approves at two", async () => {
  const { id: other } = await h.createSite("Other Sample Plant", []);
  const place = await writeAs(h.admin, async (tx) => {
    for (const who of ["Manager", "Supervisor"] as const)
      await createRecord(tx, "site_member", {
        site_id: other,
        person_id: id(who),
        roles: [who],
      });
    return createRecord<RecordFields>(tx, "location", {
      site_id: other,
      name: "Line 9",
    });
  });
  const there = (method: "PATCH" | "POST", path: string, body: object) =>
    ok(
      call("Admin", method, `/api/sites/${other}/approval-rules${path}`, body),
    );
  await there("PATCH", "", { on: true });
  await there("POST", "", {
    name: "Everything",
    work_type: null,
    cost_over: null,
    location_id: null,
    asset_id: null,
    approver_person_id: id("Manager"),
    approver_role: null,
    backup_person_id: id("Supervisor"),
    forbid_own_request: false,
  });
  await costly();
  await jobBefore(5200);
  for (let i = 0; i < 2; i += 1)
    await writeAs(id("Manager"), (tx) =>
      createRecord(tx, "work_order", {
        site_id: other,
        location_id: place.id,
        title: "Made there",
        priority: 3,
        target_from: new Date(),
        finish_by: new Date(),
        work_type: "corrective",
        urgency: "normal",
      }),
    );
  await phones("Manager", "Supervisor");
  assert.equal(await upgraded(), 3);
  assert.deepEqual(await heard(), [
    `Manager: ${says(1)}`,
    `Manager: ${says(2)}`,
    `Supervisor: ${says(1)}`,
    `Supervisor: ${says(2)}`,
  ]);
  assert.deepEqual(await rows("Manager"), [1]);
  assert.deepEqual(await rows("Manager", other), [2]);
  const [row] = await feed("Manager", { site: other });
  const path = `/api/notifications/${row?.id}/work-orders?site=`;
  assert.equal((await ask("Manager", "GET", path + site)).status, 404);
  const links = await good(ask("Manager", "GET", path + other));
  assert.deepEqual(links.body, {
    count: 2,
    next: null,
    orders: (
      await h.pool.query(
        `SELECT w.id, w.code, w.title FROM work_order w
         JOIN work_order_approval a ON a.work_order_id = w.id
         WHERE w.site_id = $1 ORDER BY a.created_at, a.id`,
        [other],
      )
    ).rows,
  });
});

it("lists what is asked and still waits, and nothing that had started", async () => {
  await costly();
  const started = await jobBefore(5200);
  await writeAs(id("Technician"), (tx) =>
    updateRecord(tx, "work_order", started, { status: "in_progress" }),
  );
  const urgent = await jobBefore(5200, { urgency: "emergency" });
  const cancelled = await jobBefore(5200);
  const approved = await jobBefore(5200);
  await jobBefore(5200);
  assert.deepEqual(await upgrade(), { held: 4, started: 1, unknown: [] });
  await good(approve("Manager", approved));
  await sumUpUpgrade(h.appPool);
  const { payload } = (await summaries()).at(-1) ?? assert.fail("no summary");
  assert.equal(Object.keys(payload.approvals as object).length, 3);
  await dispatch();
  assert.deepEqual(await rows("Manager"), [3]);
  await ok(
    move("Planner", cancelled, "cancel", {
      from: "scheduled",
      reason: "Not needed",
    }),
  );
  assert.deepEqual(await rows("Manager"), [2]);
  // An emergency that starts first still waits for its answer.
  await good(begin("Technician", urgent));
  assert.deepEqual(await rows("Manager"), [2]);
  await rules("DELETE", `/${(await rules("GET")).rules[0]?.id}`);
  assert.deepEqual(await rows("Manager"), []);
});

it("counts again when it is sent, and sends nothing once nothing is left", async () => {
  await setUpMail();
  await phones("Manager", "Supervisor");
  for (const who of ["Manager", "Supervisor"] as const)
    await choose(id(who), { approval_waiting: { push: true, email: true } });
  await costly();
  const orders = [await jobBefore(5200), await jobBefore(5300)];
  await upgraded();
  await dispatch();
  await good(approve("Manager", orders[0] ?? ""));
  await sendPushes();
  const texts = await Promise.all(packets.map(textOf));
  assert.deepEqual(texts.filter((text) => !text?.startsWith("Tech")).sort(), [
    `Manager: ${says(1)}`,
    `Supervisor: ${says(1)}`,
  ]);
  assert.deepEqual(await sendMails(), ["Grace Sample", "Sam Sample"]);
  const [mail] = mails;
  assert.equal(mail?.subject.includes("Approvals"), true, mail?.subject);
  assert.ok(mail?.text.includes(says(1)), mail?.text);
  assert.doesNotMatch(mail?.text ?? "", /5,?[23]00|WO-|Costly/);
  assert.equal(
    [...(mail?.text ?? "").matchAll(/\?notification=/g)].length,
    1,
    mail?.text,
  );

  // Two more, both decided before anything goes.
  const more = [await jobBefore(5400), await jobBefore(5500)];
  await upgraded();
  await dispatch();
  packets.length = 0;
  for (const order of more) await good(approve("Supervisor", order));
  await sendPushes();
  assert.deepEqual(
    packets.map(phoneFor).filter((name) => name !== "Technician"),
    [],
  );
  assert.deepEqual(await sendMails(), []);
  await choose(id("Manager"), {});
  await choose(id("Supervisor"), {});
});

it("tells nobody who lost their role, their access or the job in between", async () => {
  const leaver = await someone("Leaver Two", "Manager");
  await phones("Manager", "Supervisor", leaver.by);
  await costly({ approver_person_id: leaver.person });
  const job = await jobBefore(5200);
  await upgraded();
  // Before Hum writes the rows.
  await good(reassign("Admin", job, id("Manager")));
  assert.deepEqual(await heard(), [
    // The new approver gets the ordinary notice, and it only once.
    "Manager: Waiting for your approval. Asked by Priya Sample.",
    `Supervisor: ${says(1)}`,
  ]);
  assert.deepEqual(await rows("Manager"), []);
  const [row] = await feed("Supervisor");
  await setRoles(id("Supervisor"), "Viewer");
  assert.deepEqual(await rows("Supervisor"), []);
  const gone = await ask(
    "Supervisor",
    "GET",
    `/api/notifications/${row?.id}?opened=1`,
  );
  assert.equal(gone.status, 404);
  await setRoles(id("Supervisor"), "Supervisor");
  assert.deepEqual(await rows("Supervisor"), [1]);
  assert.equal((await one("Supervisor", row?.id ?? "")).id, row?.id);
  await endAccess(leaver.person);
});

it("leaves out whoever already heard of a job by a notice of its own", async () => {
  await phones("Manager", "Planner");
  await costly();
  const job = await jobBefore(5200);
  await upgrade();
  // Hum stopped here, and another server's Admin moved the job on.
  await good(reassign("Admin", job, id("Planner")));
  await sumUpUpgrade(h.appPool);
  assert.deepEqual(await heard(), [
    "Planner: Waiting for your approval. Asked by Priya Sample.",
    `Supervisor: ${says(1)}`,
  ]);
  assert.deepEqual(await rows("Planner"), []);
  assert.deepEqual(await rows("Supervisor"), [1]);
});

it("goes by Approvals waiting for me, quiet hours and shifts, and changes no setting", async () => {
  await setUpMail();
  await phones("Manager", "Supervisor");
  await choose(id("Manager"), {
    approval_waiting: { push: false, email: true },
  });
  await choose(id("Supervisor"), {}, DAY);
  const settings = async () =>
    (
      await h.pool.query(
        `SELECT s::text FROM person_notification_setting s
         UNION ALL SELECT d::text FROM site_notification_setting d ORDER BY 1`,
      )
    ).rows;
  const before = await settings();
  await costly();
  await jobBefore(5200);
  await jobBefore(5300);
  await upgraded();
  assert.deepEqual(await heard(), [], "push is off, and it is quiet");
  assert.deepEqual(await sendMails(), ["Grace Sample"]);
  assert.deepEqual(await rows("Supervisor"), [2]);
  const held = async () => {
    const { body } = await good(
      ask("Supervisor", "GET", `/api/notification-settings?site=${site}`),
    );
    return (body as { now: { held: number } }).now.held;
  };
  assert.equal(await held(), 1, "one push held, for one summary");
  assert.deepEqual(await settings(), before);
  await choose(id("Manager"), {});
  await choose(id("Supervisor"), {});

  // The site's default says no push, and nobody chose.
  await ok(
    call("Admin", "PUT", `/api/sites/${site}/notification-defaults`, {
      version: 0,
      defaults: { approval_waiting: { push: false, email: false } },
    }),
  );
  await jobBefore(5400);
  await upgraded();
  assert.deepEqual(await heard(), []);
  assert.deepEqual(await rows("Manager"), [1, 2]);
  await ok(
    call("Admin", "PUT", `/api/sites/${site}/notification-defaults`, {
      version: 1,
      defaults: {},
    }),
  );
  // Off shift.
  await setRoles(id("Manager"), "Manager", "Technician");
  const crew = await writeAs(h.admin, async (tx) => {
    const shift = await createRecord<RecordFields>(tx, "site_shift", {
      site_id: site,
      name: "Never now",
      start_time: "06:00",
      end_time: "14:00",
      rotation_kind: "weekly",
      days_of_week: [((new Date().getUTCDay() + 3) % 7) + 1],
      effective_on: "2026-01-01",
    });
    return createRecord<RecordFields>(tx, "site_crew", {
      site_id: site,
      name: "Off crew",
      member_ids: JSON.stringify([id("Manager")]),
      shift_id: shift.id,
    });
  });
  await jobBefore(5500);
  await upgraded();
  assert.deepEqual(await heard(), [`Supervisor: ${says(1)}`]);
  assert.deepEqual(await rows("Manager"), [1, 1, 2]);
  await writeAs(h.admin, (tx) =>
    updateRecord(tx, "site_crew", crew.id, { archived_at: new Date() }),
  );
  await setRoles(id("Manager"), "Manager");
});

it("keeps its own row and push beside the PM summary and later events", async () => {
  await phones("Manager", "Supervisor");
  await costly();
  const job = await jobBefore(5200);
  await upgrade();
  // The Planner's own daily summary is about the same site, moments apart.
  await writeAs("system:pm-summary", (tx) =>
    emitEvent(tx, {
      kind: "pm_work_orders_summary",
      siteId: site,
      recordId: site,
      payload: { day: "2026-01-05", work_order_ids: [job] },
    }),
  );
  await sumUpUpgrade(h.appPool);
  assert.deepEqual(await heard(), [
    `Manager: ${says(1)}`,
    `Supervisor: ${says(1)}`,
  ]);
  assert.deepEqual(
    (await feed("Planner")).filter(({ kind }) => kind === SUMMARY),
    [],
  );
  assert.deepEqual(await rows("Supervisor"), [1]);
  // A later event on the job pushes as always, minutes or seconds after.
  await good(reassign("Admin", job, id("Planner")));
  await good(reassign("Admin", job, id("Manager")));
  assert.deepEqual(await heard(), [
    "Manager: Waiting for your approval. Asked by Priya Sample.",
  ]);
});

it("writes one summary from several servers at once, and one push after a stop at each point", async () => {
  await phones("Manager", "Supervisor");
  await costly();
  await jobBefore(5200);
  await jobBefore(5300);
  // Stopped with the holds in and no summary: the next start writes it.
  await upgrade();
  const before = (await summaries()).length;
  await Promise.all([1, 2, 3].map(() => sumUpUpgrade(h.appPool)));
  assert.equal((await summaries()).length, before + 1);
  // Stopped after the summary and before its push.
  world.relay = { failure: "relay_unreachable" };
  assert.deepEqual(await heard(), [
    `Manager: ${says(2)}`,
    `Supervisor: ${says(2)}`,
  ]);
  world.relay = true;
  await retryNow();
  for (let i = 0; i < 2; i += 1) assert.equal(await upgraded(), 0);
  assert.deepEqual(await heard(), [
    `Manager: ${says(2)}`,
    `Supervisor: ${says(2)}`,
  ]);
  assert.deepEqual(await heard(), []);
  assert.equal((await summaries()).length, before + 1);
  assert.deepEqual(await rows("Manager"), [2]);
});

it("never lets a summary that fails touch a hold", async () => {
  await costly();
  const job = await jobBefore(5200);
  await upgrade();
  await h.pool.query(
    `CREATE FUNCTION refuse_summary() RETURNS trigger LANGUAGE plpgsql AS $$
     BEGIN IF NEW.kind = 'approval_upgrade_summary' THEN RAISE EXCEPTION 'made to fail'; END IF; RETURN NEW; END; $$;
     CREATE TRIGGER refuse_summary BEFORE INSERT ON hum_event FOR EACH ROW EXECUTE FUNCTION refuse_summary()`,
  );
  await assert.rejects(sumUpUpgrade(h.appPool), /made to fail/);
  assert.equal((await waiting("Manager"))?.count, 1);
  assert.equal(
    (await ask("Technician", "GET", `/api/work-orders/${job}`)).status,
    200,
  );
  await h.pool.query(
    "DROP TRIGGER refuse_summary ON hum_event; DROP FUNCTION refuse_summary()",
  );
  assert.equal(await sumUpUpgrade(h.appPool), 1);
  await dispatch();
  assert.deepEqual(await rows("Manager"), [1]);
});

it("writes none again once Hum has cleared it away after 90 days", async () => {
  await costly();
  await jobBefore(5200);
  await upgraded();
  await dispatch();
  await age(
    "UPDATE work_order_approval SET created_at = created_at - interval '91 days' WHERE created_by = 'system:approval-upgrade'",
  );
  await age(
    "UPDATE hum_event SET created_at = created_at - interval '91 days' WHERE kind = 'approval_upgrade_summary'",
  );
  await age(
    "UPDATE notification SET last_event_at = last_event_at - interval '91 days', first_event_at = first_event_at - interval '91 days'",
  );
  await h.pool.query("SELECT * FROM hum_prune_notifications()");
  assert.deepEqual(await summaries(), []);
  assert.equal(await sumUpUpgrade(h.appPool), 0);
  assert.equal((await waiting("Manager"))?.count, 1);
});

const sealing = (mode: string) =>
  writeAs(h.admin, (tx) =>
    tx.client.query("UPDATE organisation SET push_from_server = $1", [mode]),
  );
it("tells a key nothing, and seals no more than the row says", async () => {
  await phoneOf("Manager", as("Manager"), true);
  await sealing("sealed");
  await costly();
  await jobBefore(5200);
  await upgraded();
  await dispatch();
  await sendPushes();
  const sealed = opened(
    packets.find((packet) => phoneFor(packet) === "Manager") ??
      assert.fail("no push"),
  );
  const [row] = await feed("Manager");
  assert.deepEqual(sealed, {
    title: "Approvals",
    body: says(1),
    notification_id: row?.id,
    record_table: "site",
    record_id: site,
    site_id: site,
    code: null,
  });
  await sealing("fetch");
  for (const path of [
    `/api/sites/${site}/delivery-log?channel=push`,
    `/api/notifications?site=${site}`,
  ])
    assert.doesNotMatch(
      JSON.stringify((await ask(byKey(), "GET", path)).body),
      /approval_upgrade|from before the upgrade/,
      path,
    );
  const { rows: unread } = await h.pool.query(
    `SELECT 1 FROM hum_event_read r JOIN hum_event e ON e.id = r.event_id
     WHERE e.kind = $1 AND r.read_at IS NULL`,
    [SUMMARY],
  );
  assert.deepEqual(unread, [], "another reader of events could see it");
});

it("pages only my readable upgrade work, even across a decision at the boundary", async () => {
  await costly();
  const jobs = [];
  for (let i = 0; i < 27; i++)
    jobs.push(await madeBefore(5100, { title: `Seal ${i}` }));
  await upgraded();
  await dispatch();
  const [row] = await feed("Manager");
  assert.ok(row);
  const path = `/api/notifications/${row.id}/work-orders?site=${site}`;
  // Reverse UUID order within one millisecond, then tie the final three
  // requests across the page boundary. Keep the precision check in Postgres.
  await age(
    `WITH ranked AS (
       SELECT id, row_number() OVER (ORDER BY work_order_id DESC) AS n
       FROM work_order_approval WHERE work_order_id = ANY($1::uuid[])
     )
     UPDATE work_order_approval a SET created_at =
       date_trunc('milliseconds', now()) - interval '1 minute' +
       least(r.n, 25) * interval '1 microsecond'
     FROM ranked r WHERE r.id = a.id`,
    [jobs],
  );
  const first = await good(ask("Manager", "GET", path));
  assert.equal((await ask("Supervisor", "GET", path)).status, 404);
  assert.equal((await ask("Manager", "GET", `${path}&after=no`)).status, 400);
  const expected = (
    await h.pool.query(
      `SELECT w.id, w.code, w.title FROM work_order w
       JOIN work_order_approval a ON a.work_order_id = w.id
       WHERE w.id = ANY($1::uuid[]) ORDER BY a.created_at, a.id`,
      [jobs],
    )
  ).rows;
  const next = expected[24].id;
  assert.deepEqual(first.body, {
    count: 27,
    orders: expected.slice(0, 25),
    next,
  });
  const version = async (suffix = "") => {
    const response = await h.app.request(path + suffix, {
      headers: as("Manager"),
    });
    assert.equal(response.status, 200);
    const tag = response.headers.get("x-hum-orders-version");
    assert.ok(tag);
    return tag;
  };
  const original = await version();
  assert.equal(await version(`&after=${next}`), original);
  const unrelated = await madeBefore(5500);
  await upgraded();
  await dispatch();
  assert.equal(
    (await ask("Manager", "GET", `${path}&after=${unrelated}`)).status,
    404,
  );
  await good(approve("Supervisor", unrelated));
  await good(reassign("Admin", next, id("Planner")));
  assert.deepEqual(
    (await good(ask("Manager", "GET", `${path}&after=${next}`))).body,
    { count: 26, orders: expected.slice(25), next: null },
  );
  await good(approve("Supervisor", next));
  assert.notEqual(await version(`&after=${next}`), original);
  assert.deepEqual(
    (await good(ask("Manager", "GET", `${path}&after=${next}`))).body,
    { count: 26, orders: expected.slice(25), next: null },
  );
  await good(reassign("Admin", expected[0].id, id("Planner")));
  assert.deepEqual(await rows("Manager"), [25]);
  assert.deepEqual((await good(ask("Manager", "GET", path))).body, {
    count: 25,
    orders: expected.filter(({ id }) => id !== next && id !== expected[0].id),
    next: null,
  });
  const beforeSwap = await version();
  await good(reassign("Admin", expected[1].id, id("Planner")));
  await good(reassign("Admin", expected[0].id, id("Manager")));
  assert.deepEqual(await rows("Manager"), [25]);
  assert.notEqual(await version(), beforeSwap);
  await setRoles(id("Manager"), "Viewer");
  assert.equal((await ask("Manager", "GET", path)).status, 404);
  await setRoles(id("Manager"), "Manager");
});
