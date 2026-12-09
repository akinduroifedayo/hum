import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import type { Role } from "@hum/session";
import { createApp } from "../src/app.ts";
import { createAuthService } from "../src/auth.ts";
import { beginMailAttempt, finishMailAttempt } from "../src/mail-delivery.ts";
import { createMailDispatcher } from "../src/mail-dispatch.ts";
import { createMailSetup } from "../src/mail-setup.ts";
import { mayEmail } from "../src/notification-mail.ts";
import { createPeopleService } from "../src/people.ts";
import { createSmtpSender, createSmtpTestSender } from "../src/smtp-test.ts";
import { readMessage, smtpStub } from "./smtp-stub.ts";
import { services, startSyncHarness } from "./sync-harness.ts";

// Account email (#413, Foundation rule 1): once the selected site has a mail
// service, adding a person, a new link and a guest invite also email the
// link, queued in the same transaction, and the answer says it is queued.
// Invented data: Example Foods Ltd, Dallas Plant 02 (mail on), Fort Worth
// Plant 05 (mail off), a loopback SMTP server and fake secrets. Assertions
// never print a link token.

const PUBLIC_URL = "https://hum.example.test";
const SMTP_HOST = "smtp.example.test";
const PASSWORD = "brass valve tag forty";
const resolveTarget = async (name: string) =>
  name === SMTP_HOST ? "127.0.0.1" : null;

// biome-ignore lint/suspicious/noExplicitAny: test answers vary by route
type Answer = { status: number; body: any; text: string };

async function setUp(
  t: { after: (fn: () => unknown) => void },
  { mail = true }: { mail?: boolean } = {},
) {
  const smtp = await smtpStub();
  t.after(() => smtp.close());
  const h = await startSyncHarness();
  t.after(() => h.close());
  const dallas = await h.createSite("Dallas Plant 02", []);
  const fortWorth = await h.createSite("Fort Worth Plant 05", []);
  const secretKey = Buffer.alloc(32, 43);
  const saved = await createMailSetup({
    pool: h.appPool,
    secretKey,
    sendTest: createSmtpTestSender(resolveTarget),
  }).save(h.admin, dallas.id, {
    host: SMTP_HOST,
    port: smtp.port,
    security: "none",
    from_name: "Example Foods Maintenance",
    from_address: "maintenance@example.test",
    username: "mailer",
    password: "fake-smtp-password",
  });
  assert.ok("status" in saved && saved.status === "on");

  // The app as the server runs it with mail configured (or not).
  const auth = createAuthService({ pool: h.appPool });
  const all = services(h.appPool);
  const app = createApp({
    checkDatabase: async () => ({ version: "test" }),
    services: {
      ...all,
      auth,
      people: createPeopleService({
        pool: h.appPool,
        auth,
        ...(mail ? { accountMail: { secretKey, publicUrl: PUBLIC_URL } } : {}),
      } as Parameters<typeof createPeopleService>[0]),
    },
  });
  const dispatcher = createMailDispatcher({
    pool: h.appPool,
    secretKey,
    maySend: mayEmail,
    send: createSmtpSender(resolveTarget),
  });
  const adminToken = (await h.signIn(h.admin)).token;

  const call = async (
    method: string,
    path: string,
    body?: unknown,
    token = adminToken,
  ): Promise<Answer> => {
    if (body === undefined && method !== "GET") body = {};
    const res = await app.request(`http://hum.test${path}`, {
      method,
      headers: {
        ...(token ? h.bearer(token) : {}),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(text);
    } catch {}
    return { status: res.status, body: parsed, text };
  };
  const addPerson = (
    name: string,
    sites: Array<[string, Role[]]>,
    query = "",
    company_role: Role | null = null,
  ) =>
    call("POST", `/api/people${query}`, {
      name,
      email: `${name.toLowerCase().replace(/\W+/g, ".")}@example.test`,
      sites: sites.map(([site_id, roles]) => ({ site_id, roles })),
      company_role,
    });
  const deliveries = async () =>
    (
      await h.pool.query<{
        id: string;
        site_id: string;
        event: string;
        recipient_person_id: string | null;
        recipient_address: string;
        record_table: string | null;
        record_id: string | null;
        outcome: string | null;
        next_attempt_at: Date | null;
        payload_ciphertext: string | null;
      }>(
        `SELECT d.*, q.next_attempt_at, q.payload_ciphertext
         FROM mail_delivery d JOIN mail_queue q ON q.delivery_id = d.id
         ORDER BY d.created_at, d.id`,
      )
    ).rows;
  /** The link in a received email: its kind and token. */
  const linkIn = (text: string) => {
    const found = new RegExp(
      `${PUBLIC_URL.replaceAll(".", "\\.")}/(invite|reset)/([0-9A-Z-]+)`,
    ).exec(text);
    assert.ok(found, "the email carries a Hum link");
    return { kind: found[1] as string, token: found[2] as string };
  };
  const useLink = (token: string) =>
    call(
      "POST",
      `/api/links/${token}`,
      { password: PASSWORD, client: "phone", device_id: randomUUID() },
      "",
    );
  const peopleTrail = async (site: string) =>
    (
      await call(
        "GET",
        `/api/sites/${site}/audit?${new URLSearchParams({ kind: "People and roles" })}`,
      )
    ).body.entries as Array<{
      name: string;
      action: string;
      actorId: string;
      fields: unknown[];
    }>;
  return {
    h,
    smtp,
    dallas,
    fortWorth,
    call,
    addPerson,
    deliveries,
    dispatch: () => dispatcher.dispatch(),
    linkIn,
    useLink,
    peopleTrail,
  };
}

test("adding a person at a site with mail queues one invite through that site, and the emailed link signs them in", async (t) => {
  const s = await setUp(t);
  const added = await s.addPerson(
    "Nia Novak",
    [[s.dallas.id, ["Technician"]]],
    `?site=${s.dallas.id}`,
  );
  assert.equal(added.status, 201, added.text);
  assert.deepEqual(added.body.emailing, { to: "nia.novak@example.test" });
  assert.equal(added.body.link.kind, "invite", "the link stays to copy");

  const rows = await s.deliveries();
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.site_id, s.dallas.id);
  assert.equal(rows[0]?.event, "invite");
  assert.equal(rows[0]?.recipient_person_id, added.body.person.id);
  assert.equal(rows[0]?.recipient_address, "nia.novak@example.test");
  assert.equal(rows[0]?.record_id, null);

  await s.dispatch();
  assert.equal(s.smtp.messages.length, 1);
  assert.match(s.smtp.messages[0]?.recipient ?? "", /nia\.novak@example\.test/);
  const mail = readMessage(s.smtp.messages[0]?.raw ?? "");
  assert.equal(mail.subject, "Join Example Foods Ltd on Hum");
  assert.ok(mail.text.includes("Dallas Plant 02 · Example Foods Ltd"));
  assert.ok(mail.text.includes("This link works once, for 7 days."));
  const link = s.linkIn(mail.text);
  assert.equal(link.kind, "invite");
  assert.ok(link.token === added.body.link.token, "the email has the new link");
  const used = await s.useLink(link.token);
  assert.equal(used.status, 200, "the emailed link signs them in");
});

test("without a selected site, the first of the new person's sites with mail sends it; nowhere they belong sends nothing", async (t) => {
  const s = await setUp(t);
  const both = await s.addPerson("Omar Ortiz", [
    [s.fortWorth.id, ["Viewer"]],
    [s.dallas.id, ["Viewer"]],
  ]);
  assert.equal(both.status, 201, both.text);
  assert.deepEqual(both.body.emailing, { to: "omar.ortiz@example.test" });
  assert.equal((await s.deliveries())[0]?.site_id, s.dallas.id);

  // A selected site the new person doesn't belong to never sends.
  const elsewhere = await s.addPerson(
    "Pia Park",
    [[s.fortWorth.id, ["Viewer"]]],
    `?site=${s.dallas.id}`,
  );
  assert.equal(elsewhere.status, 201, elsewhere.text);
  assert.equal(elsewhere.body.emailing, null);
  assert.equal((await s.deliveries()).length, 1);
});

test("with mail off at the selected site, or no mail on the server, nothing is queued and the answer says so", async (t) => {
  const s = await setUp(t);
  const off = await s.addPerson(
    "Quinn Quade",
    [[s.fortWorth.id, ["Viewer"]]],
    `?site=${s.fortWorth.id}`,
  );
  assert.equal(off.status, 201, off.text);
  assert.equal(off.body.emailing, null);
  assert.equal(off.body.link.kind, "invite");
  assert.equal((await s.deliveries()).length, 0);
  const entries = await s.peopleTrail(s.fortWorth.id);
  assert.ok(!entries.some((e) => e.action === "Invite emailed"));

  const bare = await setUp(t, { mail: false });
  const unset = await bare.addPerson(
    "Rae Rivera",
    [[bare.dallas.id, ["Viewer"]]],
    `?site=${bare.dallas.id}`,
  );
  assert.equal(unset.status, 201, unset.text);
  assert.equal(unset.body.emailing, null);
  assert.equal((await bare.deliveries()).length, 0);
});

test("a new link for someone with a password queues a password reset that works once for 24 hours", async (t) => {
  const s = await setUp(t);
  const sam = await s.h.person("Sam Stone");
  await withActor(s.h.pool, s.h.admin, (tx) =>
    createRecord(tx, "site_member", {
      site_id: s.dallas.id,
      person_id: sam,
      roles: ["Technician"],
    }),
  );
  const issued = await s.call(
    "POST",
    `/api/people/${sam}/link?site=${s.dallas.id}`,
  );
  assert.equal(issued.status, 200, issued.text);
  assert.equal(issued.body.link.kind, "reset");
  assert.deepEqual(issued.body.emailing, { to: "sam.stone@example.test" });
  const rows = await s.deliveries();
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.event, "password_reset");

  await s.dispatch();
  const mail = readMessage(s.smtp.messages[0]?.raw ?? "");
  assert.equal(mail.subject, "Reset your Hum password");
  assert.ok(mail.text.includes("This link works once, for 24 hours."));
  const link = s.linkIn(mail.text);
  assert.equal(link.kind, "reset");
  assert.ok(
    link.token === issued.body.link.token,
    "the email has the new link",
  );
});

test("a newer link replaces a still-queued email: only the newest link is sent", async (t) => {
  const s = await setUp(t);
  const added = await s.addPerson(
    "Tess Tran",
    [[s.dallas.id, ["Viewer"]]],
    `?site=${s.dallas.id}`,
  );
  assert.equal(added.status, 201, added.text);
  const again = await s.call(
    "POST",
    `/api/people/${added.body.person.id}/link?site=${s.dallas.id}`,
  );
  assert.equal(again.status, 200, again.text);
  assert.deepEqual(again.body.emailing, { to: "tess.tran@example.test" });

  const rows = await s.deliveries();
  assert.equal(rows.length, 2);
  assert.equal(rows[0]?.next_attempt_at, null, "the older email won't send");
  assert.equal(
    rows[0]?.payload_ciphertext,
    null,
    "and its sealed link is gone",
  );

  await s.dispatch();
  assert.equal(s.smtp.messages.length, 1);
  const link = s.linkIn(readMessage(s.smtp.messages[0]?.raw ?? "").text);
  assert.ok(
    link.token === again.body.link.token,
    "only the newest link is sent",
  );
  assert.ok(link.token !== added.body.link.token);
});

test("a copied link with mail off also stops an earlier queued email", async (t) => {
  const s = await setUp(t);
  const added = await s.addPerson(
    "Uma Ulloa",
    [
      [s.dallas.id, ["Viewer"]],
      [s.fortWorth.id, ["Viewer"]],
    ],
    `?site=${s.dallas.id}`,
  );
  assert.deepEqual(added.body.emailing, { to: "uma.ulloa@example.test" });
  const copied = await s.call(
    "POST",
    `/api/people/${added.body.person.id}/link?site=${s.fortWorth.id}`,
  );
  assert.equal(copied.status, 200, copied.text);
  assert.equal(copied.body.emailing, null);
  await s.dispatch();
  assert.equal(s.smtp.messages.length, 0);
});

test("inviting a contractor guest emails the guest through that site", async (t) => {
  const s = await setUp(t);
  const endsOn = new Date(Date.now() + 10 * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const invited = await s.call("POST", `/api/sites/${s.dallas.id}/guests`, {
    name: "Vic Vance",
    email: "vic.vance@example.test",
    ends_on: endsOn,
  });
  assert.equal(invited.status, 201, invited.text);
  assert.deepEqual(invited.body.emailing, { to: "vic.vance@example.test" });
  assert.equal(invited.body.link.kind, "invite");
  const rows = await s.deliveries();
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.event, "invite");
  assert.equal(rows[0]?.site_id, s.dallas.id);
  await s.dispatch();
  assert.equal(s.smtp.messages.length, 1);
  const link = s.linkIn(readMessage(s.smtp.messages[0]?.raw ?? "").text);
  assert.ok(
    link.token === invited.body.link.token,
    "the guest gets their link",
  );
});

test("an add that rolls back queues nothing", async (t) => {
  const s = await setUp(t);
  const kept = await s.addPerson(
    "Vera Kept",
    [[s.dallas.id, ["Viewer"]]],
    `?site=${s.dallas.id}`,
  );
  assert.deepEqual(kept.body.emailing, { to: "vera.kept@example.test" });
  // Refuse the new person at commit, after everything else in the add ran.
  await s.h.pool.query(`
    CREATE FUNCTION test_refuse_person() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'refused by the test'; END $$;
    CREATE CONSTRAINT TRIGGER test_refuse_person AFTER INSERT ON person
      DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
      WHEN (NEW.name = 'Wes Rolled') EXECUTE FUNCTION test_refuse_person();`);
  const added = await s.addPerson(
    "Wes Rolled",
    [[s.dallas.id, ["Viewer"]]],
    `?site=${s.dallas.id}`,
  );
  assert.equal(added.status, 500);
  assert.equal((await s.deliveries()).length, 1, "only Vera's invite");
  const people = await s.h.pool.query(
    "SELECT 1 FROM person WHERE name = 'Wes Rolled'",
  );
  assert.equal(people.rowCount, 0);
  await s.dispatch();
  assert.equal(s.smtp.messages.length, 1, "only Vera's invite is sent");
});

test("a queued account email isn't sent once access ends or the link is used", async (t) => {
  const s = await setUp(t);
  const ended = await s.addPerson(
    "Xan Xu",
    [[s.dallas.id, ["Viewer"]]],
    `?site=${s.dallas.id}`,
  );
  assert.deepEqual(ended.body.emailing, { to: "xan.xu@example.test" });
  const ending = await s.call(
    "POST",
    `/api/people/${ended.body.person.id}/end-access`,
  );
  assert.equal(ending.status, 200, ending.text);

  const used = await s.addPerson(
    "Yara Young",
    [[s.dallas.id, ["Viewer"]]],
    `?site=${s.dallas.id}`,
  );
  assert.equal((await s.useLink(used.body.link.token)).status, 200);

  // Ended a different way: the login's link cleared straight in the database.
  const cleared = await s.addPerson(
    "Zed Zane",
    [[s.dallas.id, ["Viewer"]]],
    `?site=${s.dallas.id}`,
  );
  await withActor(s.h.pool, s.h.admin, async (tx) => {
    const login = await tx.client.query<{ id: string }>(
      "SELECT id FROM login WHERE person_id = $1",
      [cleared.body.person.id],
    );
    await updateRecord(tx, "login", login.rows[0]?.id as string, {
      link_hash: null,
      link_kind: null,
      link_expires_at: null,
    });
  });

  assert.equal((await s.deliveries()).length, 3, "all three were queued");
  await s.dispatch();
  assert.equal(s.smtp.messages.length, 0);
});

test("the delivery log shows Invite and Password reset sends, and no link token is kept outside the sealed message", async (t) => {
  const s = await setUp(t);
  const added = await s.addPerson(
    "Ava Abbott",
    [[s.dallas.id, ["Viewer"]]],
    `?site=${s.dallas.id}`,
  );
  const ben = await s.h.person("Ben Bolt");
  await withActor(s.h.pool, s.h.admin, (tx) =>
    createRecord(tx, "site_member", {
      site_id: s.dallas.id,
      person_id: ben,
      roles: ["Viewer"],
    }),
  );
  const reset = await s.call(
    "POST",
    `/api/people/${ben}/link?site=${s.dallas.id}`,
  );
  assert.equal(reset.status, 200, reset.text);
  await s.dispatch();
  assert.equal(s.smtp.messages.length, 2);

  const log = await s.call(
    "GET",
    `/api/sites/${s.dallas.id}/delivery-log?channel=email`,
  );
  assert.equal(log.status, 200, log.text);
  const events = (log.body.entries as Array<{ event: string; outcome: string }>)
    .map((e) => `${e.event}:${e.outcome}`)
    .sort();
  assert.deepEqual(events, ["invite:delivered", "password_reset:delivered"]);

  const tokens = [added.body.link.token, reset.body.link.token] as string[];
  const deliveryRows = JSON.stringify(
    (await s.h.pool.query("SELECT * FROM mail_delivery")).rows,
  );
  const audit = JSON.stringify(
    (await s.h.pool.query("SELECT * FROM audit_entry")).rows,
  );
  for (const token of tokens) {
    assert.ok(!log.text.includes(token), "no token in the delivery log");
    assert.ok(!deliveryRows.includes(token), "no token in mail_delivery");
    assert.ok(!audit.includes(token), "no token in the audit trail");
  }
});

test("the person's Activity says Invite emailed and Reset link emailed, by who, beside the copied entries", async (t) => {
  const s = await setUp(t);
  const added = await s.addPerson(
    "Cleo Cruz",
    [[s.dallas.id, ["Viewer"]]],
    `?site=${s.dallas.id}`,
  );
  assert.equal(added.status, 201, added.text);
  assert.equal(
    (await s.useLink(added.body.link.token)).status,
    200,
    "Cleo sets a password",
  );
  const reset = await s.call(
    "POST",
    `/api/people/${added.body.person.id}/link?site=${s.dallas.id}`,
  );
  assert.equal(reset.status, 200, reset.text);

  const cleo = (await s.peopleTrail(s.dallas.id)).filter(
    (e) => e.name === "Cleo Cruz",
  );
  const actions = cleo.map((e) => e.action);
  for (const action of [
    "Invite link copied",
    "Invite emailed",
    "Reset link copied",
    "Reset link emailed",
  ])
    assert.ok(actions.includes(action), action);
  for (const action of ["Invite emailed", "Reset link emailed"]) {
    const entry = cleo.find((e) => e.action === action);
    assert.equal(entry?.actorId, s.h.admin);
    assert.deepEqual(entry?.fields, []);
  }
});

/** The person's login id. */
async function loginOf(s: Awaited<ReturnType<typeof setUp>>, person: string) {
  const login = await s.h.pool.query<{ id: string }>(
    "SELECT id FROM login WHERE person_id = $1",
    [person],
  );
  return login.rows[0]?.id as string;
}

test("an email that fails mid-send after a newer link was issued isn't retried: only the newer link is sent", async (t) => {
  const s = await setUp(t);
  const added = await s.addPerson(
    "Dov Dunn",
    [[s.dallas.id, ["Viewer"]]],
    `?site=${s.dallas.id}`,
  );
  assert.equal(added.status, 201, added.text);
  const first = (await s.deliveries())[0];
  assert.ok(first);

  // The dispatcher claims the invite and hands it to SMTP...
  const claim = await withActor(s.h.appPool, "mail", ({ client }) =>
    beginMailAttempt(client, s.dallas.id, first.id),
  );
  assert.ok(claim, "the invite is mid-send");
  // ...the Admin issues a newer link meanwhile...
  const again = await s.call(
    "POST",
    `/api/people/${added.body.person.id}/link?site=${s.dallas.id}`,
  );
  assert.equal(again.status, 200, again.text);
  assert.deepEqual(again.body.emailing, { to: "dov.dunn@example.test" });
  // ...and the first send fails, due to be retried at once.
  assert.ok(
    await finishMailAttempt(
      s.h.appPool,
      s.dallas.id,
      first.id,
      claim.attempt_count,
      {
        outcome: "failed",
        failure: { reason: "send", code: null, mayHaveLeft: false },
        server: { host: SMTP_HOST, port: s.smtp.port },
        retryAt: new Date(Date.now() - 1000),
      },
    ),
  );

  await s.dispatch();
  assert.equal(s.smtp.messages.length, 1, "the old link's retry sends nothing");
  const link = s.linkIn(readMessage(s.smtp.messages[0]?.raw ?? "").text);
  assert.ok(
    link.token === again.body.link.token,
    "only the newer link is sent",
  );
  const old = (await s.deliveries()).find((row) => row.id === first.id);
  assert.equal(old?.next_attempt_at, null, "the old email won't retry");
  assert.equal(old?.payload_ciphertext, null, "and its sealed link is gone");
});

test("an Admin who doesn't manage people at the person's site is refused a new link, even naming a site, and nothing is queued", async (t) => {
  const s = await setUp(t);
  const gil = await s.h.person("Gil Grant");
  const hal = await s.h.person("Hal Hart");
  await withActor(s.h.pool, s.h.admin, async (tx) => {
    await createRecord(tx, "site_member", {
      site_id: s.fortWorth.id,
      person_id: gil,
      roles: ["Admin"],
    });
    await createRecord(tx, "site_member", {
      site_id: s.dallas.id,
      person_id: hal,
      roles: ["Technician"],
    });
  });
  const gilToken = (await s.h.signIn(gil)).token;
  for (const site of [s.dallas.id, s.fortWorth.id]) {
    const issued = await s.call(
      "POST",
      `/api/people/${hal}/link?site=${site}`,
      undefined,
      gilToken,
    );
    // Never the answer's text: a wrongly issued link would carry its token.
    assert.equal(issued.status, 403, `answer: ${issued.body?.error}`);
  }
  assert.equal((await s.deliveries()).length, 0, "nothing queued");
  await s.dispatch();
  assert.equal(s.smtp.messages.length, 0);
});

test("restoring someone with a password, naming a site with mail, queues a reset carrying the restored link", async (t) => {
  const s = await setUp(t);
  const ida = await s.h.person("Ida Irwin");
  await withActor(s.h.pool, s.h.admin, (tx) =>
    createRecord(tx, "site_member", {
      site_id: s.dallas.id,
      person_id: ida,
      roles: ["Technician"],
    }),
  );
  const ended = await s.call("POST", `/api/people/${ida}/end-access`);
  assert.equal(ended.status, 200, ended.text);
  const restored = await s.call(
    "POST",
    `/api/people/${ida}/restore?site=${s.dallas.id}`,
  );
  assert.equal(restored.status, 200, restored.text);
  assert.equal(restored.body.link.kind, "reset");
  assert.deepEqual(restored.body.emailing, { to: "ida.irwin@example.test" });
  const rows = await s.deliveries();
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.event, "password_reset");
  assert.equal(rows[0]?.site_id, s.dallas.id);

  await s.dispatch();
  assert.equal(s.smtp.messages.length, 1);
  const link = s.linkIn(readMessage(s.smtp.messages[0]?.raw ?? "").text);
  assert.equal(link.kind, "reset");
  assert.ok(
    link.token === restored.body.link.token,
    "the email has the restored link",
  );
});

test("a queued account email isn't sent once the person's address changes", async (t) => {
  const s = await setUp(t);
  const added = await s.addPerson(
    "Jo Jensen",
    [[s.dallas.id, ["Viewer"]]],
    `?site=${s.dallas.id}`,
  );
  assert.deepEqual(added.body.emailing, { to: "jo.jensen@example.test" });
  const login = await loginOf(s, added.body.person.id);
  await withActor(s.h.pool, s.h.admin, (tx) =>
    updateRecord(tx, "login", login, { email: "jo.j@example.test" }),
  );
  await s.dispatch();
  assert.equal(s.smtp.messages.length, 0, "nothing to the old address");
  assert.equal((await s.deliveries())[0]?.next_attempt_at, null);
});

test("a queued account email isn't sent once its link has expired", async (t) => {
  const s = await setUp(t);
  const added = await s.addPerson(
    "Kai Kerr",
    [[s.dallas.id, ["Viewer"]]],
    `?site=${s.dallas.id}`,
  );
  assert.deepEqual(added.body.emailing, { to: "kai.kerr@example.test" });
  const login = await loginOf(s, added.body.person.id);
  await withActor(s.h.pool, s.h.admin, (tx) =>
    updateRecord(tx, "login", login, {
      link_expires_at: new Date(Date.now() - 60_000),
    }),
  );
  await s.dispatch();
  assert.equal(s.smtp.messages.length, 0, "an expired link is never sent");
  assert.equal((await s.deliveries())[0]?.next_attempt_at, null);
});

test("a guest whose end date passed before the send gets no invite", async (t) => {
  const s = await setUp(t);
  const endsOn = new Date(Date.now() + 10 * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const invited = await s.call("POST", `/api/sites/${s.dallas.id}/guests`, {
    name: "Lev Lund",
    email: "lev.lund@example.test",
    ends_on: endsOn,
  });
  assert.equal(invited.status, 201, invited.text);
  assert.deepEqual(invited.body.emailing, { to: "lev.lund@example.test" });
  // The end date passes before the dispatcher runs; nothing else ended them yet.
  const guest = await s.h.pool.query<{ id: string }>(
    `SELECT g.id FROM site_guest g JOIN login l ON l.person_id = g.person_id
     WHERE l.email = 'lev.lund@example.test'`,
  );
  const past = new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10);
  await withActor(s.h.pool, s.h.admin, (tx) =>
    updateRecord(tx, "site_guest", guest.rows[0]?.id as string, {
      ends_on: past,
    }),
  );
  await s.dispatch();
  assert.equal(s.smtp.messages.length, 0, "the guest gets nothing");
  assert.equal((await s.deliveries())[0]?.next_attempt_at, null);
});
