import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { beforeEach, describe, it } from "node:test";
import {
  NOTIFICATION_EVENTS,
  type NotificationKind,
  peopleOnly,
  type Role,
  roles,
  sampleSession,
  type WebhookAnswer,
  type WebhookInstall,
  type WebhookSetupError,
  withRole,
} from "@hum/session";
import type { Fetch } from "../src/api-call.ts";
import {
  findWebhookEvents,
  nextBox,
  pickEvents,
  webhookEventGroups,
} from "../src/webhook-events.ts";
import { failureWords, mayBeDone } from "../src/webhook-failure.ts";
import {
  createWebhooksApi,
  parseWebhook,
  parseWebhookError,
  parseWebhookTested,
  type SiteWebhook,
} from "../src/webhooks-api.ts";
import {
  createIntents,
  createWebhooksDesk,
  holdsWork,
  type WebhooksDesk,
} from "../src/webhooks-desk.ts";
import {
  accountOptions,
  draftOf,
  draftProblems,
  groupNote,
  maySetUpWebhooks,
  OWN_ACCOUNT,
  oldSecretUntil,
  resendableLink,
  shortAddress,
  testText,
  testWaits,
  webhookRow,
} from "../src/webhooks-model.ts";

// Settings › Webhooks (#1490). Every name and address is invented, and every
// secret is random and lives only while the test runs.

const NOW = new Date("2026-12-24T20:05:00.000Z");
const at = { timeZone: "America/Chicago", now: NOW };
const SITE = { name: "Dallas Plant 02", time_zone: "America/Chicago" };
const place = { ...at, site: SITE.name, install: "self_host" } as const;
const planner = {
  id: "00000000-0000-4000-8000-00000000a001",
  name: "Line Watch",
  roles: ["Planner"] as Role[],
};

const webhook = (patch: Partial<SiteWebhook> = {}): SiteWebhook => ({
  id: "00000000-0000-4000-8000-00000000b001",
  version: 1,
  name: "Line board",
  address: "https://board.example.test/hum",
  events: ["work_due", "asset_created"],
  account: { ...planner, dedicated: false },
  off: null,
  called_by: [],
  resendable_count: 0,
  secret_issued_at: "2026-12-20T15:00:00.000Z",
  old_secret_works_until: null,
  updated_at: "2026-12-20T15:00:00.000Z",
  updated_by_name: "Priya Natarajan",
  ...patch,
});

type Sent = { method: string; path: string; body: Record<string, unknown> };
type Answer = { status: number; body: unknown };

/** Hum's webhook routes as the page meets them, kept in memory. */
function fakeHum(first: SiteWebhook[] = []) {
  const webhooks = new Map(first.map((w) => [w.id, w]));
  const done = new Map<string, string>();
  const sent: Sent[] = [];
  const secrets: string[] = [];
  let setting = { private_addresses: "refused", version: 0 };
  /** What happens to the next answers, by `METHOD path`. */
  const next = new Map<
    string,
    { lose?: true; instead?: Answer; wait?: Promise<unknown> }
  >();

  const issue = (saved: SiteWebhook) => {
    const secret = `whsec_${randomBytes(32).toString("base64")}`;
    secrets.push(secret);
    webhooks.set(saved.id, {
      ...saved,
      secret_issued_at: new Date(NOW.getTime() + secrets.length).toISOString(),
    });
    return {
      webhook: webhooks.get(saved.id),
      secret,
      replayed: false,
    };
  };
  const settings = (body: Sent["body"]) => {
    const { intent: _, version: __, ...rest } = body;
    return JSON.stringify(rest);
  };
  const saved = (id: string, body: Sent["body"], version: number) =>
    webhook({
      ...webhooks.get(id),
      id,
      version,
      name: body.name as string,
      address: body.address as string,
      events: body.events as string[],
    });

  function answer({ method, path, body }: Sent): Answer {
    const ok = (value: unknown) => ({ status: 200, body: value });
    const no = (error: object, status = 409) => ({ status, body: error });
    const intent = body.intent as string;
    const [, id = "", action] = path.split("/");
    if (method === "GET" && path === "")
      return ok({ webhooks: [...webhooks.values()] });
    if (path === "/accounts") return ok({ accounts: [planner] });
    if (path === "/private-addresses") {
      if (method === "GET") return ok({ setting });
      if (done.has(intent)) return ok({ setting, replayed: true });
      const failing = [...webhooks.values()].filter((w) =>
        w.address?.includes("//10."),
      );
      if (
        body.private_addresses === "refused" &&
        failing.some((w) => !(body.confirmed as string[])?.includes(w.id))
      )
        return no({ error: "webhooks_need_private", webhooks: failing });
      done.set(intent, "");
      setting = {
        private_addresses: body.private_addresses as string,
        version: setting.version + 1,
      };
      return ok({ setting, replayed: false });
    }
    if (method === "POST" && path === "") {
      const before = done.get(intent);
      if (before !== undefined)
        return before === settings(body) && webhooks.has(intent)
          ? ok({ webhook: webhooks.get(intent), secret: null, replayed: true })
          : no({ error: "intent_conflict" });
      done.set(intent, settings(body));
      return ok(issue(saved(intent, body, 1)));
    }
    const found = webhooks.get(id);
    if (!found) return no({ error: "not_found" }, 404);
    if (method === "GET") return ok({ webhook: found });
    if (method === "DELETE") {
      webhooks.delete(id);
      return ok({ replayed: false });
    }
    if (method === "PUT") {
      const asked = body.events as NotificationKind[];
      if (asked.some((kind) => peopleOnly.has(kind)))
        return no({ error: "invalid", field: "events", problem: "unknown" });
      if (done.get(intent) === settings(body))
        return ok({ webhook: found, replayed: true });
      if (body.version !== found.version)
        return no({
          error: "changed",
          by_name: found.updated_by_name,
          at: "2026-12-24T15:20:00.000Z",
        });
      done.set(intent, settings(body));
      webhooks.set(id, saved(id, body, found.version + 1));
      return ok({ webhook: webhooks.get(id), replayed: false });
    }
    if (action === "new-secret" || action === "switch-on") {
      if (done.has(intent))
        return ok({ webhook: found, secret: null, replayed: true });
      if (action === "new-secret" && found.old_secret_works_until)
        return no({
          error: "rotation_waits",
          until: found.old_secret_works_until,
        });
      done.set(intent, "");
      return ok(
        issue({
          ...found,
          off: null,
          version: found.version + 1,
          old_secret_works_until:
            action === "new-secret" ? "2026-12-25T20:05:00.000Z" : null,
        }),
      );
    }
    return { status: 404, body: "404 Not Found" };
  }

  const fetchImpl: Fetch = async (input, init) => {
    const url = new URL(String(input), "https://hum.test");
    const request: Sent = {
      method: init?.method ?? "GET",
      path: url.pathname.replace(/^\/api\/sites\/[^/]+\/webhooks/, ""),
      body: {
        ...JSON.parse(String(init?.body ?? "{}")),
        ...Object.fromEntries(url.searchParams),
      },
    };
    sent.push(request);
    const key = `${request.method} ${request.path}`;
    const fate = next.get(key);
    next.delete(key);
    const { status, body } = fate?.instead ?? answer(request);
    await fate?.wait;
    if (fate?.lose) throw new TypeError("connection lost");
    return new Response(
      typeof body === "string" ? body : JSON.stringify(body),
      {
        status,
      },
    );
  };
  return {
    webhooks,
    sent,
    secrets,
    next,
    fetchImpl,
    writes: () => sent.filter(({ method }) => method !== "GET"),
    lastSecret: () => secrets.at(-1),
  };
}

let hum: ReturnType<typeof fakeHum>;
let desk: WebhooksDesk;
let refusals: number;
let signedOut: number;

async function openDesk(first: SiteWebhook[] = []) {
  await openOn(fakeHum(first));
}
async function openOn(on: typeof hum) {
  hum = on;
  refusals = 0;
  signedOut = 0;
  desk = createWebhooksDesk({
    api: createWebhooksApi("site-1", hum.fetchImpl),
    site: SITE,
    now: () => NOW,
    onRefused: () => refusals++,
    onSignedOut: () => signedOut++,
  });
  desk.start();
  await settle();
}
const settle = () => new Promise((done) => setTimeout(done, 5));
const typed = {
  name: "Line board",
  address: "https://board.example.test/hum",
  runsAs: planner.id,
  events: ["work_due"],
};
const sheet = () => {
  const { sheet } = desk.get();
  assert.ok(sheet, "no sheet is open");
  return sheet;
};
const everything = () => JSON.stringify(desk.get());

async function adds() {
  desk.add();
  desk.type(typed);
  await desk.save();
}

describe("the entry", () => {
  it("is there for the site's Admins, and nobody else", () => {
    for (const role of roles)
      assert.equal(
        maySetUpWebhooks(withRole(sampleSession, role)),
        role === "Admin",
        role,
      );
    const shell = readFileSync(
      new URL("../src/shell/Shell.tsx", import.meta.url),
      "utf8",
    );
    assert.match(shell, /const mayWebhooks = maySetUpWebhooks\(session\);/);
    assert.match(
      shell,
      /webhooksTrayRow = useMemo\(\s*\(\) =>\s*mayWebhooks \? \{[^}]*\} : null,/,
    );
    assert.match(
      shell,
      /\(\(page === "webhooks" \|\| page === "webhook-log"\) &&\s*!mayWebhooks\) \|\|/,
    );
    assert.match(shell, /<WebhooksPage\s+key=\{site\.id\}/);
    assert.match(
      shell,
      /const lostWebhooks =\s*\(page === "webhooks" \|\| page === "webhook-log"\) && !mayWebhooks;/,
    );
    // The log is opened from the page alone, and hears of a lost role.
    assert.match(
      shell,
      /settings === "webhook-log" \? \(\s*<WebhookDeliveryLogPage\s+siteId=\{site\.id\}[^>]*onRefused=\{sites\.onSitesChanged\}/,
    );
  });
});

describe("what the page reads", () => {
  it("leaves out what the server leaves out", () => {
    const today = parseWebhook(webhook());
    assert.equal("skipped_count" in today, false);
    assert.equal("last_accepted_at" in today, false);
    const more = parseWebhook({
      ...webhook(),
      off: { reason: "failures", since: "2026-12-24T14:10:00.000Z" },
      last_accepted_at: null,
      skipped_count: 14,
    });
    assert.equal(more.off?.reason, "failures");
    assert.equal(more.skipped_count, 14);
    assert.equal(more.last_accepted_at, null);
  });

  it("reads why it is off and what is being tried again", () => {
    const last = {
      at: "2026-12-24T14:10:00.000Z",
      outcome: "not_accepted",
      status: 503,
      refusal: null,
    } as const;
    const failed = { tries: 11, first_at: "2026-12-21T14:10:00.000Z", last };
    const sent: SiteWebhook[] = [
      webhook({ off: { reason: "failures", since: last.at, failed } }),
      webhook({ off: { reason: "paused", since: last.at, by_name: null } }),
      webhook({ retrying: { count: 3, last }, resendable_count: 4 }),
      webhook({ off: { reason: "restore", since: last.at }, address: null }),
    ];
    for (const one of sent) assert.deepEqual(parseWebhook(one), one);
    for (const bad of [
      { ...webhook(), resendable_count: undefined },
      { ...webhook(), retrying: { count: 3, last: { ...last, outcome: "?" } } },
      { ...webhook(), off: { reason: "failures", since: last.at, failed: 3 } },
    ])
      assert.throws(() => parseWebhook(bad));
  });

  it("refuses an answer of another shape, without repeating what was in it", () => {
    for (const bad of [
      { ...webhook(), address: 7 },
      { ...webhook(), off: { reason: "tired", since: NOW.toISOString() } },
      { ...webhook(), skipped_count: "many" },
      { ...webhook(), account: { ...planner, dedicated: false, roles: ["?"] } },
    ])
      assert.throws(
        () => parseWebhook(bad),
        (error: Error) => !error.message.includes("example.test"),
      );
    const accepted = {
      outcome: "accepted",
      at: NOW.toISOString(),
      status: 200,
    };
    assert.throws(() => parseWebhookTested({ ...accepted, replayed: 1 }));
    assert.throws(() =>
      parseWebhookTested({ ...accepted, status: "200", replayed: false }),
    );
  });

  it("takes a test that got no status, whatever its outcome", () => {
    for (const outcome of ["accepted", "not_accepted", "no_answer"]) {
      const tested = {
        outcome,
        at: NOW.toISOString(),
        status: null,
        replayed: false,
      };
      assert.deepEqual(parseWebhookTested(tested), tested);
    }
  });

  it("keeps an event it doesn't know, so an edit doesn't drop it", async () => {
    await openDesk([webhook({ events: ["work_due", "moon_landed"] })]);
    desk.edit(webhook().id);
    desk.type({ name: "Board" });
    await desk.save();
    assert.deepEqual(hum.writes()[0]?.body.events, ["moon_landed", "work_due"]);
  });
});

const everyRefusal: WebhookSetupError[] = [
  { error: "not_found" },
  { error: "role_refused" },
  { error: "bad_request" },
  { error: "intent_conflict" },
  { error: "settings_changed" },
  { error: "account_unavailable" },
  { error: "webhook_secret_unavailable" },
  { error: "address_no_answer" },
  { error: "webhook_on" },
  { error: "webhook_off" },
  { error: "cloud_install" },
  { error: "install_unstated" },
  { error: "invalid", field: "name", problem: "too_long" },
  { error: "invalid", field: "events", problem: "unknown" },
  { error: "invalid", field: "role", problem: "requester_no_sign_in" },
  { error: "address_refused", reason: "invalid_address" },
  { error: "address_refused", reason: "https_required" },
  { error: "address_refused", reason: "cloud_internal" },
  { error: "address_refused", reason: "private_address" },
  { error: "address_refused", reason: "unexpected_address" },
  { error: "address_refused", reason: "not_found" },
  {
    error: "address_refused",
    reason: "certificate",
    problem: "expired",
    expired_at: "2026-12-02T12:00:00.000Z",
  },
  { error: "address_refused", reason: "certificate", problem: "expired" },
  { error: "address_refused", reason: "certificate", problem: "not_yet_valid" },
  { error: "address_refused", reason: "certificate", problem: "wrong_name" },
  { error: "address_refused", reason: "certificate", problem: "untrusted" },
  { error: "changed", by_name: null, at: "2026-12-24T15:20:00.000Z" },
  {
    error: "changed",
    by_name: "Priya Natarajan",
    at: "2026-12-24T15:20:00.000Z",
  },
  { error: "rotation_waits", until: "2026-12-25T20:05:00.000Z" },
  {
    error: "webhooks_need_private",
    webhooks: [{ id: "b", name: "Line board" }],
  },
];

describe("what each refusal says", () => {
  it("reads every one back as it was sent, and says something different for each", () => {
    const said = everyRefusal.map((refusal) => {
      assert.deepEqual(parseWebhookError(refusal), refusal);
      return failureWords(refusal, place).text;
    });
    assert.equal(new Set(said).size, said.length);
    for (const text of said) assert.match(text, /[A-Z].*(\.|\d)$/);
    assert.equal(parseWebhookError({ error: "teapot" }), null);
    assert.equal(parseWebhookError({ error: "toString" }), null);
    assert.equal(parseWebhookError({ error: "changed", at: "x" }), null);
  });

  it("uses the design's words, and puts them where the mistake is", () => {
    const words = (
      refusal: WebhookSetupError,
      install: WebhookInstall = "self_host",
    ) => failureWords(refusal, { ...place, install });
    assert.deepEqual(
      words({
        error: "address_refused",
        reason: "certificate",
        problem: "expired",
        expired_at: "2026-12-02T12:00:00.000Z",
      }),
      {
        field: "address",
        text: "This address’s certificate expired on 2 Dec 2026. Renew it there, then save again.",
      },
    );
    const inside = {
      error: "address_refused",
      reason: "private_address",
    } as const;
    assert.equal(
      words(inside, "cloud").text,
      "This address is inside a private network. Hum Cloud can only reach public ones.",
    );
    assert.equal(
      words(inside, "unstated").text,
      "This address is inside a private network.",
    );
    assert.match(words(inside).text, /under Private addresses\.$/);
    assert.equal(
      words({
        error: "changed",
        by_name: "Priya Natarajan",
        at: "2026-12-24T15:20:00.000Z",
      }).text,
      "Priya Natarajan changed this webhook at 09:20.",
    );
    assert.equal(words({ error: "account_unavailable" }).field, "runsAs");
  });

  it("knows which answers leave a change in doubt", () => {
    assert.equal(mayBeDone({ error: "no_connection" }), true);
    assert.equal(mayBeDone({ error: "server_error", status: 502 }), true);
    assert.equal(mayBeDone({ error: "server_error", status: 200 }), true);
    assert.equal(mayBeDone({ error: "server_error", status: 404 }), false);
    assert.equal(mayBeDone({ error: "address_no_answer" }), false);
  });
});

describe("one id for each change", () => {
  it("is kept while the same thing is sent, and new once it isn't", () => {
    const intents = createIntents(randomUUID);
    const first = intents.of("edit", { name: "a" });
    assert.equal(intents.of("edit", { name: "a" }), first);
    const second = intents.of("edit", { name: "b" });
    assert.notEqual(second, first);
    intents.settle("edit");
    assert.notEqual(intents.of("edit", { name: "b" }), second);
  });
});

describe("adding one", () => {
  beforeEach(() => openDesk());

  it("names each missing part under its field, and sends nothing", async () => {
    desk.add();
    await desk.save();
    assert.deepEqual(sheet().problems, {
      name: "Give the webhook a name.",
      address: "Add an address.",
      runsAs: "Choose what it runs as.",
    });
    desk.type({ runsAs: OWN_ACCOUNT, name: "Line board" });
    assert.deepEqual(Object.keys(sheet().problems), ["address"]);
    await desk.save();
    assert.equal(sheet().problems.role, "Choose a role.");
    assert.equal(sheet().wrong, 2);
    assert.deepEqual(hum.writes(), []);
  });

  it("shows the secret once, and Done leaves nothing of it", async () => {
    await adds();
    const secret = hum.lastSecret() ?? "";
    assert.equal(sheet().secret, secret);
    assert.equal(holdsWork(desk.get()), true);
    desk.close();
    assert.equal(sheet().secret, secret, "closing doesn't lose it");
    desk.done();
    assert.equal(desk.get().sheet, null);
    assert.equal(everything().includes(secret), false);
    assert.deepEqual(desk.get().land, { row: desk.get().webhooks[0]?.id });
    assert.equal(holdsWork(desk.get()), false);
  });

  it("sends the same id again after a lost answer, and issues nothing by itself", async () => {
    hum.next.set("POST ", { lose: true });
    await adds();
    assert.equal(sheet().note?.text.startsWith("Hum didn’t answer."), true);
    assert.equal(hum.writes().length, 1, "nothing is sent again by itself");
    await desk.save();
    const [first, second] = hum.writes();
    assert.equal(first?.body.intent, second?.body.intent);
    assert.equal(hum.webhooks.size, 1);
    assert.equal(sheet().secret, null);
    assert.equal(sheet().lost, true);
    assert.equal(hum.secrets.length, 1);
    await settle();
    assert.equal(hum.secrets.length, 1, "no new secret without a press");
    await desk.issueLost();
    assert.equal(hum.secrets.length, 2);
    assert.equal(sheet().secret, hum.lastSecret());
    assert.equal(sheet().lost, false);
  });

  it("finds the webhook again when something else was typed since", async () => {
    hum.next.set("POST ", { lose: true });
    await adds();
    desk.type({ name: "Shift board" });
    await desk.save();
    const [first, second] = hum.writes();
    assert.equal(first?.body.intent, second?.body.intent);
    assert.equal(hum.webhooks.size, 1);
    assert.equal(sheet().saved?.id, first?.body.intent);
    assert.equal(sheet().saved?.name, "Line board");
    assert.equal(sheet().draft?.name, "Shift board");
    assert.equal(sheet().lost, true);
    await desk.save();
    assert.equal([...hum.webhooks.values()][0]?.name, "Shift board");
    assert.equal(sheet().lost, true, "still told after the change is saved");
  });

  it("tells of a lost secret when the sheet is closed instead", async () => {
    hum.next.set("POST ", { lose: true });
    await adds();
    desk.close();
    await settle();
    assert.equal(sheet().lost, true);
    assert.equal(sheet().draft, null);
  });

  it("takes a new id once the server has refused what was sent", async () => {
    hum.next.set("POST ", {
      instead: { status: 409, body: { error: "account_unavailable" } },
    });
    await adds();
    assert.ok(sheet().problems.runsAs);
    assert.equal(sheet().draft?.name, "Line board");
    desk.type({ name: "Shift board" });
    await desk.save();
    const [first, second] = hum.writes();
    assert.notEqual(first?.body.intent, second?.body.intent);
  });

  it("puts what was typed aside while a private address is allowed", async () => {
    hum.next.set("POST ", {
      instead: {
        status: 400,
        body: { error: "address_refused", reason: "private_address" },
      },
    });
    await adds();
    assert.equal(sheet().allowPrivate, true);
    desk.park();
    assert.equal(desk.get().sheet, null);
    assert.equal(holdsWork(desk.get()), true);
    await desk.allow("https");
    assert.equal(desk.get().setting?.private_addresses, "https");
    desk.add();
    assert.equal(sheet().draft?.name, "Line board");
    assert.deepEqual(sheet().problems, {});
  });

  it("offers no private setting on an install that has none", async () => {
    for (const install of ["cloud", "unstated"] as const) {
      hum = fakeHum();
      hum.next.set("GET /private-addresses", {
        instead: { status: 200, body: { setting: null, install } },
      });
      await openOn(hum);
      assert.equal(desk.get().setting, null);
      assert.equal(desk.get().install, install);
      hum.next.set("POST ", {
        instead: {
          status: 400,
          body: { error: "address_refused", reason: "private_address" },
        },
      });
      await adds();
      assert.equal(sheet().allowPrivate, false);
      assert.equal(
        sheet().problems.address,
        install === "cloud"
          ? "This address is inside a private network. Hum Cloud can only reach public ones."
          : "This address is inside a private network.",
      );
    }
  });
});

describe("leaving", () => {
  beforeEach(() => openDesk([webhook()]));

  it("drops the secret and everything typed", async () => {
    desk.add();
    desk.type({ ...typed, name: "Shift board" });
    await desk.save();
    const secret = hum.lastSecret() ?? "";
    assert.equal(sheet().secret, secret);
    desk.stop();
    assert.equal(everything().includes(secret), false);
    assert.equal(everything().includes("board"), false);
  });

  it("drops an answer that comes after it, secret and all", async () => {
    let arrive = () => {};
    hum.next.set("POST ", {
      wait: new Promise<void>((done) => {
        arrive = done;
      }),
    });
    desk.add();
    desk.type({ ...typed, name: "Shift board" });
    const saving = desk.save();
    await settle();
    desk.stop();
    const left = desk.get();
    arrive();
    await saving;
    assert.equal(desk.get(), left);
    assert.equal(everything().includes(hum.lastSecret() ?? "none"), false);
    // The same page again, as React's StrictMode starts it.
    desk.start();
    await settle();
    assert.equal(desk.get().sheet, null);
    assert.equal(everything().includes(hum.lastSecret() ?? "none"), false);
  });

  it("closes on a role taken away, and forgets it all", async () => {
    desk.edit(webhook().id);
    desk.type({ name: "Typed" });
    hum.next.set(`PUT /${webhook().id}`, {
      instead: { status: 403, body: { error: "role_refused" } },
    });
    await desk.save();
    assert.equal(desk.get().load, "refused");
    assert.equal(desk.get().sheet, null);
    assert.equal(refusals, 1);
    assert.equal(everything().includes("board"), false);
  });

  it("hands over to signing in when the session has ended", async () => {
    desk.edit(webhook().id);
    desk.type({ name: "Typed" });
    hum.next.set(`PUT /${webhook().id}`, {
      instead: { status: 401, body: { error: "signed_out" } },
    });
    await desk.save();
    assert.equal(signedOut, 1);
    assert.equal(everything().includes("Typed"), false);
  });
});

describe("changing one", () => {
  beforeEach(() => openDesk([webhook()]));
  const id = webhook().id;

  it("overwrites nothing when someone else changed it first", async () => {
    desk.edit(id);
    desk.type({ name: "Mine" });
    hum.webhooks.set(id, webhook({ version: 2, name: "Theirs" }));
    await desk.save();
    assert.equal(hum.webhooks.get(id)?.name, "Theirs");
    assert.deepEqual(sheet().note, {
      text: "Priya Natarajan changed this webhook at 09:20.",
      theirs: true,
    });
    assert.equal(sheet().draft?.name, "Mine");
    await desk.save();
    assert.equal(hum.webhooks.get(id)?.name, "Theirs");
    await desk.showTheirs();
    assert.equal(sheet().draft?.name, "Theirs");
    desk.type({ name: "Agreed" });
    await desk.save();
    assert.equal(hum.webhooks.get(id)?.name, "Agreed");
  });

  it("saves once when the first answer is lost", async () => {
    desk.edit(id);
    desk.type({ name: "Mine" });
    hum.next.set(`PUT /${id}`, { lose: true });
    await desk.save();
    await desk.save();
    const [first, second] = hum.writes();
    assert.equal(first?.body.intent, second?.body.intent);
    assert.equal(hum.webhooks.get(id)?.version, 2);
    assert.equal(desk.get().sheet, null);
  });

  it("issues a new secret after asking, and has the next one wait", async () => {
    desk.askTo("rotate", id);
    assert.equal(hum.writes().length, 0);
    await desk.confirm();
    assert.equal(sheet().secret, hum.lastSecret());
    desk.done();
    const [row] = desk.get().webhooks;
    assert.ok(row);
    assert.equal(oldSecretUntil(row, NOW), "2026-12-25T20:05:00.000Z");
    assert.equal(oldSecretUntil(row, new Date("2026-12-25T20:06:00Z")), null);
  });

  it("asks before issuing another when a new secret's answer is lost", async () => {
    desk.askTo("rotate", id);
    hum.next.set(`POST /${id}/new-secret`, { lose: true });
    await desk.confirm();
    assert.ok(desk.get().ask?.note);
    await desk.confirm();
    const [first, second] = hum.writes();
    assert.equal(first?.body.intent, second?.body.intent);
    assert.equal(hum.secrets.length, 1);
    assert.equal(sheet().lost, true);
    await desk.issueLost();
    assert.equal(hum.secrets.length, 1, "the old secret still works");
    assert.equal(
      sheet().note?.text,
      "Old secret works until Fri 25 Dec, 14:05",
    );
  });

  it("removes only after asking, and takes one gone already as removed", async () => {
    desk.askTo("remove", id);
    hum.webhooks.delete(id);
    await desk.confirm();
    assert.deepEqual(desk.get().webhooks, []);
    assert.equal(desk.get().ask, null);
    assert.deepEqual(desk.get().land, { row: null });
  });

  const calls = (...names: string[]) =>
    names.map((name, i) => ({ id: `rule-${i}`, name }));
  const asked = () => {
    const { ask } = desk.get();
    return ask?.kind === "remove"
      ? ask.webhook.called_by.map(({ name }) => name)
      : null;
  };

  it("asks again which rules call it, and names those there are now", async () => {
    await openDesk([webhook({ called_by: calls("Line 3 breakdowns") })]);
    hum.webhooks.set(
      id,
      webhook({ called_by: calls("Line 3 breakdowns", "Hot bearings") }),
    );
    const before = hum.sent.length;
    desk.askTo("remove", id);
    assert.deepEqual(asked(), ["Line 3 breakdowns"], "at once, as last read");
    await settle();
    assert.deepEqual(asked(), ["Line 3 breakdowns", "Hot bearings"]);
    assert.equal(hum.sent.length, before + 1);
    desk.dismiss();
    hum.webhooks.set(id, webhook());
    desk.askTo("remove", id);
    await settle();
    assert.deepEqual(asked(), [], "a rule removed since isn't named");
    await Promise.all([desk.confirm(), desk.confirm()]);
    assert.deepEqual(
      hum.writes().map(({ method }) => method),
      ["DELETE"],
    );
  });

  it("drops an answer about its rules that comes once it is closed or removed", async () => {
    for (const end of ["dismiss", "confirm"] as const) {
      await openDesk([webhook()]);
      let arrive = () => {};
      hum.next.set(`GET /${id}`, {
        wait: new Promise<void>((done) => {
          arrive = done;
        }),
      });
      desk.askTo("remove", id);
      await desk[end]();
      const after = desk.get();
      assert.equal(after.webhooks.length, end === "dismiss" ? 1 : 0);
      arrive();
      await settle();
      assert.equal(desk.get(), after, end);
    }
  });

  it("closes the question when the role is taken away, and keeps it when nothing answers", async () => {
    await openDesk([webhook({ called_by: calls("Line 3 breakdowns") })]);
    hum.next.set(`GET /${id}`, { lose: true });
    desk.askTo("remove", id);
    await settle();
    assert.deepEqual(asked(), ["Line 3 breakdowns"]);
    desk.dismiss();
    hum.next.set(`GET /${id}`, {
      instead: { status: 403, body: { error: "role_refused" } },
    });
    desk.askTo("remove", id);
    await settle();
    assert.equal(desk.get().load, "refused");
    assert.equal(desk.get().ask, null);
    assert.doesNotMatch(everything(), /breakdowns/);
    assert.equal(refusals, 1);
    assert.deepEqual(hum.writes(), []);
  });

  it("names what will fail, and turns private addresses off only for those", async () => {
    await openDesk([webhook({ address: "https://10.0.0.8/hum" })]);
    await desk.allow("https");
    await desk.allow("refused");
    const { ask } = desk.get();
    assert.ok(ask?.kind === "private");
    assert.deepEqual(
      ask.webhooks.map(({ name }) => name),
      ["Line board"],
    );
    assert.equal(desk.get().setting?.private_addresses, "https");
    await desk.confirm();
    assert.equal(desk.get().setting?.private_addresses, "refused");
    const [, asked, confirmed] = hum.writes();
    assert.deepEqual(confirmed?.body.confirmed, [id]);
    assert.notEqual(asked?.body.intent, confirmed?.body.intent);
  });

  it("switches on after a restore with a new secret, then says it is on", async () => {
    await openDesk([
      webhook({ off: { reason: "restore", since: "2026-12-24T14:00:00Z" } }),
    ]);
    await desk.issueAfterRestore(id);
    assert.equal(sheet().secret, hum.lastSecret());
    assert.equal(desk.get().said, "");
    desk.done();
    assert.equal(desk.get().said, "Line board is on.");
    assert.equal(desk.get().results[id]?.nowOn, true);
  });

  it("calls nothing a success on a server that can't send yet", async () => {
    for (const press of [desk.test, desk.pause, desk.resume]) {
      await press(id);
      assert.deepEqual(desk.get().results[id], {
        text: "Hum couldn’t do that. Reload the page, then try again.",
        wrong: true,
      });
      assert.equal(desk.get().webhooks[0]?.off, null);
    }
  });
});

describe("sending a test, pausing and resuming", () => {
  beforeEach(() => openDesk([webhook()]));
  const id = webhook().id;
  const tested = (patch: object = {}): Answer => ({
    status: 200,
    body: {
      outcome: "accepted",
      at: NOW.toISOString(),
      status: 200,
      replayed: false,
      ...patch,
    },
  });
  const saved = (patch: Partial<SiteWebhook>): Answer => ({
    status: 200,
    body: { webhook: webhook(patch), replayed: false },
  });
  const paused = {
    version: 2,
    off: { reason: "paused", since: NOW.toISOString() },
  } as const;
  const no = (error: string): Answer => ({ status: 409, body: { error } });
  const ways = [
    {
      name: "test",
      press: () => desk.test(id),
      from: {},
      done: tested(),
      lost: "Hum didn’t answer, so this test may or may not have been sent. Trying again won’t send it twice.",
    },
    {
      name: "pause",
      press: () => desk.pause(id),
      from: {},
      done: saved(paused),
      lost: "Hum didn’t answer. Try again. Nothing is done twice.",
    },
    {
      name: "resume",
      press: () => desk.resume(id),
      from: paused,
      done: saved({ version: 3 }),
      lost: "Hum didn’t answer. Try again. Nothing is done twice.",
    },
  ];
  const next = (name: string, fate: { lose?: true; instead?: Answer }) =>
    hum.next.set(`POST /${id}/${name}`, fate);
  const said = () => desk.get().results[id]?.text;

  it("says a test wasn't sent when Hum refuses the address", async () => {
    next("test", {
      instead: tested({ outcome: "not_accepted", status: null }),
    });
    await desk.test(id);
    assert.deepEqual(desk.get().results[id], {
      text: "Not sent. Hum can’t use this address any more. Open Edit and save it to see why.",
      wrong: true,
    });
  });

  for (const { name, press, from, done, lost } of ways) {
    it(`asks for the same ${name} again after a lost answer`, async () => {
      await openDesk([webhook(from)]);
      next(name, { lose: true, instead: done });
      await press();
      assert.equal(said(), lost);
      assert.equal(hum.writes().length, 1, "nothing is sent again by itself");
      next(name, { instead: done });
      await press();
      const [first, second] = hum.writes();
      assert.deepEqual(first?.body, second?.body);
    });

    it(`takes a new id for a ${name} after a conflict`, async () => {
      await openDesk([webhook(from)]);
      next(name, { lose: true });
      await press();
      next(name, { instead: no("intent_conflict") });
      await press();
      assert.equal(hum.writes().length, 2, "nothing is sent again by itself");
      assert.equal(
        said(),
        name === "test"
          ? "Hum may have sent this test already. Send another if it didn’t arrive."
          : "Hum may have done this already. Check its state here before you try again.",
      );
      next(name, { instead: done });
      await press();
      const [first, second, third] = hum.writes();
      assert.equal(first?.body.intent, second?.body.intent);
      assert.notEqual(second?.body.intent, third?.body.intent);
    });

    it(`takes a new id for a ${name} once Hum has refused it`, async () => {
      await openDesk([webhook(from)]);
      next(name, { instead: no("webhook_secret_unavailable") });
      await press();
      assert.equal(hum.writes().length, 1, "nothing is sent again by itself");
      next(name, { instead: done });
      await press();
      const [first, second] = hum.writes();
      assert.notEqual(first?.body.intent, second?.body.intent);
    });
  }

  it("says it is paused or on when a lost answer turns out to be done", async () => {
    hum.webhooks.set(id, webhook(paused));
    next("pause", { lose: true });
    await desk.pause(id);
    assert.equal(said(), undefined, "no `Try again` beside `Paused`");
    assert.equal(desk.get().said, "Line board is paused.");
    hum.webhooks.set(id, webhook({ version: 3, resendable_count: 16 }));
    next("resume", { lose: true });
    await desk.resume(id);
    assert.deepEqual(desk.get().results[id], {
      text: "Line board is on.",
      wrong: false,
      nowOn: true,
    });
    assert.equal(
      desk.get().said,
      "Line board is on. 16 events can still be sent by hand",
    );
    assert.equal(hum.writes().length, 2);
  });

  it("keeps saying what isn't known while the list can't be read either", async () => {
    next("pause", { lose: true });
    hum.next.set("GET ", { lose: true });
    await desk.pause(id);
    assert.equal(
      said(),
      "Hum didn’t answer. Try again. Nothing is done twice.",
    );
  });

  it("never says nothing changed or nothing is done twice of a test in doubt", async () => {
    for (const status of [408, 500, 502, 504]) {
      await openDesk([webhook()]);
      next("test", { instead: { status, body: "gateway" } });
      await desk.test(id);
      assert.match(said() ?? "", /may or may not have been sent/);
    }
  });

  it("says why nothing was sent, or why there is nothing to pause", async () => {
    for (const [name, error, text] of [
      [
        "test",
        "webhook_off",
        "Nothing was sent. A webhook is paused or switched off.",
      ],
      [
        "test",
        "workspace_read_only",
        "Nothing was sent. This workspace is read-only, so webhooks send nothing.",
      ],
      [
        "test",
        "delivery_unavailable",
        "Nothing was sent. This version of Hum can’t send it yet.",
      ],
      ["pause", "webhook_off", "This webhook is off already."],
    ] as const) {
      next(name, { instead: no(error) });
      await desk[name](id);
      assert.equal(said(), text);
    }
  });

  it("drops everything when the role goes while a test is on its way", async () => {
    next("test", {
      instead: { status: 403, body: { error: "role_refused" } },
    });
    await desk.test(id);
    assert.equal(desk.get().load, "refused");
    assert.deepEqual(desk.get().results, {});
    assert.equal(desk.get().webhooks.length, 0);
    assert.equal(refusals, 1);
  });

  it("asks for the same test even when the webhook has changed since", async () => {
    hum.webhooks.set(id, webhook({ version: 2 }));
    next("test", { lose: true });
    await desk.test(id);
    assert.equal(desk.get().webhooks[0]?.version, 2);
    next("test", { instead: tested({ replayed: true }) });
    await desk.test(id);
    const [first, second] = hum.writes();
    assert.deepEqual(first?.body, second?.body);
    next("test", { instead: tested() });
    await desk.test(id);
    assert.equal(hum.writes()[2]?.body.version, 2);
  });

  it("tests what was saved since, once the lost one's words are gone", async () => {
    next("test", { lose: true });
    await desk.test(id);
    desk.edit(id);
    desk.type({ name: "Shift board" });
    await desk.save();
    assert.equal(said(), undefined);
    next("test", { instead: tested() });
    await desk.test(id);
    const [first, , last] = hum.writes();
    assert.equal(last?.body.version, 2);
    assert.notEqual(first?.body.intent, last?.body.intent);
  });
});

// Saved before Hum refused the three notices only people get (Event rules 1).
describe("changing one that still holds a notice only people get", () => {
  const { id } = webhook();
  const inert = [...peopleOnly];
  const own = ["work_due", "asset_created", "approval_upgrade_summary"];
  const mixed = webhook({ events: [...inert, ...own] });
  const open = async (saved: SiteWebhook) => {
    await openDesk([saved]);
    desk.edit(id);
  };
  const saves = async () => {
    await desk.save();
    assert.equal(desk.get().sheet, null);
    const [write, ...more] = hum.writes();
    assert.equal(more.length, 0);
    return write;
  };

  it("saves a new name, and loses nothing else it asks for", async () => {
    await open(mixed);
    assert.deepEqual(sheet().draft?.events, own);
    desk.type({ name: "Board" });
    const write = await saves();
    assert.equal(write?.path, `/${id}`);
    const { intent: _, ...sent } = write?.body ?? {};
    assert.deepEqual(sent, {
      name: "Board",
      address: mixed.address,
      account: { id: planner.id },
      events: [...own].sort(),
      version: 1,
    });
  });

  it("saves events taken away, added or put in another order", async () => {
    for (const [kind, on, left] of [
      ["work_due", false, ["asset_created", "approval_upgrade_summary"]],
      ["work_order_created", true, [...own, "work_order_created"]],
      ["work_due", true, own],
    ] as const) {
      await open(mixed);
      const events = pickEvents(sheet().draft?.events ?? [], [kind], on);
      desk.type({ events, address: "https://board.example.test/new" });
      assert.deepEqual((await saves())?.body.events, [...left].sort());
    }
  });

  it("has nothing to save or lose until something is typed, and writes nothing on Cancel", async () => {
    await open(mixed);
    assert.equal(holdsWork(desk.get()), false);
    desk.type({ name: "Board" });
    assert.equal(holdsWork(desk.get()), true);
    desk.close();
    assert.equal(desk.get().sheet, null);
    assert.equal(hum.writes().length, 0);
    assert.deepEqual(desk.get().webhooks[0]?.events, mixed.events);
  });

  it("opens with nothing chosen when it holds only those, and takes any event or none", async () => {
    const everyEvent = webhookEventGroups().flatMap(({ events }) =>
      events.map(({ kind }) => kind),
    );
    for (const events of [[], ["work_due"], everyEvent]) {
      await open(webhook({ events: inert }));
      assert.deepEqual(sheet().draft?.events, []);
      desk.type({ name: "Board", events });
      assert.deepEqual((await saves())?.body.events, [...events].sort());
    }
  });

  it("shows someone else's version without them", async () => {
    await open(mixed);
    desk.type({ name: "Mine" });
    hum.webhooks.set(id, { ...mixed, version: 2, name: "Theirs" });
    await desk.save();
    assert.equal(sheet().note?.theirs, true);
    await desk.showTheirs();
    assert.deepEqual(sheet().draft?.events, own);
    desk.type({ name: "Agreed" });
    await desk.save();
    assert.equal(hum.webhooks.get(id)?.name, "Agreed");
  });
});

describe("the row", () => {
  it("says what state it is in, in words and to a screen reader", () => {
    const since = "2026-12-24T14:10:00.000Z";
    const off = (reason: "paused" | "failures" | "restore") =>
      webhookRow(
        webhook({ off: { reason, since }, skipped_count: 14 }),
        at,
        "self_host",
      );
    assert.equal(webhookRow(webhook(), at, "self_host").state, "On");
    assert.equal(webhookRow(webhook(), at, "self_host").action, null);
    assert.equal(off("paused").state, "Paused, 24 Dec");
    assert.equal(off("paused").amber, false);
    assert.equal(off("paused").action, "resume");
    assert.equal(
      off("failures").spoken,
      "Line board, switched off after failures",
    );
    assert.equal(off("failures").action, "switch-on");
    assert.equal(off("restore").state, "Off since the restore on 24 Dec");
    assert.deepEqual(off("restore").notes, [
      { text: "Its old signing secret no longer works.", amber: true },
      {
        text: "14 events skipped",
        amber: false,
        opens: { webhookId: webhook().id, results: [], skippedSinceOff: 14 },
      },
    ]);
  });

  it("says what is being tried again, and opens those deliveries", () => {
    const row = (
      count: number,
      last: Partial<WebhookAnswer>,
      install: WebhookInstall = "self_host",
    ) =>
      webhookRow(
        webhook({
          retrying: {
            count,
            last: {
              at: "2026-12-24T19:42:00.000Z",
              outcome: "not_accepted",
              status: 503,
              refusal: null,
              ...last,
            },
          },
        }),
        at,
        install,
      ).notes[0];
    assert.deepEqual(row(3, {}), {
      text: "3 deliveries are being tried again. Last answer: 503 at 13:42.",
      amber: true,
      opens: { webhookId: webhook().id, results: ["retry"] },
    });
    assert.equal(
      row(1, { outcome: "no_answer", status: null })?.text,
      "1 delivery is being tried again. No answer by 13:42.",
    );
    assert.equal(
      row(1, { at: "2026-12-23T14:10:00.000Z" })?.text,
      "1 delivery is being tried again. Last answer: 503 on 23 Dec at 08:10.",
    );
    const refused = { outcome: "refused", status: null } as const;
    assert.equal(
      row(1, { ...refused, refusal: "private_address" }, "cloud")?.text,
      "1 delivery is being tried again. This address is inside a private network. Hum Cloud can only reach public ones.",
    );
    assert.equal(
      row(1, { ...refused, refusal: "private_address" }, "unstated")?.text,
      "1 delivery is being tried again. This address is inside a private network.",
    );
  });

  it("says who paused it, and how long it was tried before it was switched off", () => {
    const since = "2026-12-22T14:10:00.000Z";
    assert.equal(
      webhookRow(
        webhook({
          off: { reason: "paused", since, by_name: "Priya Natarajan" },
        }),
        at,
        "self_host",
      ).state,
      "Paused by Priya Natarajan, 22 Dec",
    );
    const row = webhookRow(
      webhook({
        off: {
          reason: "failures",
          since,
          failed: {
            tries: 11,
            first_at: "2026-12-19T14:10:00.000Z",
            last: {
              at: since,
              outcome: "not_accepted",
              status: 503,
              refusal: null,
            },
          },
        },
      }),
      at,
      "self_host",
    );
    assert.equal(row.state, "Switched off");
    assert.deepEqual(row.notes, [
      {
        text: "Tried about 10 times over 3 days. Last answer: 503 on 22 Dec at 08:10.",
        amber: true,
      },
    ]);
  });

  it("asks for the missing address after a restore, before switching on", () => {
    const off = { reason: "restore", since: NOW.toISOString() } as const;
    const bare = webhook({ off, address: null });
    const row = webhookRow(bare, at, "self_host");
    assert.equal(row.action, "edit");
    assert.equal(row.notes.at(-1)?.text, "Add an address.");
    assert.equal(draftOf(bare).address, "");
    assert.equal(draftProblems(draftOf(bare)).address, "Add an address.");
    assert.equal(webhookRow(webhook({ off }), at, "self_host").action, "issue");
  });

  it("offers what can still be sent by hand only while it is on", () => {
    assert.deepEqual(resendableLink(webhook({ resendable_count: 1 })), {
      text: "1 event can still be sent by hand",
      opens: {
        webhookId: webhook().id,
        results: ["failed", "skipped"],
      },
    });
    assert.equal(resendableLink(webhook()), null);
    assert.equal(
      resendableLink(
        webhook({
          resendable_count: 2,
          off: { reason: "paused", since: NOW.toISOString() },
        }),
      ),
      null,
    );
  });

  it("shows what it knows, and leaves out what it wasn't told", () => {
    assert.equal(
      webhookRow(webhook(), at, "self_host").facts,
      "2 events · runs as Line Watch, Planner",
    );
    assert.equal(
      webhookRow(
        webhook({ last_accepted_at: "2026-12-24T20:05:00Z" }),
        at,
        "self_host",
      ).facts,
      "2 events · runs as Line Watch, Planner · last accepted 14:05",
    );
    const none = webhookRow(
      webhook({ account: { ...planner, roles: [], dedicated: false } }),
      at,
      "self_host",
    );
    assert.equal(
      none.notes[0]?.text,
      "Line Watch has no role here any more, so nothing is sent.",
    );
    assert.equal(none.action, "edit");
  });

  it("cuts a long address in the middle, so its host and end show", () => {
    const short = "https://board.example.test/hum";
    assert.equal(shortAddress(short), short);
    const long = shortAddress(
      "https://board.example.test/plants/dallas/lines/packing/three/hum-events",
    );
    assert.equal(long, "https://board.example.test/…ree/hum-events");
  });

  it("says what a test answered, and why one waits", () => {
    const answered = { at: NOW.toISOString(), replayed: false };
    assert.equal(
      testText(
        "Line board",
        { ...answered, outcome: "accepted", status: 200 },
        at.timeZone,
      ),
      "Accepted. Line board answered 200 at 14:05.",
    );
    assert.equal(
      testText(
        "Line board",
        { ...answered, outcome: "not_accepted", status: 401 },
        at.timeZone,
      ),
      "Not accepted. It answered 401 at 14:05.",
    );
    assert.equal(
      testText(
        "Line board",
        { ...answered, outcome: "no_answer", status: null },
        at.timeZone,
      ),
      "No answer by 14:05.",
    );
    assert.equal(
      testText(
        "Line board",
        { ...answered, outcome: "accepted", status: null },
        at.timeZone,
      ),
      "Accepted. Line board answered at 14:05.",
    );
    const off = (reason: "paused" | "failures" | "restore") =>
      testWaits(webhook({ off: { reason, since: NOW.toISOString() } }));
    assert.ok(off("paused"));
    assert.ok(off("restore"));
    assert.equal(off("failures"), null);
  });
});

describe("what it runs as", () => {
  it("offers the site's accounts, then one of its own", () => {
    assert.deepEqual(
      accountOptions([planner], null, "").map(({ label }) => label),
      ["Line Watch · Planner", "A new one for this webhook"],
    );
    const own = webhook({ account: { ...planner, dedicated: true } });
    assert.equal(draftOf(own).runsAs, OWN_ACCOUNT);
    assert.equal(draftOf(own).role, "Planner");
    assert.equal(draftProblems(draftOf(own)).role, undefined);
    const gone = webhook({
      account: { ...planner, roles: [], dedicated: false },
    });
    assert.equal(accountOptions([], gone, "")[0]?.value, planner.id);
    assert.deepEqual(accountOptions([], own, "Technician"), [
      { value: OWN_ACCOUNT, label: "Line Watch · Technician" },
    ]);
  });
});

describe("choosing events", () => {
  const groups = webhookEventGroups();
  const kinds = groups.flatMap(({ events }) => events.map(({ kind }) => kind));

  it("holds each event once, in words for nobody in particular", () => {
    assert.equal(new Set(kinds).size, kinds.length);
    assert.ok(groups.every(({ events }) => events.length > 0));
    for (const { label } of groups.flatMap(({ events }) => events))
      assert.doesNotMatch(label, /\b(you|your|I)\b|I’m/i, label);
  });

  it("offers every event but the upgrade's summary and the three notices only people get", () => {
    const offered = new Set<string>(kinds);
    assert.deepEqual(
      Object.keys(NOTIFICATION_EVENTS).filter((kind) => !offered.has(kind)),
      [
        "approval_upgrade_summary",
        "automation_rule_notice",
        "automation_rule_paused",
        "purchase_suggested",
      ],
    );
  });

  it("finds a group by its name and an event by its words", () => {
    const [found, ...others] = findWebhookEvents(groups, "meter");
    assert.equal(found?.name, "Meter readings");
    assert.deepEqual(others, []);
    assert.deepEqual(
      findWebhookEvents(groups, "put on hold").flatMap((g) =>
        g.events.map(({ kind }) => kind),
      ),
      ["work_on_hold"],
    );
    assert.deepEqual(findWebhookEvents(groups, "zzz"), []);
  });

  it("takes a whole group or gives it back, and leaves the rest", () => {
    const all = pickEvents(["work_due"], ["pm_created", "pm_changed"], true);
    assert.deepEqual(all, ["work_due", "pm_created", "pm_changed"]);
    assert.deepEqual(pickEvents(all, ["pm_created", "pm_changed"], false), [
      "work_due",
    ]);
  });

  it("knows which records a role can't see", () => {
    const cantSee = "Technician can’t see these, so nothing is sent for them.";
    assert.equal(groupNote("purchase_order", ["Technician"], false), cantSee);
    assert.equal(groupNote("work_order", ["Technician"], false), null);
    const both: Role[] = ["Technician", "Manager"];
    assert.equal(groupNote("purchase_order", both, false), null);
    assert.equal(groupNote("purchase_order", null, false), null);
    assert.equal(groupNote("agent", ["Admin"], false), null);
    assert.equal(groupNote("agent", ["Technician"], false), cantSee);
    assert.equal(groupNote("agent_proposal", ["Technician"], false), null);
    // One it reported itself, by a key of its own, it does see.
    assert.equal(groupNote("equipment_flag", ["Technician"], false), cantSee);
    assert.equal(groupNote("equipment_flag", ["Technician"], true), null);
    // Whoever it runs as, and before that is chosen.
    for (const held of [null, ["Admin"] satisfies Role[]])
      assert.equal(
        groupNote("report_run", held, true),
        "Only the person who asked for a report can open it, so nothing is sent for these.",
      );
  });

  it("moves with the arrow keys and stops at the ends", () => {
    assert.equal(nextBox("ArrowDown", 0, 3), 1);
    assert.equal(nextBox("ArrowDown", 2, 3), 2);
    assert.equal(nextBox("ArrowUp", 0, 3), 0);
    assert.equal(nextBox("End", 0, 3), 2);
    assert.equal(nextBox("Tab", 0, 3), null);
    assert.equal(nextBox("ArrowDown", -1, 3), null);
  });
});
