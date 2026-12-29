import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import type http from "node:http";
import https from "node:https";
import net, { type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";
import tls from "node:tls";
import { inspect } from "node:util";
import {
  createRecord,
  removeRecord,
  type Site,
  updateRecord,
  withActor,
} from "@hum/db";
import type {
  PrivateAddresses,
  Role,
  WebhookSecretIssued,
  WebhookSettings,
} from "@hum/session";
import type { PullResponse } from "@hum/sync";
import pg from "pg";
import { createAgentsService } from "../src/agents.ts";
import { createAuditService, readAuditEntry } from "../src/audit.ts";
import { createPeopleService } from "../src/people.ts";
import { peopleOf } from "../src/schedule.ts";
import { createSitesService } from "../src/sites.ts";
import type { WebhookAddressPolicy } from "../src/webhook-address.ts";
import {
  createWebhookSaveCheck,
  createWebhookSender,
  type WebhookSaveCheckResult,
} from "../src/webhook-send.ts";
import {
  createWebhookSetup,
  type WebhookDeliveryTarget,
} from "../src/webhook-setup.ts";
import {
  callHeaders,
  count,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// Webhook rules 1, 2, 4 and 7 to 9 (#1490), on PostgreSQL as the app's own
// role. The save check is made up except where a test says so, and nothing
// leaves the machine. Invented data: Example Foods Ltd.

const OK: WebhookSaveCheckResult = { outcome: "ok", needs: "nothing" };
const HOUR = 60 * 60_000;

/** What `call` answered, which must be the saved webhook and not a refusal. */
async function saved<T extends object>(
  call: Promise<T>,
): Promise<Exclude<T, { error: string }>> {
  const answer = await call;
  assert.ok(!("error" in answer), JSON.stringify(answer));
  return answer as Exclude<T, { error: string }>;
}

describe("webhook setup", () => {
  let h: SyncHarness;
  let home: string;
  let east: string;
  /** An Admin at Home Plant only. */
  let priya: string;
  /** An integration that is a Planner at Home Plant. */
  let lineWatch: string;
  const secretKey = randomBytes(32);

  let clock = new Date();
  let result: WebhookSaveCheckResult = OK;
  /** Runs while an address is being checked. */
  let during: () => Promise<unknown> = async () => {};
  let checks: WebhookAddressPolicy[] = [];
  const check = async (_: string, policy: WebhookAddressPolicy) => {
    checks.push(policy);
    await during();
    return result;
  };
  const setup = (
    options: Partial<Parameters<typeof createWebhookSetup>[0]> = {},
  ) =>
    createWebhookSetup({
      pool: h.appPool,
      statement: { stated: "self_host" },
      secretKey,
      check,
      now: () => clock,
      ...options,
    });
  let webhooks: ReturnType<typeof createWebhookSetup>;

  const asAda = <T>(run: Parameters<typeof withActor<T>>[2]) =>
    withActor(h.pool, h.admin, run);
  const roles = async (person: string, site: string, held: Role[]) => {
    await asAda(async (tx) => {
      const { rows } = await tx.client.query<{ id: string }>(
        "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2 AND deleted_at IS NULL",
        [site, person],
      );
      if (rows[0])
        await updateRecord(tx, "site_member", rows[0].id, { roles: held });
      else
        await createRecord(tx, "site_member", {
          site_id: site,
          person_id: person,
          roles: held,
        });
    });
  };
  const end = (person: string) =>
    asAda((tx) =>
      updateRecord(tx, "person", person, {
        access_ended_at: new Date(),
        access_ended_by: h.admin,
      }),
    );
  const organisationOf = async (person: string) =>
    (
      await h.pool.query("SELECT organisation_id FROM person WHERE id = $1", [
        person,
      ])
    ).rows[0].organisation_id as string;

  async function outsideAccount(
    name: string,
    held: Role[],
    over: Record<string, unknown> = {},
    site = home,
  ): Promise<string> {
    const organisation_id = await organisationOf(h.admin);
    const id = await asAda(async (tx) => {
      const person = await createRecord(tx, "person", {
        organisation_id,
        name,
      });
      await createRecord(tx, "agent", {
        id: person.id,
        organisation_id,
        kind: "integration",
        ...over,
      });
      return person.id;
    });
    if (held.length > 0) await roles(id, site, held);
    return id;
  }

  const wanted = (over: Partial<WebhookSettings> = {}): WebhookSettings => ({
    name: "Line board",
    address: "https://hooks.example.test/in",
    events: ["work_order_created"],
    account: { id: lineWatch },
    ...over,
  });
  const create = (
    over: Partial<WebhookSettings> = {},
    intent: string = randomUUID(),
  ) => webhooks.create(h.admin, home, { ...wanted(over), intent });
  const made = async (over: Partial<WebhookSettings> = {}) =>
    (await saved(create(over))).webhook;
  const edit = (
    { id, version }: { id: string; version: number },
    over: Partial<WebhookSettings> = {},
    intent: string = randomUUID(),
  ) =>
    webhooks.edit(h.admin, home, id, {
      ...wanted({ name: "Other board", ...over }),
      version,
      intent,
    });

  /** A webhook as a restore leaves it: its settings, off, and no secret row. */
  async function restored(over: Record<string, unknown> = {}) {
    const id = randomUUID();
    await asAda((tx) =>
      createRecord(tx, "webhook", {
        id,
        site_id: home,
        name: "Line board",
        address: "https://hooks.example.test/in",
        address_host: "hooks.example.test",
        address_needs: "nothing",
        events: ["work_order_created"],
        account_id: lineWatch,
        last_intent: id,
        off_reason: "restore",
        off_since: new Date("2026-12-24T07:00:00Z"),
        ...over,
      }),
    );
    return id;
  }

  async function allow(to: PrivateAddresses, confirmed: string[] = []) {
    const { setting } = await saved(webhooks.privateAddresses(h.admin, home));
    if (setting?.private_addresses === to) return;
    await saved(
      webhooks.changePrivateAddresses(h.admin, home, {
        intent: randomUUID(),
        version: setting?.version ?? 0,
        private_addresses: to,
        confirmed,
      }),
    );
  }

  const target = async (id: string): Promise<WebhookDeliveryTarget> => {
    const found = await webhooks.deliveryTarget(id);
    assert.ok(!("notSent" in found), JSON.stringify(found));
    return found;
  };

  /** Every change to a record leaves an audit entry, so none means no write. */
  const entries = () => count(h.pool, "SELECT count(*) AS n FROM audit_entry");
  async function writesNothing<T>(run: () => Promise<T>): Promise<T> {
    const before = await entries();
    const answer = await run();
    assert.equal(await entries(), before, "nothing is written");
    return answer;
  }

  before(async () => {
    h = await startSyncHarness();
    home = (await h.pool.query("SELECT id FROM site")).rows[0].id;
    priya = await h.person("Priya Natarajan");
    await roles(priya, home, ["Admin"]);
    east = (await h.createSite("East Plant", [])).id;
    lineWatch = await outsideAccount("Line Watch", ["Planner"]);
  });
  after(() => h?.close());
  beforeEach(async () => {
    clock = new Date();
    result = OK;
    during = async () => {};
    webhooks = setup();
    checks = [];
    const live = await h.pool.query<{ id: string }>(
      "SELECT id FROM webhook WHERE deleted_at IS NULL AND site_id = $1",
      [home],
    );
    for (const { id } of live.rows)
      await saved(webhooks.remove(h.admin, home, id, { intent: randomUUID() }));
    await allow("refused");
  });

  /** Every call an Admin can make, on one webhook that is on and one that is off. */
  const everyCall = (
    who: string,
    site: string,
    on: { id: string; version: number },
    off: string,
  ) => {
    const intent = randomUUID();
    const change = { ...wanted(), intent };
    return {
      list: () => webhooks.list(who, site),
      detail: () => webhooks.detail(who, site, on.id),
      accounts: () => webhooks.accounts(who, site),
      create: () => webhooks.create(who, site, change),
      edit: () =>
        webhooks.edit(who, site, on.id, { ...change, version: on.version }),
      rotateSecret: () => webhooks.rotateSecret(who, site, on.id, { intent }),
      switchOn: () => webhooks.switchOn(who, site, off, { intent }),
      remove: () => webhooks.remove(who, site, on.id, { intent }),
      privateAddresses: () => webhooks.privateAddresses(who, site),
      changePrivateAddresses: () =>
        webhooks.changePrivateAddresses(who, site, {
          intent,
          version: 0,
          private_addresses: "https",
        }),
    };
  };

  it("shows webhook lifecycle settings only to staff Admins in the trail and CSV", async () => {
    const manager = await h.person("River Dale", "Manager");
    const bot = await outsideAccount("Shift board", ["Admin"]);
    const first = await saved(
      create({ address: "https://relay.example.test/canary" }),
    );
    const { id } = first.webhook;
    const edited = await saved(
      edit(first.webhook, { events: ["work_reopened"] }),
    );
    const paused = await saved(
      webhooks.changeState(
        priya,
        home,
        id,
        { intent: randomUUID(), version: edited.webhook.version },
        "pause",
      ),
    );
    await saved(
      webhooks.changeState(
        priya,
        home,
        id,
        { intent: randomUUID(), version: paused.webhook.version },
        "resume",
      ),
    );
    const rotated = await saved(
      webhooks.rotateSecret(h.admin, home, id, { intent: randomUUID() }),
    );
    await allow("https");
    await allow("http");
    await saved(webhooks.remove(h.admin, home, id, { intent: randomUUID() }));

    const audit = createAuditService({ pool: h.appPool });
    const filter = { kind: "Settings" } as const;
    const { rows } = await h.pool.query<{ id: string }>(
      `SELECT id::text FROM audit_entry WHERE site_id=$1
       AND table_name IN ('webhook','webhook_secret','site_webhook_setting')`,
      [home],
    );
    assert.equal(rows.length, 13);
    const [sample] = rows;
    assert.ok(sample);
    const ids = new Set(rows.map((row) => row.id));
    for (const [who, site, allowed] of [
      [priya, home, true],
      [h.admin, home, true],
      [manager, home, false],
      [bot, home, false],
      [h.admin, east, false],
    ] as const) {
      const page = await saved(audit.page(who, site, filter));
      const file = await saved(audit.startExport(who, site, filter));
      assert.ok("csv" in file);
      const entries = page.entries.filter((e) => ids.has(e.id));
      assert.equal(entries.length, allowed ? ids.size : 0);
      const entry = await readAuditEntry(h.appPool, who, site, sample.id, {
        table: "site",
        record: site,
      });
      assert.equal(entry !== null && !("error" in entry), allowed);
      for (const text of [JSON.stringify(page), file.csv]) {
        assert.doesNotMatch(
          text,
          /canary|relay\.example|hooks\.example|whsec_|ciphertext|last_intent|work_reopened|\[redacted\]/,
        );
        for (const secret of [first.secret, rotated.secret]) {
          assert.ok(secret && !text.includes(secret));
        }
        for (const words of [
          "Line board",
          "Other board",
          "Signing secret",
          "Old secret works until",
          "Private addresses",
          "Paused",
        ])
          assert.equal(text.includes(words), allowed, words);
      }
      if (!allowed) continue;
      assert.ok(
        entries.every(
          (e) =>
            e.table === "site" &&
            e.recordId === home &&
            e.actorRole === "Admin",
        ),
      );
      assert.ok(
        entries.some((e) =>
          e.fields.some((f) => f.name === "Address" && f.after === "Replaced"),
        ),
      );
      assert.ok(
        entries.some((e) => e.action === "Removed" && e.name === "Other board"),
      );
      assert.ok(
        entries.some((e) =>
          e.fields.some((f) => f.before === "Paused" && f.after === "On"),
        ),
      );
      assert.ok(
        entries.some((e) =>
          e.fields.some(
            (f) => f.before === "Line board" && f.after === "Other board",
          ),
        ),
      );
    }
  });

  it("lets a site's Admins do everything, and nobody else do or read anything", async () => {
    const on = await made();
    const off = await restored();
    const refusedAs = new Map<string, string>();

    for (const role of [
      "Requester",
      "Viewer",
      "Technician",
      "Team lead",
      "Planner",
      "Storekeeper",
      "Supervisor",
      "Manager",
    ] as const) {
      const person = await h.person(`A ${role}`);
      await roles(person, home, [role]);
      refusedAs.set(person, "role_refused");
    }
    const elsewhere = await h.person("East Admin");
    await roles(elsewhere, east, ["Admin"]);
    refusedAs.set(elsewhere, "not_found");
    const ended = await h.person("Ended Admin");
    await roles(ended, home, ["Admin"]);
    await end(ended);
    refusedAs.set(ended, "role_refused");
    refusedAs.set(await outsideAccount("Bot", ["Admin"]), "role_refused");
    refusedAs.set(
      await outsideAccount("Company bot", ["Admin"], { kind: "agent" }),
      "role_refused",
    );

    const guest = await h.app.request(
      `http://hum.test/api/sites/${home}/guests`,
      {
        method: "POST",
        headers: callHeaders(h.bearer((await h.signIn(h.admin)).token)),
        body: JSON.stringify({
          name: "Gus Guest",
          email: "gus@example.test",
          ends_on: "2030-01-01",
        }),
      },
    );
    assert.ok(guest.ok, await guest.clone().text());
    refusedAs.set(
      ((await guest.json()) as { guest: { id: string } }).guest.id,
      "not_found",
    );

    const stranger = await asAda(async (tx) => {
      const org = await createRecord(tx, "organisation", {
        name: "Example Bakery Ltd",
      });
      const person = await createRecord(tx, "person", {
        organisation_id: org.id,
        name: "Ola Other",
        company_role: "Admin",
      });
      await createRecord(tx, "login", {
        organisation_id: org.id,
        person_id: person.id,
        email: "ola@bakery.example.test",
      });
      const site = await createRecord<Site>(tx, "site", {
        organisation_id: org.id,
        name: "Bakery",
        code: "BAKE",
        time_zone: "Europe/Berlin",
        currency: "EUR",
      });
      return { person: person.id, site: site.id };
    });
    refusedAs.set(stranger.person, "not_found");

    checks = [];
    await writesNothing(async () => {
      for (const [person, error] of refusedAs)
        for (const [name, call] of Object.entries(
          everyCall(person, home, on, off),
        ))
          assert.deepEqual(await call(), { error }, `${name} as ${person}`);
      // An Admin somewhere else can't reach these through their own site.
      for (const [who, site] of [
        [elsewhere, east],
        [stranger.person, stranger.site],
      ] as const) {
        const calls = everyCall(who, site, on, off);
        for (const name of [
          "detail",
          "edit",
          "rotateSecret",
          "switchOn",
          "remove",
        ] as const)
          assert.deepEqual(await calls[name](), { error: "not_found" }, name);
        assert.deepEqual(await calls.list(), { webhooks: [] });
        assert.deepEqual(await calls.accounts(), { accounts: [] });
      }
    });
    assert.equal(checks.length, 0, "nobody makes Hum look an address up");

    const may = everyCall(priya, home, on, off);
    const version = async () =>
      (await saved(webhooks.privateAddresses(priya, home))).setting?.version;
    for (const answer of [
      await may.list(),
      await may.detail(),
      await may.accounts(),
      await may.create(),
      await webhooks.edit(priya, home, on.id, {
        ...wanted(),
        version: on.version,
        intent: randomUUID(),
      }),
      await webhooks.rotateSecret(priya, home, on.id, { intent: randomUUID() }),
      await webhooks.switchOn(priya, home, off, { intent: randomUUID() }),
      await webhooks.remove(priya, home, on.id, { intent: randomUUID() }),
      await may.privateAddresses(),
      await webhooks.changePrivateAddresses(priya, home, {
        intent: randomUUID(),
        private_addresses: "https",
        version: (await version()) ?? 0,
      }),
    ])
      assert.ok(!("error" in answer), JSON.stringify(answer));
  });

  it("creates a webhook that is on, shows its secret once and then only its age", async () => {
    const intent = randomUUID();
    const { webhook, secret, replayed } = await saved(
      create({ name: "  Line board " }, intent),
    );
    assert.equal(replayed, false);
    assert.match(secret ?? "", /^whsec_[A-Za-z0-9+/]{43}=$/);
    assert.deepEqual(webhook, {
      id: intent,
      version: 1,
      name: "Line board",
      address: "https://hooks.example.test/in",
      events: ["work_order_created"],
      account: {
        id: lineWatch,
        name: "Line Watch",
        roles: ["Planner"],
        dedicated: false,
      },
      off: null,
      secret_issued_at: webhook.secret_issued_at,
      old_secret_works_until: null,
      called_by: [],
      resendable_count: 0,
      updated_at: webhook.updated_at,
      updated_by_name: "Ada Admin",
    });
    assert.ok(webhook.secret_issued_at);
    assert.deepEqual(await webhooks.list(h.admin, home), {
      webhooks: [webhook],
    });
    assert.deepEqual(await webhooks.detail(h.admin, home, intent), { webhook });
    const { rows } = await h.pool.query(
      "SELECT address_host, off_reason FROM webhook WHERE id = $1",
      [intent],
    );
    assert.deepEqual(rows, [
      { address_host: "hooks.example.test", off_reason: null },
    ]);
    const audited = await h.pool.query(
      "SELECT actor_role FROM audit_entry WHERE table_name = 'webhook' AND record_id = $1",
      [intent],
    );
    assert.deepEqual(audited.rows, [{ actor_role: "Admin" }]);
  });

  it("names what is missing or unknown, and allows no events", async () => {
    await writesNothing(async () => {
      for (const [over, refused] of [
        [{ name: " " }, { field: "name", problem: "blank" }],
        [{ name: "x".repeat(500) }, { field: "name", problem: "too_long" }],
        [{ address: "" }, { field: "address", problem: "blank" }],
        [
          { events: ["work_order_created", "toString"] },
          { field: "events", problem: "unknown" },
        ],
        [{ account: { role: "Owner" } }, { field: "role", problem: "unknown" }],
        // Home Plant takes requests without signing in (#287).
        [
          { account: { role: "Requester" } },
          { field: "role", problem: "requester_no_sign_in" },
        ],
      ] as const)
        assert.deepEqual(await create(over), { error: "invalid", ...refused });
      for (const address of ["https://hooks.example.test/a\nb", "https:// a/"])
        assert.deepEqual(await create({ address }), {
          error: "address_refused",
          reason: "invalid_address",
        });
      assert.deepEqual(await create({}, "not-an-id"), { error: "bad_request" });
    });
    assert.deepEqual((await made({ events: [] })).events, []);
  });

  it("refuses the three notices only people get, alone or beside others, new or changed (Event rules 1)", async () => {
    const { id, version } = await made({ events: ["work_order_created"] });
    const refused = { error: "invalid", field: "events", problem: "unknown" };
    await writesNothing(async () => {
      for (const kind of [
        "automation_rule_notice",
        "automation_rule_paused",
        "purchase_suggested",
      ])
        for (const events of [[kind], ["work_order_created", kind]]) {
          assert.deepEqual(await create({ events }), refused, kind);
          assert.deepEqual(
            await edit({ id, version }, { events }),
            refused,
            kind,
          );
        }
    });
  });

  it("keeps such a notice from before until an edit leaves it out, also after a restore", async () => {
    const before = [
      "automation_rule_notice",
      "automation_rule_paused",
      "purchase_suggested",
      "work_order_created",
    ];
    const id = await restored({ events: before });
    const read = async () =>
      (await saved(webhooks.detail(h.admin, home, id))).webhook;
    const { version, events } = await read();
    assert.deepEqual(events, before);
    await writesNothing(async () => {
      assert.deepEqual(await edit({ id, version }, { events: before }), {
        error: "invalid",
        field: "events",
        problem: "unknown",
      });
    });
    await saved(edit({ id, version }, { events: ["work_order_created"] }));
    const now = await read();
    assert.deepEqual(now.events, ["work_order_created"]);
    assert.equal(now.name, "Other board");
    assert.equal(now.off?.reason, "restore");
  });

  it("saves nothing for an address the check refuses or can't check", async () => {
    const hook = await made();
    const off = await restored();
    const refused = { outcome: "refused", reason: "certificate" } as const;
    const expiredAt = new Date("2026-12-02T00:00:00Z");
    for (const [answer, error] of [
      ...(
        [
          "invalid_address",
          "https_required",
          "cloud_internal",
          "private_address",
          "unexpected_address",
          "not_found",
        ] as const
      ).map(
        (reason) =>
          [
            { outcome: "refused", reason },
            { error: "address_refused", reason },
          ] as const,
      ),
      [
        { ...refused, problem: "expired", expiredAt },
        {
          error: "address_refused",
          reason: "certificate",
          problem: "expired",
          expired_at: expiredAt.toISOString(),
        },
      ],
      ...(["expired", "not_yet_valid", "wrong_name", "untrusted"] as const).map(
        (problem) =>
          [
            { ...refused, problem },
            { error: "address_refused", reason: "certificate", problem },
          ] as const,
      ),
      [{ outcome: "no_answer" }, { error: "address_no_answer" }],
    ] as const) {
      result = answer;
      await writesNothing(async () => {
        assert.deepEqual(await create(), error);
        assert.deepEqual(await edit(hook), error);
        assert.deepEqual(
          await webhooks.switchOn(h.admin, home, off, { intent: randomUUID() }),
          error,
        );
      });
    }
    during = async () => {
      throw new Error("a check that breaks");
    };
    assert.deepEqual(await create(), { error: "address_no_answer" });
  });

  it("offers live accounts with a role here that act for nobody, and runs as no other", async () => {
    const ended = await outsideAccount("Ended", ["Planner"]);
    await end(ended);
    const staff = await h.person("Dana Whitfield");
    await roles(staff, home, ["Planner"]);
    const unusable = [
      ended,
      staff,
      await outsideAccount("Helper", ["Planner"], { acts_for_id: staff }),
      await outsideAccount("Roleless", []),
      await outsideAccount("East only", ["Planner"], {}, east),
      (await made({ account: { role: "Viewer" } })).account.id,
      randomUUID(),
      "nobody",
    ];
    const { accounts } = await saved(webhooks.accounts(h.admin, home));
    const offered = new Map(accounts.map((a) => [a.id, a]));
    assert.deepEqual(offered.get(lineWatch), {
      id: lineWatch,
      name: "Line Watch",
      roles: ["Planner"],
    });
    const hook = await made();
    await writesNothing(async () => {
      for (const id of unusable) {
        assert.ok(!offered.has(id), id);
        for (const call of [create, (o: object) => edit(hook, o)])
          assert.deepEqual(await call({ account: { id } }), {
            error: "account_unavailable",
          });
      }
    });
  });

  describe("an account made for a webhook", () => {
    const person = async (id: string) =>
      (
        await h.pool.query(
          "SELECT name, access_ended_at IS NOT NULL AS ended, access_generation::int AS generation FROM person WHERE id = $1",
          [id],
        )
      ).rows[0];
    const rolesHere = async (id: string) =>
      (await saved(webhooks.list(h.admin, home))).webhooks.find(
        (w) => w.account.id === id,
      )?.account.roles;

    it("takes the webhook's name and role, and follows both", async () => {
      const hook = await made({ account: { role: "Technician" } });
      const { id } = hook.account;
      assert.deepEqual(hook.account, {
        id,
        name: "Line board",
        roles: ["Technician"],
        dedicated: true,
      });
      const changed = await saved(
        edit(hook, { name: "Dock board", account: { role: "Storekeeper" } }),
      );
      assert.deepEqual(changed.webhook.account, {
        id,
        name: "Dock board",
        roles: ["Storekeeper"],
        dedicated: true,
      });
      assert.deepEqual(await rolesHere(id), ["Storekeeper"]);
    });

    it("loses its access when the webhook is removed or runs as another", async () => {
      const removed = await made({ account: { role: "Viewer" } });
      await saved(
        webhooks.remove(h.admin, home, removed.id, { intent: randomUUID() }),
      );
      const moved = await made({ account: { role: "Viewer" } });
      const after = await saved(edit(moved));
      assert.equal(after.webhook.account.id, lineWatch);
      for (const { account } of [removed, moved])
        assert.deepEqual(await person(account.id), {
          name: "Line board",
          ended: true,
          generation: 1,
        });
      assert.equal((await person(lineWatch)).ended, false);
      const back = await saved(
        edit(after.webhook, { account: { role: "Viewer" } }),
      );
      assert.notEqual(back.webhook.account.id, moved.account.id);
    });

    it("leaves nothing behind when the role can't be given", async () => {
      const hook = await made();
      await writesNothing(async () => {
        assert.deepEqual(
          await edit(hook, { name: "Ghost", account: { role: "Requester" } }),
          {
            error: "invalid",
            field: "role",
            problem: "requester_no_sign_in",
          },
        );
      });
      assert.equal(
        await count(
          h.pool,
          "SELECT count(*) AS n FROM person WHERE name = 'Ghost'",
        ),
        0,
      );
    });

    it("comes back from a restore, which makes every agent read-only", async () => {
      const account_id = await outsideAccount("Line board", ["Technician"], {
        kind: "webhook",
      });
      const id = await restored({ account_id });
      // As #1487's restore does it. Its CHECK constraints still apply.
      const db = await h.pool.connect();
      try {
        await db.query("BEGIN; ALTER TABLE agent DISABLE TRIGGER USER");
        await db.query(
          "UPDATE agent SET read_only_at=now(), read_only_by=$1 WHERE read_only_at IS NULL",
          [h.admin],
        );
        // The other agents of this file stay as they were.
        await db.query(
          "UPDATE agent SET read_only_at=NULL, read_only_by=NULL WHERE id <> $1",
          [account_id],
        );
        await db.query("ALTER TABLE agent ENABLE TRIGGER USER; COMMIT");
      } finally {
        await db.query("ROLLBACK");
        db.release();
      }
      assert.deepEqual(await webhooks.deliveryTarget(id), { notSent: "off" });

      const on = await saved(
        webhooks.switchOn(h.admin, home, id, { intent: randomUUID() }),
      );
      assert.ok(on.secret);
      assert.partialDeepStrictEqual(await target(id), {
        accountId: account_id,
        held: { company: null, site: ["Technician"] },
        secrets: [on.secret],
      });
      const agents = createAgentsService({ pool: h.appPool });
      await writesNothing(async () => {
        for (const answer of [
          await agents.detail(h.admin, account_id),
          await agents.setReadOnly(h.admin, account_id, { on: false }),
        ])
          assert.deepEqual(answer, { error: "not_found" });
      });
    });

    it("is no agent, integration or person at work anywhere in Hum", async () => {
      const agents = createAgentsService({ pool: h.appPool });
      const people = createPeopleService({ pool: h.appPool, auth: h.auth });
      const sites = createSitesService({ pool: h.appPool });
      const counted = async () => {
        const [site] = (await sites.list(h.admin)).sites.filter(
          (s) => s.id === home,
        );
        assert.ok(site && site.people > 0);
        return site.people;
      };
      const before = await counted();
      const hook = await made({
        name: "Hidden board",
        account: { role: "Technician" },
      });
      const { id } = hook.account;
      assert.equal(await counted(), before, "not counted as a person");

      const listed = (await agents.rowsAt(h.admin, home)).map((a) => a.id);
      assert.ok(listed.includes(lineWatch));
      assert.ok(!listed.includes(id));
      assert.ok(!(await peopleOf(h.appPool, home)).some((p) => p.id === id));
      const { rows } = await h.pool.query(
        "SELECT hum_site_worker($1, $2) AS works",
        [home, id],
      );
      assert.deepEqual(rows, [{ works: false }]);

      const shown = await outsideAccount("Shown", ["Planner"]);
      const calls = (account: string, from: Role) => [
        () => agents.detail(h.admin, account),
        () => agents.issueKey(h.admin, account),
        () =>
          agents.setGrant(h.admin, account, {
            site_id: home,
            action: "planWorkOrders",
            on: true,
          }),
        () => agents.setReadOnly(h.admin, account, { on: true }),
        () =>
          agents.changeRoles(h.admin, account, {
            scope: "site",
            site_id: home,
            from: [from],
            roles: ["Viewer"],
          }),
      ];
      for (const call of calls(shown, "Planner")) {
        const answer = await call();
        assert.ok(!("error" in answer), JSON.stringify(answer));
      }
      await writesNothing(async () => {
        for (const call of [
          ...calls(id, "Technician"),
          () => people.detail(h.admin, id),
          () => people.endAccess(h.admin, id),
        ])
          assert.deepEqual(await call(), { error: "not_found" });
      });

      const audit = createAuditService({ pool: h.appPool });
      const page = await audit.page(h.admin, home, {});
      assert.ok(!("error" in page));
      const about = page.entries.filter((e) =>
        JSON.stringify(e).includes("Hidden board"),
      );
      assert.ok(about.length > 0, "its role is in the audit trail");
      assert.ok(!/agent|integration/i.test(JSON.stringify(about)));
    });
  });

  describe("something that changes while the address is checked", () => {
    /** What each checked save answers when `change` happens during its check. */
    async function interrupted(
      change: (webhook: { id: string; version: number }) => Promise<unknown>,
      expected: object,
      saves: readonly ("create" | "edit" | "switchOn")[],
      who = h.admin,
    ) {
      for (const save of saves) {
        during = async () => {};
        const hook =
          save === "switchOn"
            ? { id: await restored(), version: 1 }
            : await made();
        let before = 0;
        during = async () => {
          during = async () => {};
          await change(hook);
          before = await entries();
        };
        const intent = randomUUID();
        const answer =
          save === "create"
            ? await webhooks.create(who, home, { ...wanted(), intent })
            : save === "edit"
              ? await webhooks.edit(who, home, hook.id, {
                  ...wanted(),
                  version: hook.version,
                  intent,
                })
              : await webhooks.switchOn(who, home, hook.id, { intent });
        assert.partialDeepStrictEqual(answer, expected, save);
        assert.ok(before > 0, "the change happened");
        assert.equal(await entries(), before, `${save} writes nothing`);
      }
    }
    const all = ["create", "edit", "switchOn"] as const;

    it("ends with the actor's access or role taken away", async () => {
      for (const [name, change, error] of [
        ["Ending Admin", end, "role_refused"],
        [
          "Leaving Admin",
          (id: string) =>
            asAda(async (tx) => {
              const { rows } = await tx.client.query(
                "SELECT id FROM site_member WHERE person_id = $1 AND deleted_at IS NULL",
                [id],
              );
              await removeRecord(tx, "site_member", rows[0].id, { roles: [] });
            }),
          "not_found",
        ],
        [
          "Demoted Admin",
          (id: string) => roles(id, home, ["Manager"]),
          "role_refused",
        ],
      ] as const)
        for (const save of all) {
          const who = await h.person(`${name} ${save}`);
          await roles(who, home, ["Admin"]);
          await interrupted(() => change(who), { error }, [save], who);
        }
    });

    it("ends with the private setting changed", async () => {
      let to: PrivateAddresses = "refused";
      await interrupted(
        () => {
          to = to === "https" ? "http" : "https";
          return allow(to);
        },
        { error: "settings_changed" },
        all,
      );
    });

    it("ends with the webhook edited or removed", async () => {
      await interrupted(
        ({ id, version }) =>
          webhooks.edit(priya, home, id, {
            ...wanted({ name: "Priya's board" }),
            version,
            intent: randomUUID(),
          }),
        { error: "changed", by_name: "Priya Natarajan" },
        ["edit", "switchOn"],
      );
      await interrupted(
        ({ id }) =>
          webhooks.remove(h.admin, home, id, { intent: randomUUID() }),
        { error: "not_found" },
        ["edit", "switchOn"],
      );
    });

    it("ends with the chosen account's access ended", async () => {
      const kept = lineWatch;
      for (const save of ["create", "edit"] as const) {
        lineWatch = await outsideAccount(`Going ${save}`, ["Planner"]);
        await interrupted(
          () => end(lineWatch),
          { error: "account_unavailable" },
          [save],
        );
      }
      lineWatch = kept;
    });

    it("still finds the database's only connection free", async () => {
      const only = new pg.Pool({
        connectionString: h.appPool.options.connectionString,
        max: 1,
        connectionTimeoutMillis: 2_000,
      });
      try {
        webhooks = setup({ pool: only });
        let asked = 0;
        during = async () => {
          await only.query("SELECT 1");
          const locks = await h.pool.query(
            "SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND database = (SELECT oid FROM pg_database WHERE datname = current_database())",
          );
          assert.equal(locks.rowCount, 0);
          asked++;
        };
        const hook = await made();
        await saved(edit(hook));
        await saved(
          webhooks.switchOn(h.admin, home, await restored(), {
            intent: randomUUID(),
          }),
        );
        assert.equal(asked, 3);
      } finally {
        await only.end();
      }
    });
  });

  it("refuses an edit made from an older version, and says who changed it", async () => {
    const hook = await made();
    const first = await saved(
      webhooks.edit(priya, home, hook.id, {
        ...wanted({ name: "Priya's board" }),
        version: hook.version,
        intent: randomUUID(),
      }),
    );
    checks = [];
    await writesNothing(async () => {
      assert.deepEqual(await edit(hook), {
        error: "changed",
        by_name: "Priya Natarajan",
        at: first.webhook.updated_at,
      });
    });
    assert.equal(checks.length, 0);
  });

  describe("an intent sent again", () => {
    /** The same answer without a check, a write or the secret. */
    async function replays(again: () => Promise<WebhookSecretIssued | object>) {
      checks = [];
      const answer = await writesNothing(again);
      assert.partialDeepStrictEqual(answer, { replayed: true });
      assert.ok(!("secret" in answer) || answer.secret === null);
      assert.equal(checks.length, 0);
    }
    const conflict = { error: "intent_conflict" };

    it("answers a create, and refuses it with another body or elsewhere", async () => {
      for (const account of [{ id: lineWatch }, { role: "Viewer" }]) {
        const intent = randomUUID();
        const events = ["work_order_created", "asset_changed"];
        await saved(create({ account, events }, intent));
        await replays(() =>
          create({ account, events: [...events].reverse() }, intent),
        );
        await replays(() => create({ account, events }, intent.toUpperCase()));
        await writesNothing(async () => {
          for (const over of [
            { name: "Another" },
            { address: "https://hooks.example.test/other" },
            { events: [] },
            { account: { role: "Manager" } },
          ])
            assert.deepEqual(
              await create({ account, events, ...over }, intent),
              conflict,
            );
          assert.deepEqual(
            await webhooks.create(h.admin, east, {
              ...wanted({ account, events }),
              intent,
            }),
            conflict,
          );
          for (const reused of [
            webhooks.rotateSecret(h.admin, home, intent, { intent }),
            webhooks.remove(h.admin, home, intent, { intent }),
            edit({ id: intent, version: 1 }, { account, events }, intent),
          ])
            assert.deepEqual(await reused, conflict);
        });
        await saved(
          webhooks.remove(h.admin, home, intent, { intent: randomUUID() }),
        );
        assert.deepEqual(await create({ account, events }, intent), conflict);
      }
    });

    it("answers an edit, a new secret, a switch-on, a removal and a setting", async () => {
      const hook = await made();
      const other = await made();
      const intent = randomUUID();
      const edited = await saved(edit(hook, {}, intent));
      await replays(() => edit(hook, {}, intent));
      assert.deepEqual(await edit(hook, { name: "Third" }, intent), conflict);
      assert.deepEqual(await edit(other, {}, intent), conflict);

      const rotation = { intent: randomUUID() };
      const rotated = await saved(
        webhooks.rotateSecret(h.admin, home, hook.id, rotation),
      );
      assert.ok(rotated.secret);
      await replays(() =>
        webhooks.rotateSecret(h.admin, home, hook.id, rotation),
      );
      assert.deepEqual(
        await webhooks.rotateSecret(h.admin, home, other.id, rotation),
        conflict,
      );
      assert.deepEqual(
        await edit(
          { ...edited.webhook, version: rotated.webhook.version },
          {},
          rotation.intent,
        ),
        conflict,
      );

      const off = await restored();
      const switching = { intent: randomUUID() };
      assert.ok(
        (await saved(webhooks.switchOn(h.admin, home, off, switching))).secret,
      );
      await replays(() => webhooks.switchOn(h.admin, home, off, switching));

      const removing = { intent: randomUUID() };
      await saved(webhooks.remove(h.admin, home, off, removing));
      await replays(() => webhooks.remove(h.admin, home, off, removing));
      assert.deepEqual(
        await webhooks.remove(h.admin, home, off, { intent: randomUUID() }),
        { error: "not_found" },
      );
      assert.deepEqual(
        await webhooks.remove(h.admin, home, other.id, removing),
        conflict,
      );

      const { setting } = await saved(webhooks.privateAddresses(h.admin, home));
      const change = {
        intent: randomUUID(),
        version: setting?.version ?? 0,
        private_addresses: "https",
      } as const;
      await saved(webhooks.changePrivateAddresses(h.admin, home, change));
      await replays(() =>
        webhooks.changePrivateAddresses(h.admin, home, change),
      );
      for (const [site, over] of [
        [home, { private_addresses: "http" }],
        [east, {}],
        [home, { intent: removing.intent }],
      ] as const)
        assert.deepEqual(
          await webhooks.changePrivateAddresses(h.admin, site, {
            ...change,
            ...over,
          }),
          conflict,
        );
    });

    it("gives two at once one result", async () => {
      const intent = randomUUID();
      let waiting = 0;
      let bothChecking = () => {};
      const both = new Promise<void>((done) => {
        bothChecking = done;
      });
      during = async () => {
        if (++waiting === 2) bothChecking();
        await both;
      };
      const account = { role: "Viewer" };
      const answers = await Promise.all([
        saved(create({ name: "Twice", account }, intent)),
        saved(create({ name: "Twice", account }, intent)),
      ]);
      assert.deepEqual(answers.map((a) => a.replayed).sort(), [false, true]);
      assert.equal(answers.filter((a) => a.secret !== null).length, 1);
      assert.deepEqual(answers[0]?.webhook, answers[1]?.webhook);
      for (const [table, where] of [
        ["webhook", "id = $1"],
        ["webhook_secret", "webhook_id = $1"],
      ])
        assert.equal(
          await count(
            h.pool,
            `SELECT count(*) AS n FROM ${table} WHERE ${where}`,
            [intent],
          ),
          1,
        );
      assert.equal(
        await count(
          h.pool,
          "SELECT count(*) AS n FROM person WHERE name = 'Twice'",
        ),
        1,
      );
      during = async () => {};

      const rotation = { intent: randomUUID() };
      const rotations = await Promise.all(
        [1, 2].map(() =>
          saved(webhooks.rotateSecret(h.admin, home, intent, rotation)),
        ),
      );
      assert.equal(rotations.filter((a) => a.secret !== null).length, 1);
    });
  });

  describe("signing secrets", () => {
    const rotate = (id: string) =>
      webhooks.rotateSecret(h.admin, home, id, { intent: randomUUID() });
    const kept = async (id: string) =>
      (
        await h.pool.query(
          "SELECT secret_ciphertext IS NOT NULL AS kept, deleted_at IS NOT NULL AS removed FROM webhook_secret WHERE webhook_id = $1 ORDER BY created_at",
          [id],
        )
      ).rows;

    it("lets the old one work for 24 hours, and a second new one wait until then", async () => {
      const { webhook, secret: first } = await saved(create());
      const { id } = webhook;
      assert.deepEqual((await target(id)).secrets, [first]);
      const start = clock;
      const until = new Date(start.getTime() + 24 * HOUR);

      const { webhook: after, secret: second } = await saved(rotate(id));
      assert.equal(after.old_secret_works_until, until.toISOString());
      assert.deepEqual((await target(id)).secrets, [second, first]);

      clock = new Date(until.getTime() - 1);
      assert.deepEqual((await target(id)).secrets, [second, first]);
      await writesNothing(async () => {
        assert.deepEqual(await rotate(id), {
          error: "rotation_waits",
          until: until.toISOString(),
        });
      });

      clock = until;
      assert.deepEqual((await target(id)).secrets, [second]);
      const { secret: third } = await saved(rotate(id));
      assert.deepEqual((await target(id)).secrets, [third, second]);
      assert.deepEqual(await kept(id), [
        { kept: false, removed: true },
        { kept: true, removed: false },
        { kept: true, removed: false },
      ]);

      await saved(webhooks.remove(h.admin, home, id, { intent: randomUUID() }));
      assert.deepEqual(
        await kept(id),
        Array(3).fill({ kept: false, removed: true }),
      );
      assert.deepEqual(await webhooks.deliveryTarget(id), {
        notSent: "removed",
      });
    });

    it("needs the server's key, and changes nothing without it or with another", async () => {
      const hook = await made();
      const off = await restored();
      const unavailable = { error: "webhook_secret_unavailable" };
      for (const key of [null, randomBytes(32)]) {
        webhooks = setup({ secretKey: key });
        await writesNothing(async () => {
          assert.deepEqual(await rotate(hook.id), unavailable);
          if (key === null) {
            assert.deepEqual(await create(), unavailable);
            assert.deepEqual(
              await webhooks.switchOn(h.admin, home, off, {
                intent: randomUUID(),
              }),
              unavailable,
            );
          }
        });
        assert.deepEqual(await webhooks.deliveryTarget(hook.id), {
          notSent: "secret_unavailable",
        });
      }
    });

    it("does not use the old secret alone after the current one is cleared", async () => {
      const hook = await made();
      const intent = randomUUID();
      await saved(webhooks.rotateSecret(h.admin, home, hook.id, { intent }));
      await asAda((tx) =>
        removeRecord(tx, "webhook_secret", intent, { secret_ciphertext: null }),
      );
      assert.deepEqual(await webhooks.deliveryTarget(hook.id), {
        notSent: "no_secret",
      });
    });

    it("opens a secret only on its own webhook, site and row", async () => {
      const one = await made();
      const two = await made();
      await h.pool.query(
        "ALTER TABLE webhook_secret DISABLE TRIGGER hum_a_webhook_secret_rules",
      );
      try {
        await asAda(async (tx) => {
          const sealed = async (id: string) =>
            (
              await tx.client.query(
                "SELECT id, secret_ciphertext FROM webhook_secret WHERE webhook_id = $1",
                [id],
              )
            ).rows[0];
          await updateRecord(
            tx,
            "webhook_secret",
            (await sealed(two.id)).id as string,
            { secret_ciphertext: (await sealed(one.id)).secret_ciphertext },
          );
        });
      } finally {
        await h.pool.query(
          "ALTER TABLE webhook_secret ENABLE TRIGGER hum_a_webhook_secret_rules",
        );
      }
      assert.deepEqual(await webhooks.deliveryTarget(two.id), {
        notSent: "secret_unavailable",
      });
      assert.equal((await target(one.id)).secrets.length, 1);
    });
  });

  it("brings a restored webhook back off, and on with its only secret", async () => {
    const id = await restored();
    const { webhook } = await saved(webhooks.detail(h.admin, home, id));
    assert.deepEqual(webhook.off, {
      reason: "restore",
      since: "2026-12-24T07:00:00.000Z",
    });
    assert.equal(webhook.secret_issued_at, null);
    assert.deepEqual(await webhooks.deliveryTarget(id), { notSent: "off" });
    await writesNothing(async () => {
      assert.deepEqual(
        await webhooks.rotateSecret(h.admin, home, id, {
          intent: randomUUID(),
        }),
        { error: "webhook_off" },
      );
    });
    const changed = await saved(edit(webhook));
    assert.ok(changed.webhook.off, "an edit doesn't switch it on");

    const on = await saved(
      webhooks.switchOn(h.admin, home, id, { intent: randomUUID() }),
    );
    assert.equal(on.webhook.off, null);
    assert.equal(on.webhook.old_secret_works_until, null);
    assert.deepEqual((await target(id)).secrets, [on.secret]);
    await writesNothing(async () => {
      assert.deepEqual(
        await webhooks.switchOn(h.admin, home, id, { intent: randomUUID() }),
        { error: "webhook_on" },
      );
    });
  });

  describe("private addresses", () => {
    const change = async (
      private_addresses: PrivateAddresses,
      over: { version?: number; confirmed?: string[] } = {},
    ) =>
      webhooks.changePrivateAddresses(h.admin, home, {
        intent: randomUUID(),
        version: (await saved(webhooks.privateAddresses(h.admin, home))).setting
          ?.version as number,
        private_addresses,
        ...over,
      });

    it("are refused until the site allows them, and checked by what it allows", async () => {
      for (const to of ["refused", "https", "http"] as const) {
        await allow(to);
        checks = [];
        await made();
        assert.deepEqual(checks, [
          { install: "self_host", privateAddresses: to },
        ]);
      }
    });

    it("name the webhooks that would fail, and wait for a yes to each", async () => {
      await allow("http");
      const at = async (needs: "nothing" | "private" | "private_http") => {
        result = { outcome: "ok", needs };
        const { id, name } = await made({ name: needs });
        return { id, name };
      };
      await at("nothing");
      const secure = await at("private");
      const plain = await at("private_http");
      const waits = (webhooks: object[]) => ({
        error: "webhooks_need_private",
        webhooks,
      });
      await writesNothing(async () => {
        assert.deepEqual(await change("https"), waits([plain]));
        assert.deepEqual(await change("refused"), waits([secure, plain]));
        assert.deepEqual(
          await change("refused", { confirmed: [plain.id] }),
          waits([secure, plain]),
          "one added since it was asked is asked about again",
        );
      });
      await saved(change("https", { confirmed: [plain.id] }));
      assert.deepEqual(
        await change("refused"),
        waits([secure]),
        "one that failed already isn't named again",
      );
      await saved(change("refused", { confirmed: [secure.id] }));
      await saved(change("http"));
    });

    it("refuse a change made from an older version", async () => {
      await saved(change("https"));
      await writesNothing(async () => {
        assert.deepEqual(await change("http", { version: 0 }), {
          error: "settings_changed",
        });
        assert.deepEqual(await change("any" as PrivateAddresses), {
          error: "bad_request",
        });
      });
    });

    for (const [where, stated, install, error] of [
      ["on Hum Cloud", "cloud", "cloud", "cloud_install"],
      ["on an unstated install", null, "unstated", "install_unstated"],
    ] as const) {
      it(`don't exist ${where}, whatever a stored setting says`, async () => {
        await allow("http");
        const hook = await made();
        webhooks = setup({ statement: { stated } });
        assert.deepEqual(await webhooks.privateAddresses(h.admin, home), {
          setting: null,
          install,
        });
        await writesNothing(async () => {
          assert.deepEqual(
            await webhooks.changePrivateAddresses(h.admin, home, {
              intent: randomUUID(),
              version: 1,
              private_addresses: "refused",
            }),
            { error },
          );
        });
        checks = [];
        await saved(edit(hook));
        await made();
        assert.deepEqual(checks, [{ install }, { install }]);
        assert.deepEqual((await target(hook.id)).policy, { install });
      });

      it(`are refused ${where} when a restored webhook is switched on`, async () => {
        await allow("http");
        const id = await restored({
          address: "https://board.example.test/in",
          address_host: "board.example.test",
        });
        webhooks = setup({
          statement: { stated },
          check: createWebhookSaveCheck({
            resolve: async () => ["10.20.0.7"],
            connect: () => assert.fail("nothing is dialled"),
          }),
        });
        await writesNothing(async () => {
          assert.deepEqual(
            await webhooks.switchOn(h.admin, home, id, {
              intent: randomUUID(),
            }),
            { error: "address_refused", reason: "private_address" },
          );
        });
      });
    }

    it("never include the machine itself, under any setting", async () => {
      for (const stated of ["self_host", "cloud", null] as const)
        for (const to of ["refused", "https", "http"] as const) {
          webhooks = setup();
          await allow(to);
          webhooks = setup({
            statement: { stated },
            check: createWebhookSaveCheck({
              resolve: async () => ["169.254.169.254"],
              connect: () => assert.fail("nothing is dialled"),
            }),
          });
          await writesNothing(async () => {
            assert.deepEqual(await create(), {
              error: "address_refused",
              reason: "cloud_internal",
            });
          });
        }
    });
  });

  it("says who a delivery is sent as now, or why it isn't", async () => {
    const own = await outsideAccount("Dock Watch", ["Planner"]);
    const hook = await made({ account: { id: own } });
    assert.partialDeepStrictEqual(await target(hook.id), {
      siteId: home,
      address: "https://hooks.example.test/in",
      policy: { install: "self_host", privateAddresses: "refused" },
      events: ["work_order_created"],
      accountId: own,
      held: { company: null, site: ["Planner"] },
    });
    await roles(own, home, ["Technician"]);
    assert.deepEqual((await target(hook.id)).held.site, ["Technician"]);
    await roles(own, home, []);
    const stopped = { notSent: "no_access" };
    assert.deepEqual(await webhooks.deliveryTarget(hook.id), stopped);
    const { webhook } = await saved(webhooks.detail(h.admin, home, hook.id));
    assert.deepEqual(webhook.account.roles, []);
    await roles(own, home, ["Technician"]);
    await end(own);
    assert.deepEqual(await webhooks.deliveryTarget(hook.id), stopped);

    const bare = await restored({ off_reason: null, off_since: null });
    assert.deepEqual(await webhooks.deliveryTarget(bare), {
      notSent: "no_secret",
    });
    assert.deepEqual(await webhooks.deliveryTarget(randomUUID()), {
      notSent: "removed",
    });
  });

  it("keeps an address and a secret out of every other table, sync, an error and the console", async (t) => {
    const canary = () => `canary${randomBytes(12).toString("hex")}`;
    const [inPath, inQuery, inUser, inBroken] = [
      canary(),
      canary(),
      canary(),
      canary(),
    ];
    const printed: string[] = [];
    for (const stream of [process.stdout, process.stderr]) {
      const write = stream.write.bind(stream);
      t.mock.method(stream, "write", ((...args: Parameters<typeof write>) => {
        printed.push(String(args[0]));
        return write(...args);
      }) as typeof stream.write);
    }

    const address = `https://hooks.example.test/${inPath}?token=${inQuery}`;
    const first = await saved(create({ address, account: { role: "Viewer" } }));
    const { id } = first.webhook;
    const second = await saved(
      webhooks.rotateSecret(h.admin, home, id, { intent: randomUUID() }),
    );
    await saved(
      edit(second.webhook, { address: `${address}&more=${inQuery}` }),
    );

    webhooks = setup({
      check: createWebhookSaveCheck({
        resolve: async () => assert.fail("nothing is looked up"),
      }),
    });
    assert.deepEqual(
      await create({ address: `https://${inUser}:x@hooks.example.test/` }),
      { error: "address_refused", reason: "invalid_address" },
    );
    webhooks = setup();

    await h.pool.query(
      "ALTER TABLE webhook ADD CONSTRAINT webhook_test CHECK (name <> 'Broken')",
    );
    let thrown: unknown;
    try {
      await create({
        name: "Broken",
        address: `https://hooks.example.test/${inBroken}`,
      });
    } catch (error) {
      thrown = error;
    } finally {
      await h.pool.query("ALTER TABLE webhook DROP CONSTRAINT webhook_test");
    }
    assert.ok(thrown instanceof Error);
    const error = inspect(thrown, { showHidden: true, depth: null });
    assert.match(error, /23514, webhook_test/);

    const session = await h.signIn(h.admin);
    const headers = callHeaders(h.bearer(session.token));
    const pull = await h.app.request("http://hum.test/api/sync/pull", {
      method: "POST",
      headers,
      body: JSON.stringify({ site_id: home, cursors: {} }),
    });
    assert.equal(pull.status, 200, await pull.clone().text());
    const synced = await pull.text();
    assert.ok(Object.keys(JSON.parse(synced) as PullResponse).length > 0);
    const audit = await h.app.request(
      `http://hum.test/api/sites/${home}/audit`,
      { headers },
    );
    assert.equal(audit.status, 200);
    const auditPage = await audit.text();

    const secrets = [first.secret, second.secret] as string[];
    const hidden = [inPath, inQuery, inUser, inBroken, ...secrets] as string[];
    const { rows: tables } = await h.pool.query<{ name: string }>(
      `SELECT table_name AS name FROM information_schema.tables
       WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`,
    );
    assert.ok(tables.length > 100);
    for (const { name } of tables)
      for (const text of name === "webhook"
        ? [inUser, inBroken, ...secrets]
        : hidden)
        assert.equal(
          await count(
            h.pool,
            `SELECT count(*) AS n FROM "${name}" t WHERE strpos(to_jsonb(t)::text, $1) > 0`,
            [text],
          ),
          0,
          name,
        );
    for (const [where, text] of Object.entries({
      synced,
      auditPage,
      error,
      printed: printed.join(""),
    }))
      for (const secret of hidden)
        assert.ok(!text.includes(secret), `${where} holds a secret`);
    assert.ok(
      (await target(id)).address.includes(inQuery),
      "the address is still whole for a delivery",
    );
  });

  it("saves a real address and sends to it, signed with the secret it showed", async (t) => {
    const dir = mkdtempSync(path.join(tmpdir(), "hum-webhook-setup-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const file = (name: string) => path.join(dir, name);
    execFileSync(
      "openssl",
      [
        ...["req", "-x509", "-newkey", "ec", "-pkeyopt"],
        ...["ec_paramgen_curve:prime256v1", "-nodes", "-days", "2"],
        ...["-subj", "/CN=hooks.example.test"],
        ...["-addext", "subjectAltName=DNS:hooks.example.test"],
        ...["-keyout", file("key"), "-out", file("crt")],
      ],
      { stdio: "pipe" },
    );
    const cert = readFileSync(file("crt"), "utf8");
    const trusted = tls.getCACertificates("default");
    tls.setDefaultCACertificates([cert]);
    t.after(() => tls.setDefaultCACertificates(trusted));

    const received: { url?: string; headers: http.IncomingHttpHeaders }[] = [];
    let body = "";
    const server = https.createServer(
      { key: readFileSync(file("key")), cert },
      async (req, res) => {
        for await (const chunk of req) body += chunk;
        received.push({ url: req.url, headers: req.headers });
        res.end();
      },
    );
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    t.after(() => server.close());
    const { port } = server.address() as AddressInfo;
    const loopback = {
      resolve: async () => ["10.20.0.7"],
      connect: () => net.connect({ host: "127.0.0.1", port }),
    };

    await allow("https");
    webhooks = setup({ check: createWebhookSaveCheck(loopback) });
    const { webhook, secret } = await saved(
      create({ address: "https://hooks.example.test/in?line=3" }),
    );
    assert.equal(received.length, 0, "a save sends nothing");

    const occurredAt = new Date();
    const sent = await createWebhookSender(loopback)({
      ...(await target(webhook.id)),
      id: randomUUID(),
      event: { type: "work_order_created", version: 1, occurredAt, data: {} },
    });
    assert.deepEqual(sent, { outcome: "accepted", status: 200 });
    const [request] = received;
    assert.equal(request?.url, "/in?line=3");
    const signature = createHmac(
      "sha256",
      Buffer.from((secret ?? "").slice("whsec_".length), "base64"),
    )
      .update(
        `${request?.headers["webhook-id"]}.${request?.headers["webhook-timestamp"]}.${body}`,
      )
      .digest("base64");
    assert.equal(request?.headers["webhook-signature"], `v1,${signature}`);

    // The setting is read again for each send.
    await allow("refused", [webhook.id]);
    assert.deepEqual(
      await createWebhookSender(loopback)({
        ...(await target(webhook.id)),
        id: randomUUID(),
        event: { type: "work_order_created", version: 1, occurredAt, data: {} },
      }),
      { outcome: "refused", reason: "private_address" },
    );
  });
});
