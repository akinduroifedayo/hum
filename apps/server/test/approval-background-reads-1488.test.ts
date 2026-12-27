import assert from "node:assert/strict";
import { it } from "node:test";
import {
  AUTOMATIC_READ_HEADER,
  approvalPaths,
  monitorPath,
  openingBacklogView,
} from "@hum/session";
import {
  ask,
  good,
  latest,
  peopleTold,
  reassign,
  reject,
  someone,
  startByPhone,
  submit,
} from "./approval-calls.ts";
import {
  cost,
  edit,
  h,
  id,
  make,
  press,
  rule,
  schedule,
  site,
} from "./approval-harness.ts";
import {
  dispatch,
  feed,
  fetched,
  one,
  packets,
  phoneOf,
  pushes,
  settle,
  waiting,
} from "./approval-post.ts";

// Hum reads again by itself after a minute, a lost connection, someone else's
// change or a push. None of that is a person seeing a rejection, so none of
// it tells them of one; opening the same page does (#1488, Approval rule 7).

const TIMER = { [AUTOMATIC_READ_HEADER]: "1" };
const REASON = "Too dear this month";
const KNOWN = ["refused", "work_order_approval_rejected"];
const STANDS = ["applied", null];

let toni: ReturnType<typeof someone> | undefined;
/** Plans the work, does it and may read its Activity, so every page is theirs to open. */
const reader = () =>
  (toni ??= someone(
    "Toni Example",
    "Planner",
    "Technician",
    "Supervisor",
    "Manager",
  ));

interface Work {
  order: string;
  approval: string;
}
/** Scheduled work Toni leads, which the Manager rejects. */
async function rejected(): Promise<Work> {
  const { person } = await reader();
  await rule("Big jobs", { backup_person_id: person });
  const order = await make();
  await schedule(order);
  // Late, so Monitor's crew names it.
  const [yesterday] = new Date(Date.now() - 86_400_000)
    .toISOString()
    .split("T");
  await edit(order, { lead_id: person, scheduled_day: yesterday });
  await good(reject("Manager", order, REASON));
  await dispatch();
  return { order, approval: (await latest(order)).id };
}

const { filters } = openingBacklogView;
const audit = (query: Record<string, string> = {}) =>
  `/api/sites/${site}/audit?${new URLSearchParams(query)}`;
/** Each read that says a rejection, as a client sends it for a person and by itself. */
const PAGES: Record<string, (work: Work) => string> = {
  "the work order list": () => `/api/sites/${site}/work-orders`,
  "a work order": ({ order }) => `/api/work-orders/${order}`,
  "an approval": ({ approval }) => approvalPaths.item(approval),
  "Monitor's assigned work": () => monitorPath(site, "assigned_work", filters),
  "Monitor's crew": () => monitorPath(site, "crew", filters),
  "an asset's work": () => `/api/assets/${press}/work-orders`,
  "a work order's Activity": ({ order }) =>
    audit({ table: "work_order", record: order }),
  "the audit trail": () => audit(),
};
const INBOX = "the inbox";
/** The inbox's timer says so twice: its header, and no `opened`. */
async function open(what: string, work: Work, automatic: boolean) {
  const { by } = await reader();
  if (what === INBOX) {
    const query: Record<string, string> = automatic ? {} : { opened: "1" };
    return feed(by, query, automatic ? TIMER : {});
  }
  const path = PAGES[what]?.(work) ?? assert.fail(what);
  const headers = automatic ? { ...by, ...TIMER } : by;
  const { body } = await good(ask(headers, "GET", path));
  return body;
}
/** How often Hum keeps that it told Toni. */
async function told({ approval }: Work): Promise<number> {
  const { person } = await reader();
  return (await peopleTold(approval)).filter((id) => id === person).length;
}

it("tells nobody of a rejection by any read Hum makes by itself, so a start with no signal stands", async () => {
  const { person, by } = await reader();
  await phoneOf("Toni", by);
  const work = await rejected();
  const marked: string[] = [];
  for (const what of [...Object.keys(PAGES), INBOX]) {
    const said = JSON.stringify(await open(what, work, true));
    assert.ok(said.includes(work.order), `${what} names the work`);
    if (await told(work)) {
      marked.push(what);
      break;
    }
  }
  assert.deepEqual(marked, []);
  await waiting(by);
  const from = packets.length;
  await pushes();
  for (const packet of packets.slice(from)) await fetched(packet);
  assert.ok(packets.length > from, "a push went out and was fetched");
  assert.ok(!(await peopleTold(work.approval)).includes(person));
  assert.deepEqual(await startByPhone(by, work.order), STANDS);
});

for (const what of Object.keys(PAGES))
  it(`tells nobody when Hum itself reads ${what} again`, async () => {
    const work = await rejected();
    const said = JSON.stringify(await open(what, work, true));
    assert.ok(said.includes(work.order), "it still names the work");
    assert.equal(await told(work), 0);
    assert.deepEqual(
      await startByPhone((await reader()).by, work.order),
      STANDS,
    );
  });

for (const what of [...Object.keys(PAGES), INBOX])
  it(`tells a person once who opens ${what}, and refuses their start`, async () => {
    const work = await rejected();
    for (let twice = 0; twice < 2; twice++) await open(what, work, false);
    assert.equal(await told(work), 1);
    assert.deepEqual(
      await startByPhone((await reader()).by, work.order),
      KNOWN,
    );
  });

/** Everything that decides who gets a push or an email, as PostgreSQL has it. */
async function settings(): Promise<string> {
  const { rows } = await h.pool.query<{ kept: string }>(
    `SELECT 'person ' || s::text AS kept FROM person_notification_setting s
     UNION ALL SELECT 'site ' || s::text FROM site_notification_setting s
     UNION ALL SELECT 'mail ' || s::text FROM site_mail_setting s ORDER BY 1`,
  );
  return rows.map((row) => row.kept).join("\n");
}

it("still sends one push for a rejection in a silent group that Hum read by itself, and changes no setting", async () => {
  const { person, by } = await reader();
  await rule("Big jobs", { backup_person_id: person });
  const order = await make();
  await settle();
  const kept = await settings();
  const readAll = async (approval: string) => {
    for (const what of [...Object.keys(PAGES), INBOX])
      await open(what, { order, approval }, true);
    await waiting(by);
  };
  const first = (await latest(order)).id;
  await good(reassign("Admin", order, id("Technician")));
  await good(reassign("Admin", order, id("Manager")));
  await dispatch();
  await readAll(first);
  assert.deepEqual(
    await pushes(),
    ["Manager: Waiting for your approval. Asked by Priya Sample."],
    "a move pushes only to who has to answer now",
  );

  await good(reject("Manager", order, REASON));
  await dispatch();
  await readAll(first);
  const line = (name: string) => `${name}: Rejected by Grace Sample.`;
  assert.deepEqual(await pushes(), [line("Planner"), line("Toni")]);
  const row = (await feed(by, {}, TIMER)).find((n) => n.record_id === order);
  assert.ok(row, "it is in the inbox");

  await cost(order, 90);
  await good(submit(order, first));
  const second = (await latest(order)).id;
  await good(reject("Manager", order, REASON));
  await dispatch();
  await readAll(second);
  assert.deepEqual(
    (await pushes()).filter((text) => text.includes("Rejected")),
    [],
    "the group has sent its one",
  );
  assert.equal(await told({ order, approval: first }), 0);
  assert.equal(await told({ order, approval: second }), 0);
  assert.equal(await settings(), kept);

  await one(by, row.id);
  assert.equal(await told({ order, approval: second }), 1, "opening it does");
});

// A late read of each answer, failing once it has read the approval.
const LATE: Record<string, RegExp> = {
  "the work order list": /FROM site_shift\b/,
  "a work order": /JOIN media m ON m\.request_id/,
  "an asset's work": /FROM site_crew\b/,
};
for (const [what, late] of Object.entries(LATE))
  it(`tells nobody by an answer that failed: ${what}`, async (t) => {
    const work = await rejected();
    const query = h.appPool.query.bind(h.appPool) as (
      ...sent: unknown[]
    ) => unknown;
    let failed = 0;
    const broken = t.mock.method(h.appPool, "query", ((...sent: unknown[]) => {
      const [first] = sent as [string | { text: string }];
      if (!late.test(typeof first === "string" ? first : first.text))
        return query(...sent);
      failed += 1;
      return Promise.reject(new Error("the database went away"));
    }) as never);
    const { by } = await reader();
    const path = PAGES[what]?.(work) ?? assert.fail(what);
    const { status } = await h.app.request(`http://hum.test${path}`, {
      headers: by,
    });
    broken.mock.restore();
    assert.deepEqual([failed > 0, status], [true, 500]);
    assert.equal(await told(work), 0);
  });
