import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { readAuditTrail } from "@hum/db";
import {
  newReportChart,
  type ReportRefusal,
  type ReportScheduleSettings,
  reportLink,
} from "@hum/session";
import type {
  DeliveryLogPage,
  EmailDeliveryEntry,
} from "../src/delivery-log.ts";
import { createMailDispatcher } from "../src/mail-dispatch.ts";
import { createMailSetup, type MailAttemptFailure } from "../src/mail-setup.ts";
import { mayEmail } from "../src/notification-mail.ts";
import { createReportBuilderService } from "../src/report-builder.ts";
import { createReportSchedules } from "../src/report-schedules.ts";
import {
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

const PUBLIC_URL = "https://hum.example.test";
const READER = "sample.reader@example.test";
const secretKey = Buffer.alloc(32, 14);
const MONDAY = Date.parse("2027-01-04T06:00:00Z");

let h: SyncHarness;
let adminToken = "";
const people = { owner: "", reader: "", second: "" };
let plants = 0;

before(async () => {
  h = await startSyncHarness();
  people.owner = await h.person("Sample Owner");
  people.reader = await h.person("Sample Reader");
  people.second = await h.person("Sample Second");
  adminToken = (await h.signIn(h.admin)).token;
});
after(() => h?.close());

function ok<T extends object>(result: T | ReportRefusal): T {
  assert.ok(!("error" in result), JSON.stringify(result));
  return result as T;
}

/** A site whose shared report is scheduled to the reader, with a mail double. */
async function plant() {
  const { id: site } = await h.createSite(
    `Example Bottling ${++plants}`,
    Object.values(people),
  );
  const setup = createMailSetup({
    pool: h.appPool,
    secretKey,
    sendTest: async () => null,
  });
  const setUpMail = async () => {
    const mail = await setup.save(h.admin, site, {
      host: "smtp.example.test",
      port: 587,
      security: "starttls",
      from_name: "Sample Maintenance",
      from_address: "maintenance@example.test",
    });
    assert.ok("status" in mail, JSON.stringify(mail));
  };
  await setUpMail();
  const report = randomUUID();
  const name = `Report ${report}`;
  const at = [people.owner, site, report] as const;
  const builder = createReportBuilderService({ pool: h.appPool });
  ok(
    await builder.save(...at, {
      name,
      revision: 0,
      definition: { charts: [newReportChart(randomUUID(), "backlog_count")] },
    }),
  );
  const share = async (person: string) =>
    ok(await builder.grant(...at, person, "viewer"));
  await share(people.reader);
  await share(people.second);

  const state = {
    clock: MONDAY,
    failure: null as MailAttemptFailure | null,
    whileSending: async () => {},
  };
  const schedules = createReportSchedules({
    pool: h.appPool,
    live: services(h.appPool).reportRuns.live,
    mail: { secretKey, publicUrl: PUBLIC_URL },
    now: () => state.clock,
  });
  const link = reportLink(PUBLIC_URL, site, report);
  const sent: string[] = [];
  const dispatcher = createMailDispatcher({
    pool: h.appPool,
    secretKey,
    maySend: mayEmail,
    compose: schedules.compose,
    send: async ({ text, recipient }) => {
      if (!text.includes(link)) return null;
      sent.push(recipient);
      await state.whileSending();
      return state.failure;
    },
  });
  const schedule = randomUUID();
  const settings: ReportScheduleSettings = {
    cadence: { kind: "daily" },
    time: "07:30",
    recipient_ids: [people.reader],
    ai_summary: false,
  };
  const save = async (
    recipient_ids: string[],
    revision: number,
    id = schedule,
  ) =>
    ok(
      await schedules.save(...at, id, {
        ...settings,
        recipient_ids,
        revision,
      }),
    );
  const { revision } = await save([people.reader], 0);
  assert.equal(revision, 1);
  const adminGet = async <T>(path: string): Promise<T> => {
    const res = await h.app.request(`/api/sites/${site}/delivery-log${path}`, {
      headers: h.bearer(adminToken),
    });
    assert.equal(res.status, 200, await res.clone().text());
    return (await res.json()) as T;
  };

  return {
    site,
    setUpMail,
    turnMailOff: async () => {
      const off = await setup.turnOff(h.admin, site);
      assert.ok(!("error" in off), JSON.stringify(off));
    },
    name,
    report,
    schedule,
    state,
    sent,
    share,
    save,
    unshare: async (person: string) => ok(await builder.revoke(...at, person)),
    comeDue: async () => {
      state.clock = MONDAY + 31 * 60_000;
      await schedules.sweep();
    },
    dispatch: async () => {
      for (let pass = 0; pass < 3; pass += 1) await dispatcher.dispatch();
    },
    deliveries: async () => ok(await schedules.deliveries(...at, schedule)),
    current: async () => {
      const [found] = ok(await schedules.list(...at)).schedules;
      assert.ok(found);
      return found;
    },
    retry: (delivery: string) => schedules.retry(...at, schedule, delivery),
    adminLog: (query = "") =>
      adminGet<DeliveryLogPage<EmailDeliveryEntry>>(`?channel=email${query}`),
    adminGet,
  };
}

/** Leaves the reader's email failed, in a way that can be sent again. */
async function failedOnce(p: Awaited<ReturnType<typeof plant>>) {
  p.state.failure = { reason: "connect", mayHaveLeft: false };
  await p.comeDue();
  await p.dispatch();
  p.state.failure = null;
  const { failed } = await p.deliveries();
  assert.equal(failed.length, 1);
  assert.equal(failed[0]?.retryable, true);
  assert.equal(p.sent.length, 1);
  return failed[0]?.id ?? "";
}

it("names a scheduled report's email in the Admin log without naming the report", async () => {
  const p = await plant();
  await p.comeDue();
  await p.dispatch();
  const { entries } = await p.adminLog();
  assert.deepEqual(
    entries.map(({ event, outcome, stopped, record, recipient }) => ({
      event,
      outcome,
      stopped,
      record,
      address: recipient.address,
    })),
    [
      {
        event: "report_schedule",
        outcome: "delivered",
        stopped: false,
        record: null,
        address: READER,
      },
    ],
  );
  const shown = JSON.stringify(entries);
  for (const hidden of [p.name, p.report]) assert.ok(!shown.includes(hidden));
});

it("traces an email to its report and schedule only while the Admin can open the report", async () => {
  const p = await plant();
  const second = randomUUID();
  await p.save([people.second], 0, second);
  await p.comeDue();
  await p.dispatch();
  const byReport = `&report_id=${p.report}`;
  const bySchedule = `&schedule_id=${p.schedule}`;
  const unknown = await p.adminLog(`&report_id=${randomUUID()}`);
  assert.deepEqual([unknown.total, unknown.matched], [2, 0]);

  const assertHidden = async () => {
    const all = await p.adminLog();
    assert.deepEqual(
      all.entries.map(({ schedule_id }) => schedule_id),
      [null, null],
    );
    for (const filter of [byReport, bySchedule])
      assert.deepEqual(
        await p.adminLog(filter),
        unknown,
        "a private report's filter answers as an unknown one does",
      );
    const shown = JSON.stringify(all);
    for (const hidden of [p.name, p.report, p.schedule, second])
      assert.ok(!shown.includes(hidden), hidden);
  };
  await assertHidden();

  await p.share(h.admin);
  const { matched, schedules } = await p.adminLog(byReport);
  assert.equal(matched, 2);
  assert.deepEqual(
    schedules,
    [p.schedule, second].sort().map((id) => ({
      id,
      report_id: p.report,
      report_name: p.name,
      cadence: { kind: "daily" },
      time: "07:30",
    })),
  );
  for (const [id, person] of [
    [p.schedule, people.reader],
    [second, people.second],
  ] as const) {
    const found = await p.adminLog(`${byReport}&schedule_id=${id}`);
    assert.deepEqual(
      found.entries.map((entry) => [entry.schedule_id, entry.recipient.id]),
      [[id, person]],
    );
    assert.deepEqual(found.schedules, schedules, "a filter hides no choice");
  }
  const elsewhere = await plant();
  await elsewhere.comeDue();
  await elsewhere.dispatch();
  const other = await elsewhere.adminLog(byReport);
  assert.deepEqual([other.total, other.matched], [1, 0]);
  assert.deepEqual(other.schedules, []);

  await p.unshare(h.admin);
  await assertHidden();
});

it("keeps an email stopped before its first attempt in the Admin log", async () => {
  const p = await plant();
  await p.comeDue();
  assert.equal((await p.adminLog()).total, 0, "a waiting email isn't a send");

  await p.unshare(people.reader);
  await p.dispatch();
  assert.deepEqual(p.sent, []);
  const { entries, total, matched } = await p.adminLog("&outcome=not_sent");
  assert.deepEqual([total, matched], [1, 1]);
  const [stopped] = entries;
  assert.ok(stopped);
  assert.deepEqual(
    [
      stopped.event,
      stopped.outcome,
      stopped.stopped,
      stopped.attempt_count,
      stopped.failure,
      stopped.recipient.id,
    ],
    ["report_schedule", "not_sent", true, 0, null, people.reader],
  );
  assert.equal((await p.adminLog("&outcome=failed")).matched, 0);
  const { recipients } = await p.adminGet<{ recipients: { id: string }[] }>(
    "/recipients?q=reader",
  );
  assert.deepEqual(
    recipients.map(({ id }) => id),
    [people.reader],
  );
  const { failed, skipped } = await p.deliveries();
  assert.deepEqual([failed.length, skipped.length], [0, 1]);

  await p.share(people.reader);
  await p.dispatch();
  assert.deepEqual(p.sent, []);
  assert.deepEqual((await p.adminLog()).entries, entries);
});

it("tells an email dropped with the mail service from one Hum stopped", async () => {
  const p = await plant();
  await h.pool.query(
    `INSERT INTO mail_delivery (id, site_id, event, recipient_person_id, recipient_address, outcome)
     VALUES ($1, $2, 'invite', $3, $4, 'not_sent')`,
    [randomUUID(), p.site, people.reader, READER],
  );
  assert.deepEqual(
    (await p.adminLog()).entries.map((entry) => [entry.event, entry.stopped]),
    [["invite", false]],
  );
});

it("refuses to retry for a revoked person, and retries once they may read it again", async () => {
  const p = await plant();
  const delivery = await failedOnce(p);
  await p.unshare(people.reader);

  assert.equal((await p.deliveries()).failed[0]?.retryable, false);
  assert.deepEqual(await p.retry(delivery), { error: "not_retryable" });
  await p.dispatch();
  assert.equal(p.sent.length, 1);
  const trail = await readAuditTrail(h.pool, "report_delivery", delivery);
  assert.deepEqual(
    trail.map(({ action }) => action),
    ["create"],
    "a refused retry isn't recorded as one",
  );
  const [kept] = (await p.adminLog()).entries;
  assert.deepEqual(
    [
      kept?.id,
      kept?.event,
      kept?.outcome,
      kept?.stopped,
      kept?.failure?.reason,
    ],
    [delivery, "report_schedule", "failed", false, "connect"],
  );

  await p.share(people.reader);
  assert.equal((await p.deliveries()).failed[0]?.retryable, true);
  ok(await p.retry(delivery));
  await p.dispatch();
  assert.deepEqual(p.sent, [READER, READER]);
  assert.deepEqual(
    (await p.deliveries()).delivered.map(({ id }) => id),
    [delivery],
  );
});

it("refuses to retry for a person taken off the schedule", async () => {
  const p = await plant();
  const delivery = await failedOnce(p);
  await p.save([people.second], (await p.current()).revision);
  assert.equal((await p.deliveries()).failed[0]?.retryable, false);
  assert.deepEqual(await p.retry(delivery), { error: "not_retryable" });
  await p.dispatch();
  assert.equal(p.sent.length, 1);
});

/** Whether a failed email offers Retry, having checked that Retry does the same. */
async function retries(p: Awaited<ReturnType<typeof plant>>) {
  const { failed } = await p.deliveries();
  assert.equal(failed.length, 1);
  const result = await p.retry(failed[0]?.id ?? "");
  if ("error" in result)
    assert.deepEqual(result, { error: "not_retryable" }, "a retry's refusal");
  assert.equal(failed[0]?.retryable, !("error" in result), "Retry's offer");
  return failed[0]?.retryable;
}

it("offers a retry that then sends the email once", async () => {
  const p = await plant();
  await failedOnce(p);
  assert.equal(await retries(p), true);
  await p.dispatch();
  assert.deepEqual(p.sent, [READER, READER]);
  await p.dispatch();
  assert.equal(p.sent.length, 2);
});

it("offers no retry of an email that may have arrived", async () => {
  const p = await plant();
  p.state.failure = { reason: "timeout", mayHaveLeft: true };
  await p.comeDue();
  await p.dispatch();
  assert.equal(await retries(p), false);
});

it("offers no retry of a waiting email that turning mail off dropped", async () => {
  const p = await plant();
  await failedOnce(p);
  await p.turnMailOff();
  assert.equal(await retries(p), false);
  await p.setUpMail();
  assert.equal(await retries(p), false);
  await p.dispatch();
  assert.equal(p.sent.length, 1);
});

for (const [how, fail] of [
  [
    "that Hum had stopped sending",
    async (p) => {
      const delivery = await failedOnce(p);
      await p.unshare(people.reader);
      await h.pool.query(
        "UPDATE mail_queue SET next_attempt_at = now() WHERE delivery_id = $1",
        [delivery],
      );
      await p.dispatch();
      await p.share(people.reader);
      await p.turnMailOff();
    },
  ],
  [
    "that was being sent as mail was turned off",
    async (p) => {
      p.state.failure = { reason: "connect", mayHaveLeft: false };
      p.state.whileSending = p.turnMailOff;
      await p.comeDue();
      await p.dispatch();
      p.state.whileSending = async () => {};
      p.state.failure = null;
    },
  ],
] satisfies [string, (p: Awaited<ReturnType<typeof plant>>) => Promise<void>][])
  it(`offers a retry of a failed email ${how} only while mail is on`, async () => {
    const p = await plant();
    await fail(p);
    assert.equal(await retries(p), false);
    await p.dispatch();
    assert.equal(p.sent.length, 1);

    await p.setUpMail();
    assert.equal(await retries(p), true);
    await p.dispatch();
    assert.deepEqual(p.sent, [READER, READER]);
    await p.dispatch();
    assert.equal(p.sent.length, 2);
  });
