import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  after,
  before,
  beforeEach,
  describe,
  it,
  type TestContext,
} from "node:test";
import { createRecord, migrationFiles, withActor } from "@hum/db";
import {
  can,
  type Role,
  type SessionView,
  type SimilarFix,
} from "@hum/session";
import { DeviceStore, httpTransport, SyncEngine } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import { createAiGateway, parseAiConfig } from "../src/ai.ts";
import { createApp } from "../src/app.ts";
import { hashPassword } from "../src/passwords.ts";
import { loadRestore } from "../src/restore-load.ts";
import { createSimilarFixSummaries } from "../src/similar-fixes-summary.ts";
import { restoreDatabase } from "./restore-db.ts";
import { exported, server as humHere } from "./restore-fixture.ts";
import {
  noonZone,
  PASSWORD,
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

// The phone's own calls, store and kept AI lines against a real Hum whose AI
// is a loopback stub (#1520).

// The compiler doesn't follow this path: phone code has its own settings.
const phoneSource = "../../mobile/src";
const fixesModel = await import(`${phoneSource}/work-orders/similar-fixes.ts`);
const summary = await import(`${phoneSource}/work-orders/similar-summary.ts`);
const phoneStore = await import(`${phoneSource}/work-orders/store.ts`);
const { storeFileName } = await import(`${phoneSource}/sync/person-store.ts`);
const stock = await import(`${phoneSource}/parts/part-issue-queue.ts`);
const { syncLane } = await import(`${phoneSource}/sync/lane.ts`);
const { authApi } = await import(`${phoneSource}/auth/api.ts`);
const signInStates = await import(`${phoneSource}/auth/machine.ts`);
const { newProfile } = await import(`${phoneSource}/auth/profile.ts`);
const { phoneStorage } = await import(`${phoneSource}/auth/saved.ts`);
const sessionLoss = await import(`${phoneSource}/auth/session-loss.ts`);
const phoneTest = "../../mobile/test";
const { mount } = await import(`${phoneTest}/render-bar.ts`);
const { similarSources, similarStandIns } = await import(
  `${phoneTest}/similar-fixes-draw.ts`
);

const SERVER = "https://hum.example.test";
const SAME_CAUSE_3 = "The same cause was recorded on 3 of 3 work orders.";
const SAME_CAUSE_2 = "The same cause was recorded on 2 of 3 work orders.";
const SAME_PART_3 = "The same part was used on 3 of 3 work orders.";
const SAME_PART_2 = "The same part was used on 2 of 3 work orders.";
const TOOK_40_MIN = "Work usually took about 40 min.";
const TOOK_1_H = "Work usually took about 1 h.";

/** Someone signed in on their own phone. */
interface Reader {
  id: string;
  token: string;
  roles: Role[];
  guest: boolean;
  device: { store: DeviceStore; engine: SyncEngine };
}

let h: SyncHarness;
let stub: Server;
let app: ReturnType<typeof createApp>;
/** Hum's app on a database, with the lines written by the stub. */
let humOn: (pool: SyncHarness["appPool"]) => typeof app;
/** Holds what Hum answers on its way to the phone, while a test sets it. */
let delivery: Promise<void> | undefined;
let aiStatus = 200;
let show: string[] = [];
const received: string[] = [];
let site = "";
let line = "";
let planner = "";
let tech: Reader;
let codes = 9000;
/** The work order most tests open, its three earlier ones, newest first. */
let open = "";
let earlier: Job[] = [];
interface Job {
  id: string;
  code: string;
}

const files = new Map<string, Map<string, string>>();
/** The phone's kept lines as a fresh start of the app opens them: only `files` outlive it. */
const openShelf = () =>
  summary.summaryShelf((name: string) => {
    const data = files.get(name) ?? new Map<string, string>();
    files.set(name, data);
    return {
      getItemSync: (key: string) => data.get(key) ?? null,
      setItemSync: (key: string, value: string) => void data.set(key, value),
      clearSync: () => data.clear(),
    };
  });
let shelf = openShelf();

/** Rows in a state their own rules would take many steps to reach. */
const act = <T>(work: Parameters<typeof withActor<T>>[2]) =>
  withActor(h.pool, h.admin, async (tx) => {
    await tx.client.query("SET LOCAL session_replication_role = replica");
    return work(tx);
  });
type Tx = Parameters<Parameters<typeof act>[0]>[0];

/** Adds a row, or changes one, so phones pull it as the stamp trigger would have them. */
const stamp = (tx: Tx, table: string, id: string) =>
  tx.client.query(
    `UPDATE ${table} SET created_by = $2, sync_seq = nextval('hum_sync_seq'),
       sync_txid = DEFAULT WHERE id = $1`,
    [id, h.admin],
  );
const picked = (text: string) => JSON.stringify({ key: "other", text });

const addTime = (order: string, person: string, minutes: number) =>
  act(async (tx) => {
    // Microseconds, as Hum's own clock writes them.
    const { rows } = await tx.client.query<{ id: string }>(
      `INSERT INTO work_order_time (site_id, work_order_id, person_id, kind, started_at, ended_at)
       VALUES ($1, $2, $3, 'manual', '2026-08-01T08:00:00.123456Z',
               '2026-08-01T08:00:00.123456Z'::timestamptz + make_interval(mins => $4))
       RETURNING id`,
      [site, order, person, minutes],
    );
    await stamp(tx, "work_order_time", rows[0]?.id ?? "");
  });

/** Another person corrects a close-out; phones pull it like any change. */
const correct = (
  { id }: Job,
  field: "problem" | "cause" | "remedy" | "parts_used",
  value: string | null,
) =>
  act(async (tx) => {
    await tx.client.query(
      `UPDATE work_order_closeout SET ${field} = $2, version = version + 1 WHERE id = $1`,
      [id, value],
    );
    await stamp(tx, "work_order_closeout", id);
  });
const parts = (...names: string[]) =>
  JSON.stringify(names.map((name) => ({ name, quantity: 1 })));

const machine = () =>
  act(async (tx) => {
    const { id } = await createRecord(tx, "asset", {
      site_id: site,
      name: "Conveyor",
      code: `C-${++codes}`,
      location_id: line,
    });
    await stamp(tx, "asset", id);
    return id;
  });

/** Work on a machine; finished work has a close-out, and `minutes` by the technician. */
async function job(
  asset: string,
  {
    day = 20,
    done = false,
    title = "Belt slips",
    cause = "Worn belt",
    remedy = "Belt replaced",
    used = parts("Belt"),
    minutes = 40,
    assignees = [] as string[],
  } = {},
): Promise<Job> {
  const made = await act(async (tx) => {
    const at = new Date(Date.UTC(2026, 7, day, 10));
    const code = `WO-${++codes}`;
    const { id } = await createRecord(tx, "work_order", {
      site_id: site,
      asset_id: asset,
      location_id: line,
      code,
      title,
      work_type: "breakdown",
      urgency: "normal",
      priority: 3,
      status: done ? "closed" : "in_progress",
      status_since: at,
      target_from: at,
      finish_by: at,
      assignee_ids: JSON.stringify(assignees),
    });
    await stamp(tx, "work_order", id);
    if (done) {
      await createRecord(tx, "work_order_closeout", {
        id,
        site_id: site,
        cause: picked(cause),
        remedy: picked(remedy),
        parts_used: used,
      });
      await stamp(tx, "work_order_closeout", id);
    }
    return { id, code };
  });
  if (done && minutes) await addTime(made.id, tech.id, minutes);
  return made;
}

/** A work order on a new machine, and three finished there before it, newest first. */
async function history(of: Parameters<typeof job>[1] = {}) {
  const asset = await machine();
  const done = [];
  for (const day of [12, 9, 2])
    done.push(await job(asset, { ...of, day, done: true }));
  const { id } = await job(asset, { assignees: of.assignees });
  return { id, done };
}

async function setAi(mode: "local" | "off") {
  await act(async (tx) => {
    await tx.client.query("DELETE FROM site_ai_setting WHERE site_id = $1", [
      site,
    ]);
    await tx.client.query(
      `INSERT INTO site_ai_setting (site_id, mode, slot_mode, profile_id, profile_label, features)
       VALUES ($1, $2, 'local', 'stub', 'Loopback stub', '{}')`,
      [site, mode],
    );
  });
}

/** A phone with its own store, as `SignedIn` connects it. */
function phoneOf(
  id: string,
  token: string,
  roles: Role[],
  guest = false,
  file = ":memory:",
): Reader {
  const store = DeviceStore.open(nodeSqliteDriver(file));
  const transport = summary.onCursorRefused(h.httpTransport(token), () =>
    shelf.clear(SERVER, id),
  );
  return {
    id,
    token,
    roles,
    guest,
    device: { store, engine: new SyncEngine(store, transport, 50) },
  };
}

async function member(role: Role) {
  const id = await h.person(`Sample ${role} ${++codes}`);
  await withActor(h.pool, h.admin, (tx) =>
    createRecord(tx, "site_member", {
      site_id: site,
      person_id: id,
      roles: [role],
    }),
  );
  return phoneOf(id, (await h.signIn(id)).token, [role]);
}

const post = async (path: string, token: string, body: unknown) => {
  const res = await app.request(path, {
    method: "POST",
    headers: { ...h.bearer(token), "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  assert.ok(res.ok, `${path} ${await res.clone().text()}`);
  return res.json();
};

async function guest(email = "kai.brandt@northside.example") {
  const invited = (await post(`/api/sites/${site}/guests`, planner, {
    name: "Kai Brandt",
    email,
    ends_on: "2099-12-31",
  })) as { guest: { id: string }; link: { token: string } };
  const { token } = (await post(`/api/links/${invited.link.token}`, "", {
    password: PASSWORD,
    client: "phone",
    device_id: randomUUID(),
  })) as { token: string };
  return phoneOf(invited.guest.id, token, [], true);
}

before(async () => {
  stub = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
    });
    req.on("end", () => {
      received.push(body);
      res.writeHead(aiStatus, { "content-type": "application/json" });
      res.end(JSON.stringify({ show }));
    });
  });
  await new Promise<void>((done) => stub.listen(0, "127.0.0.1", done));
  h = await startSyncHarness();
  const { port } = stub.address() as AddressInfo;
  const config = parseAiConfig(
    {
      local_servers: [
        {
          id: "stub",
          label: "Loopback stub",
          base_url: `http://127.0.0.1:${port}`,
          check_path: "/check",
          request_path: "/hum",
          no_training: true,
        },
      ],
    },
    { HUM_AI_SECRET_KEY: Buffer.alloc(32, 7).toString("base64") },
  );
  humOn = (pool) => {
    const { relay: _, ...all } = services(pool);
    return createApp({
      checkDatabase: async () => ({ version: "test" }),
      services: {
        ...all,
        similarFixSummaries: createSimilarFixSummaries({
          pool,
          gateway: createAiGateway({ pool, config }),
          similarFixes: all.workOrders.similarFixes,
          technicalDocuments: all.documents.technicalFor,
          pagesOf: async () => ({ problem: "no_text" }),
        }),
      },
    });
  };
  app = humOn(h.appPool);
  site = (await h.createSite("Lakeside Plant", [], [], noonZone())).id;
  line = await act(
    async (tx) =>
      (
        await createRecord(tx, "location", {
          site_id: site,
          name: "Line 3",
          code: "L-3",
        })
      ).id,
  );
  tech = await member("Technician");
  planner = (await member("Planner")).token;
  await setAi("local");
  ({ id: open, done: earlier } = await history());
});
beforeEach(() => {
  show = ["same_cause", "usual_minutes"];
});
after(async () => {
  stub.close();
  stub.closeAllConnections();
  await h.close();
});

/** What the phone's screen reads: its own store, as `SignedIn` hands it over. */
function phone(who: Reader, id: string) {
  const { store } = who.device;
  const { orders, pending, holds } = phoneStore.workOrdersOf(
    store,
    site,
    { id: who.id, roles: who.roles },
    [],
  );
  const data = {
    orders,
    assets: store.records("asset").map(({ id, data }) => ({ ...data, id })),
    guest: who.guest,
    personId: who.id,
    may: () => !who.guest,
    closeOut: { shown: (id: string) => phoneStore.closeOutShown(store, id) },
    timeSheetOf: (id: string, now: string) =>
      phoneStore.timeSheetOf(store, id, holds, now),
    similar: { completions: () => fixesModel.completionDates(store, pending) },
    partIssueAccess: {
      siteId: site,
      api: {
        movements: {
          snapshot: (at: string, scope: object) =>
            stock.phoneMovementSnapshot(store, at, scope),
        },
      },
    },
  };
  const order = orders.find((w: { id: string }) => w.id === id);
  const held = order
    ? fixesModel.heldFixes(data, order, new Date().toISOString())
    : [];
  return { data, order, orders, held };
}

const options = {
  fetch: async (url: string, init: RequestInit) => {
    const held = delivery;
    const answer = await app.request(url, init);
    await held;
    return answer;
  },
};
const summariesOf = (who: Reader) => ({
  api: summary.summaryApi(SERVER, who.token, options),
  open: () =>
    shelf.open({
      server: SERVER,
      personId: who.id,
      siteId: site,
      access: [who.guest, ...who.roles].join("/"),
    }),
});

/** Every state the lines over a list went through. */
async function follow(who: Reader, id: string, fixes: SimilarFix[]) {
  const states: ("writing" | null | { text: string })[] = [];
  await new Promise<void>((done) =>
    summary.followSummary({
      summaries: summariesOf(who),
      id,
      list: JSON.stringify(fixes),
      copy: (counted: string[]) => {
        const { held, orders } = phone(who, id);
        return summary.holdsSame(held, fixes, counted)
          ? summary.heldCopy(held, orders)
          : null;
      },
      show: (shown: "writing" | null | { text: string }) => {
        states.push(shown);
        if (shown !== "writing") done();
      },
    }),
  );
  const last = states.at(-1);
  return { states, text: last && last !== "writing" ? last.text : null };
}

/** Opens the list with signal: its fixes, and the lines over them. */
async function online(id = open, who = tech) {
  const answer = await fixesModel.similarReader(
    SERVER,
    who.token,
    options,
  )(id, new AbortController().signal);
  assert.equal(answer.kind, "ok");
  const { data, order } = phone(who, id);
  const fixes: SimilarFix[] = fixesModel.liveFixes(data, order, answer.value);
  return { fixes, ...(await follow(who, id, fixes)) };
}

/** The lines the list shows with no signal. */
function offline(id = open, who = tech): string | null {
  const { held, orders } = phone(who, id);
  assert.ok(held.length > 0, "the phone still lists the work");
  return (
    summariesOf(who).open().read(id, summary.heldCopy(held, orders))?.text ??
    null
  );
}
const pull = (who = tech) => who.device.engine.pull();
const auditRows = async () =>
  (await h.pool.query("SELECT count(*)::int AS n FROM audit_entry")).rows[0].n;

it("shows Hum's lines, sends only numbers for them once, and keeps them for no signal", async () => {
  await pull();
  assert.equal(offline(), null);
  const audited = await auditRows();
  const first = await online();
  assert.deepEqual(
    first.fixes.map(({ code }) => code),
    earlier.map(({ code }) => code),
  );
  assert.equal(first.states[0], "writing");
  assert.equal(first.text, `${SAME_CAUSE_3} ${TOOK_40_MIN}`);
  assert.deepEqual(received, [
    '{"feature":"similar_fixes","data":{"work_orders":3,"same_cause":3,"same_remedy":3,"same_part":3,"same_asset":3,"usual_minutes":40}}',
  ]);
  const again = await online();
  assert.equal(again.states.length, 1, "already written: no bars");
  assert.equal(received.length, 1);
  assert.equal(offline(), `${SAME_CAUSE_3} ${TOOK_40_MIN}`);
  assert.equal(await auditRows(), audited, "it changes no record");
});

it("hides kept lines once a source changes, and takes the new ones", async () => {
  await correct(earlier[2] as Job, "cause", picked("Pulley loose"));
  // The phone hasn't synced the change: Hum's lines aren't about its copy.
  assert.equal((await online()).text, `${SAME_CAUSE_2} ${TOOK_40_MIN}`);
  assert.equal(offline(), `${SAME_CAUSE_3} ${TOOK_40_MIN}`);
  await pull();
  assert.equal(offline(), null);
  await online();
  assert.equal(offline(), `${SAME_CAUSE_2} ${TOOK_40_MIN}`);
});

interface Stocked {
  part: string;
  bin: string;
}
/** A part in a bin of its own storeroom, so an export with its movements restores. */
const stocked = (name: string): Promise<Stocked> =>
  withActor(h.pool, h.admin, async (tx) => {
    const { rows } = await tx.client.query<{ organisation_id: string }>(
      "SELECT organisation_id FROM site WHERE id = $1",
      [site],
    );
    const part = await createRecord(tx, "part", {
      organisation_id: rows[0]?.organisation_id,
      code: `P-${++codes}`,
      name,
      stock_unit: "each",
    });
    const storeroom = await createRecord(tx, "storeroom", {
      site_id: site,
      name: `Store ${++codes}`,
    });
    const place = await createRecord(tx, "storeroom_bin", {
      site_id: site,
      storeroom_id: storeroom.id,
      name: "A-1",
    });
    const bin = await createRecord(tx, "part_bin", {
      site_id: site,
      part_id: part.id,
      storeroom_id: storeroom.id,
      bin_id: place.id,
    });
    return { part: part.id, bin: bin.id };
  });

/** Stock issued to a work order, or returned from an issue; the close-out names no part. */
const move = (order: Job, from: Stocked, issue: string | null = null) =>
  act(async (tx) => {
    const id = randomUUID();
    await tx.client.query(
      `INSERT INTO part_movement (id, site_id, part_id, part_bin_id, issue_id, work_order_id,
         quantity, unit_cost, amount, receipt_unit_cost, currency, no_cost, made_at)
       VALUES ($1, $2, $3, $4, $5, $6, 1, 1, 1, $7, 'EUR', false, now())`,
      [id, site, from.part, from.bin, issue, order.id, issue && 1],
    );
    await stamp(tx, "part_movement", id);
    return id;
  });
let seal: Stocked;
let sealIssued = "";

for (const [what, of, pick, was, change, is] of [
  [
    "time worked",
    {},
    "usual_minutes",
    TOOK_40_MIN,
    async (done: Job[]) => {
      for (const { id } of done) await addTime(id, tech.id, 20);
    },
    TOOK_1_H,
  ],
  [
    "a part the close-out names",
    {},
    "same_part",
    SAME_PART_3,
    ([job]: Job[]) => correct(job as Job, "parts_used", parts("Roller")),
    SAME_PART_2,
  ],
  [
    "a part from stock, which it can't name",
    { used: "[]" },
    "same_part",
    SAME_PART_3,
    ([job]: Job[]) => move(job as Job, seal, sealIssued),
    SAME_PART_2,
  ],
] as const)
  it(`keeps no lines over its own list until it has synced ${what}`, async () => {
    const { id, done } = await history(of);
    if ("used" in of) {
      seal = await stocked("Shaft seal");
      for (const job of done.toReversed()) sealIssued = await move(job, seal);
    }
    show = [pick];
    await pull();
    assert.equal((await online(id)).text, was);
    assert.equal(offline(id), was, "an unchanged, synced list is kept");
    await change(done);
    assert.equal((await online(id)).text, is);
    assert.equal(offline(id), was, "the lines still match the list");
    await pull();
    assert.equal(offline(id), null);
    await online(id);
    assert.equal(offline(id), is);
  });

it("knows from its own store when a list is out of date: reopened, closed again, corrected", async () => {
  const boss = await member("Supervisor");
  const { id, done } = await history();
  const [first, second] = done as [Job, Job, Job];
  await pull(boss);
  /** Hum's list for what the phone holds now, and how to tell if that still stands. */
  const ask = async () => {
    const { data, order } = phone(boss, id);
    const asked = fixesModel.basisOf(data, order, []);
    const { fixes, text } = await online(id, boss);
    const basis = fixesModel.answeredBasis(asked, data, order, fixes);
    const now = () => {
      const { data, order } = phone(boss, id);
      return fixesModel.changedSince(basis, data, order, fixes);
    };
    return { codes: fixes.map(({ code }) => code), text, now };
  };
  const codes = done.map(({ code }) => code);
  const all = await ask();
  assert.deepEqual(all.codes, codes);
  await pull(boss);
  await job(await machine(), { done: true });
  await pull(boss);
  assert.equal(all.now(), null, "a sync with nothing to do with it");

  const { store, engine } = boss.device;
  const moved = phoneStore.moveWorkOrder(store, first.id, {
    kind: "reopen",
    from: "closed",
    reason: "Slips again",
  });
  assert.ok(moved.ok, JSON.stringify(moved));
  assert.equal(all.now(), "sources", "at once, before it is sent");
  // Hum still lists it, so what the phone holds decides.
  const early = await ask();
  assert.deepEqual(early.codes, codes.slice(1));
  await engine.push();
  await pull(boss);
  const without = await ask();
  assert.deepEqual(without.codes, codes.slice(1));
  assert.match(without.text ?? "", /on 2 of 2 work orders/);
  assert.equal(offline(id, boss), without.text);
  assert.equal(without.now(), null);

  await act(async (tx) => {
    await tx.client.query(
      "UPDATE work_order SET status = 'closed', version = version + 1 WHERE id = $1",
      [first.id],
    );
    await stamp(tx, "work_order", first.id);
  });
  assert.equal(without.now(), null);
  await pull(boss);
  assert.equal(without.now(), "sources");
  assert.equal(offline(id, boss), null);
  const back = await ask();
  assert.deepEqual(back.codes, codes);
  assert.match(back.text ?? "", /on 3 of 3 work orders/);

  await correct(second, "cause", picked("Pulley loose"));
  await pull(boss);
  assert.equal(back.now(), "words");
  const corrected = await ask();
  assert.match(corrected.text ?? "", /on 2 of 3 work orders/);
  await addTime(second.id, tech.id, 5);
  await pull(boss);
  assert.equal(corrected.now(), "words");
  assert.equal((await ask()).now(), null);
});

/** Finished but not closed, so Hum applies a change to it instead of holding it for review. */
const stillComplete = (jobs: Job[]) =>
  act(async (tx) => {
    for (const { id } of jobs) {
      await tx.client.query(
        "UPDATE work_order SET status = 'complete' WHERE id = $1",
        [id],
      );
      await stamp(tx, "work_order", id);
    }
  });

interface Part {
  type: unknown;
  path: string;
  props: Record<string, unknown>;
}

/** The shipped list on a work order, over this phone's store and Hum. */
function screen(
  who: Reader,
  id: string,
  syncWith?: (
    signal: AbortSignal,
    trigger?: "sync" | "try-again",
  ) => Promise<boolean>,
) {
  const { engine } = who.device;
  const calls = { syncs: 0, lists: 0, down: false, signal: true };
  const reader = fixesModel.similarReader(SERVER, who.token, options);
  const summaries = summariesOf(who);
  /** One sync as the lane runs it, or one that fails before Hum hears of anything. */
  const sync = async () => {
    calls.syncs++;
    return !calls.down && (await engine.push()) && (await engine.pull());
  };
  const similarReader = (...ask: unknown[]) => {
    calls.lists++;
    return reader(...ask);
  };
  const props = () => {
    const { data, order } = phone(who, id);
    return {
      data: {
        ...data,
        roles: who.roles,
        assetTypes: [],
        places: [],
        timeZone: "UTC",
        similar: { ...data.similar, sync: syncWith ?? sync, summaries },
      },
      order,
      reader: similarReader,
      online: calls.signal,
      record: () => null,
    };
  };
  /** What VoiceOver was given to say, in order. */
  const announced: string[] = [];
  const AccessibilityInfo = {
    announceForAccessibility: (words: string) => announced.push(words),
  };
  const start = () =>
    mount(
      {
        platform: "ios",
        fontScale: 1,
        width: 320,
        sync: { kind: "synced", ago: "just-now" },
      },
      similarSources[0],
      "SimilarFixes",
      { ...similarStandIns, AccessibilityInfo },
      similarSources,
    );
  let view = start();
  const parts = (): Part[] => view.show(props).at(-1).parts;
  const words = (parts: Part[]) =>
    parts
      .filter((p) => p.type === "HumText")
      .flatMap((p) => p.props.children)
      .join(" ");
  const text = () => words(parts());
  const tap = (label: RegExp) => {
    const part = parts().find((p) =>
      label.test(String(p.props.label ?? p.props.spoken)),
    );
    assert.ok(part, String(label));
    (part.props.onPress as () => void)();
  };
  return {
    announced,
    calls,
    sync,
    text,
    controls: () =>
      parts().flatMap(({ props }) => props.spoken ?? props.label ?? []),
    rowPath: (code: string) =>
      parts().find(({ props }) => String(props.label).includes(`. ${code}. `))
        ?.path,
    frames: (): string[] =>
      view.show(props).map(({ parts }: { parts: Part[] }) => words(parts)),
    tap,
    /** Everything on screen from now until `until` shows, then until it is still. */
    async seen(until: RegExp) {
      const all = [text()];
      for (let i = 0; i < 400 && !until.test(all.at(-1) as string); i++) {
        await new Promise((done) => setTimeout(done, 5));
        all.push(text());
      }
      assert.match(all.at(-1) as string, until);
      for (let i = 0; i < 10; i++) {
        await new Promise((done) => setTimeout(done, 5));
        all.push(text());
      }
      return all;
    },
    open() {
      view.unmount();
      view.unmount();
      view = start();
      tap(/^Similar past fixes, /);
    },
  };
}
const never = (seen: string[], words: RegExp) => {
  for (const text of seen) assert.doesNotMatch(text, words);
};

it("shows no lines from before a close-out corrected here until Hum has it", async () => {
  const boss = await member("Supervisor");
  const { id, done } = await history();
  await stillComplete(done.slice(0, 2));
  await pull(boss);
  received.length = 0;
  const list = screen(boss, id);
  const { calls } = list;
  list.open();
  await list.seen(/on 3 of 3 work orders/);
  assert.deepEqual([calls.lists, received.length], [1, 1]);

  const correctHere = (n: number, text: string) => {
    const { store } = boss.device;
    const order = store.record("work_order", (done[n] as Job).id);
    const saved = phoneStore.saveCloseOut(
      store,
      { id: order?.id, site_id: site, work_type: "breakdown" },
      { cause: { key: "other", text } },
    );
    assert.ok(saved.ok, JSON.stringify(saved));
  };
  calls.down = true;
  correctHere(1, "Pulley loose");
  never(await list.seen(/Couldn’t look/), /3 of 3/);
  assert.deepEqual(
    [calls.syncs, calls.lists],
    [1, 1],
    "one try, and Hum isn't asked for a list it can't get right",
  );
  list.tap(/^Try again$/);
  never(await list.seen(/Couldn’t look/), /3 of 3/);
  assert.deepEqual([calls.syncs, calls.lists], [2, 1], "one try for the tap");

  // Opened again, and with no signal: still nothing from before.
  list.open();
  never(await list.seen(/Belt replaced/), /3 of 3/);
  calls.signal = false;
  never(await list.seen(/No signal/), /3 of 3/);
  calls.signal = true;
  never(await list.seen(/Couldn’t look/), /3 of 3|Pulley loose/);
  assert.equal(received.length, 1, "the AI is asked nothing meanwhile");

  calls.down = false;
  assert.ok(await list.sync());
  never(await list.seen(/on 2 of 3 work orders/), /3 of 3/);
  assert.equal(received.length, 2);

  // The try that sends a newer one brings its lines, with no other tap.
  calls.down = true;
  correctHere(1, "Worn belt");
  never(await list.seen(/Couldn’t look/), /of 3 work/);
  calls.down = false;
  const lists = calls.lists;
  list.tap(/^Try again$/);
  await list.seen(/on 3 of 3 work orders/);
  assert.ok(calls.lists - lists <= 2, "it settles");

  // Hum holds a change to closed work for review: its own words, and lines, stand.
  calls.down = true;
  correctHere(2, "Pulley loose");
  never(await list.seen(/Couldn’t look/), /of 3 work/);
  calls.down = false;
  list.tap(/^Try again$/);
  const stands = await list.seen(/on 3 of 3 work orders/);
  assert.doesNotMatch(stands.at(-1) as string, /Pulley loose/);
});

for (const saveFirst of [true, false])
  it(`shows Try again on a repeat 409 ${saveFirst ? "before" : "while"} the sheet waits`, async (t) => {
    const boss = await member("Supervisor");
    const { id, done } = await history();
    const affected = done.slice(0, saveFirst ? 1 : 2);
    const unaffected = done.slice(affected.length);
    await stillComplete(affected);
    await pull(boss);
    received.length = 0;
    const { store } = boss.device;
    const failures: number[] = [];
    const pushes: string[] = [];
    let reject = true;
    let release = () => {};
    const hold = new Promise<void>((done) => {
      release = done;
    });
    let releaseSheet = () => {};
    const sheetHeld = new Promise<void>((done) => {
      releaseSheet = done;
    });
    let finish = () => {};
    const saved = new Promise<void>((done) => {
      finish = done;
    });
    let releasePull = () => {};
    const pullHeld = new Promise<void>((done) => {
      releasePull = done;
    });
    let atPull = () => {};
    const pulling = new Promise<void>((done) => {
      atPull = done;
    });
    const transport = httpTransport({
      baseUrl: SERVER,
      token: () => boss.token,
      async fetch(url, init) {
        if (new URL(url).pathname === "/api/sync/push") {
          pushes.push(String(init.body));
          if (reject) {
            await (pushes.length === 1 ? hold : sheetHeld);
            return Response.json({ error: "sync_rejected" }, { status: 409 });
          }
        }
        if (!reject && new URL(url).pathname === "/api/sync/pull") {
          atPull();
          await pullHeld;
        }
        return app.request(url, init);
      },
    });
    const bridge = fixesModel.fixSync(
      (trigger?: "sync" | "try-again", finished?: (synced: boolean) => void) =>
        lane.sync(trigger, finished),
    );
    const lane = syncLane({
      store,
      transport,
      linkUp: true,
      active: true,
      onStatus: ({ failureId }: { failureId: number | null }) => {
        if (failureId !== null) {
          failures.push(failureId);
          finish();
        }
      },
      onSynced: () => {},
      onLost: () => assert.fail("lost the test session"),
    });
    t.after(() => {
      release();
      releaseSheet();
      releasePull();
      lane.retire();
    });
    const list = screen(boss, id, bridge);
    list.open();
    await list.seen(/on 3 of 3 work orders/);
    const capture = (stage: string, text = list.text()) => {
      const controls = list.controls();
      t.diagnostic(JSON.stringify({ stage, text, controls }));
      return controls;
    };
    const correctHere = (text: string) => {
      for (const source of affected)
        assert.ok(
          phoneStore.saveCloseOut(
            store,
            { id: source.id, site_id: site, work_type: "breakdown" },
            { cause: { key: "other", text } },
          ).ok,
        );
      lane.sync();
    };
    const pending = [];
    correctHere("Cracked shroud");
    assert.equal(pushes.length, 1);
    if (!saveFirst) {
      pending.push(...list.frames());
      assert.equal(pushes.length, 1, "the sheet queues behind the save");
    }
    release();
    await saved;
    pending.push(...list.frames());
    assert.equal(pushes.length, 2, "the sheet gets its own push");
    assert.equal(pushes[0], pushes[1], "the same queued correction is retried");
    capture("first pending frame", pending[0]);
    const until = performance.now() + 750;
    while (performance.now() < until) {
      await new Promise((done) => setTimeout(done, 10));
      pending.push(...list.frames());
    }
    const pendingControls = capture("held pending");
    const rowPaths = () => unaffected.map(({ code }) => list.rowPath(code));
    const pendingPaths = rowPaths();
    const hidden = new RegExp(
      [
        "of 3 work orders",
        " AI | From ",
        "Cracked shroud",
        "Loose shroud",
        ...affected.map((fix) => fix.code),
      ].join("|"),
    );
    never(pending, hidden);
    never(pending, /Couldn’t look/);
    assert.deepEqual(list.announced, [], "the save's own refusal is silent");
    const answeredAt = performance.now();
    releaseSheet();
    const refused = await list.seen(/Couldn’t look for similar work/);
    never(refused, /of 3 work orders|Cracked shroud/);
    t.diagnostic(
      `Try again after sheet response release: ${Math.round(performance.now() - answeredAt)} ms including settle samples`,
    );
    assert.equal(new Set(failures).size, 1, "one header notification");
    const once = ["Couldn’t look for similar work"];
    assert.deepEqual(list.announced, once);
    assert.equal(list.calls.lists, 1);
    assert.equal(received.length, 1);

    const refusalControls = capture("sheet refusal");
    const refusedPaths = rowPaths();
    reject = false;
    if (saveFirst) {
      list.tap(/^Try again$/);
    } else {
      lane.setLink(false);
      list.calls.signal = false;
      const offline = await list.seen(/No signal/);
      capture("offline");
      never(offline, hidden);
      for (const fix of unaffected)
        assert.match(list.text(), new RegExp(fix.code));
      correctHere("Loose shroud");
      assert.equal(
        pushes.length,
        2,
        "the newer corrections stay queued offline",
      );
      lane.setLink(true);
      list.calls.signal = true;
    }
    const awaitingCopy = list.frames();
    await pulling;
    awaitingCopy.push(...list.frames());
    const waitingControls = capture(
      saveFirst ? "Try again, pull held" : "reconnect, pull held",
    );
    const waitingPaths = rowPaths();
    assert.equal(list.calls.lists, 1);
    assert.equal(received.length, 1);
    releasePull();
    never(await list.seen(/on 2 of 3 work orders/), /on 3 of 3 work orders/);
    assert.match(list.text(), saveFirst ? /Cracked shroud/ : /Loose shroud/);
    capture("confirmed pull");
    assert.equal(received.length, 2);
    list.calls.signal = false;
    await list.seen(/No signal.*(?:Cracked|Loose) shroud/);
    assert.match(list.text(), /Written and fetched/);
    for (const fix of done) assert.match(list.text(), new RegExp(fix.code));
    never([...refused, ...awaitingCopy], hidden);
    assert.ok(refusalControls.includes("Try again"));
    assert.ok(
      refusalControls.includes(
        "Similar past fixes, Couldn’t look for similar work",
      ),
    );
    for (const controls of [pendingControls, waitingControls]) {
      assert.ok(
        controls.includes("Similar past fixes, Looking for similar work"),
      );
      assert.ok(!controls.includes("Try again"));
    }
    for (const text of [...pending, ...refused, ...awaitingCopy])
      for (const fix of unaffected) assert.match(text, new RegExp(fix.code));
    assert.ok(pendingPaths.every(Boolean));
    assert.deepEqual(refusedPaths, pendingPaths);
    assert.deepEqual(waitingPaths, pendingPaths);
    assert.deepEqual(list.announced, once, "never said twice");
  });

it("distinguishes no local history from a held source with a pending correction", async (t) => {
  const who = await member("Supervisor");
  const asset = await machine();
  const source = await job(asset, { done: true, day: 12 });
  await stillComplete([source]);
  const order = await job(asset);
  const empty = await job(await machine());
  await pull(who);

  const without = screen(who, empty.id);
  without.calls.signal = false;
  without.open();
  assert.match(without.text(), /No signal.*No earlier work/);
  assert.equal(without.calls.lists, 0);

  const list = screen(who, order.id);
  list.calls.signal = false;
  list.open();
  assert.match(list.text(), /No signal.*Worn belt/);
  assert.equal(list.calls.lists, 0);
  list.calls.signal = true;
  await list.seen(/Worn belt/);
  list.calls.down = true;
  assert.ok(
    phoneStore.saveCloseOut(
      who.device.store,
      { id: source.id, site_id: site, work_type: "breakdown" },
      { cause: { key: "other", text: "Cracked shroud" } },
    ).ok,
  );
  const failure = await list.seen(/Couldn’t look/);
  never(failure, /Worn belt|Cracked shroud|None yet/);
  assert.ok(list.controls().includes("Try again"));
  assert.equal(list.calls.lists, 1);
  list.calls.signal = false;
  const pending = list.text();
  t.diagnostic(
    JSON.stringify({
      stage: "only source offline, correction queued",
      text: pending,
      controls: list.controls(),
    }),
  );
  assert.match(pending, /No signal/);
  assert.doesNotMatch(pending, /No earlier work|Worn belt|Cracked shroud/);
  assert.equal(list.calls.lists, 1);
});

it("keeps lines back while time or parts added here wait to reach Hum", async () => {
  const who = await member("Technician");
  const { id, done } = await history();
  await stillComplete(done.slice(0, 2));
  const [first, second] = done as [Job, Job];
  const issued = await move(second, await stocked("Shaft seal"));
  await pull(who);
  const was = `${SAME_CAUSE_3} ${TOOK_40_MIN}`;
  assert.equal((await online(id, who)).text, was);
  assert.equal(offline(id, who), was);
  const { store, engine } = who.device;
  const waits = () => {
    const { orders, held } = phone(who, id);
    return held
      .filter((fix: Job) => fixesModel.waitsToSend(orders, [fix]))
      .map((fix: Job) => fix.id);
  };
  assert.deepEqual(waits(), []);
  const logged = phoneStore.logTime(
    store,
    { ...first, site_id: site },
    who.id,
    {
      kind: "manual",
      started_at: "2026-08-01T10:00:00.000Z",
      ended_at: "2026-08-01T10:10:00.000Z",
    },
  );
  assert.ok(logged.ok);
  assert.deepEqual(waits(), [first.id]);
  assert.equal(offline(id, who), null);
  await engine.push();
  assert.deepEqual(waits(), [first.id], "sent, but Hum's copy isn't back");
  await pull(who);
  assert.deepEqual(waits(), []);

  const given = {
    kind: "return",
    issueId: issued,
    input: { id: randomUUID(), quantity: 1, part_bin_id: randomUUID() },
  };
  assert.ok(stock.queuePartMovement(store, site, given));
  assert.deepEqual(waits(), [second.id]);
});

it("keeps a guest's lines over only their work and time, until it is no longer theirs", async () => {
  const kai = await guest();
  const { id, done } = await history({ assignees: [kai.id], minutes: 50 });
  for (const order of done) await addTime(order.id, kai.id, 40);
  await pull(kai);
  assert.equal((await online(id, kai)).text, `${SAME_CAUSE_3} ${TOOK_40_MIN}`);
  assert.equal(offline(id, kai), `${SAME_CAUSE_3} ${TOOK_40_MIN}`);

  const unassign = (order: string) =>
    act(async (tx) => {
      await tx.client.query(
        "UPDATE work_order SET assignee_ids = '[]' WHERE id = $1",
        [order],
      );
      await stamp(tx, "work_order", order);
    });
  await unassign((done[0] as Job).id);
  await pull(kai);
  assert.equal(offline(id, kai), null, "a listed one is no longer theirs");
  const two = await online(id, kai);
  assert.equal(
    two.text,
    `The same cause was recorded on 2 of 2 work orders. ${TOOK_40_MIN}`,
  );

  await unassign(id);
  const asked = received.length;
  const { api } = summariesOf(kai);
  const { signal } = new AbortController();
  for (const call of [api.read, api.write])
    assert.equal((await call(id, signal)).kind, "unreachable");
  assert.deepEqual((await follow(kai, id, two.fixes)).states, [null]);
  assert.equal(received.length, asked);
  await pull(kai);
  assert.equal(phone(kai, id).order, undefined, "it has left their phone");
});

it("lists a guest's undated work last with no signal, under the lines written from it", async () => {
  const kai = await guest("noor.haddad@northside.example");
  const { id, done } = await history({ assignees: [kai.id] });
  for (const order of done) await addTime(order.id, kai.id, 40);
  const [newest, middle, oldest] = done as [Job, Job, Job];
  // A guest's phone gets no history, so only work not yet closed has its date.
  await act(async (tx) => {
    await tx.client.query(
      "UPDATE work_order SET status = 'complete' WHERE id = $1",
      [middle.id],
    );
    await stamp(tx, "work_order", middle.id);
  });
  await pull(kai);
  const shown = await online(id, kai);
  assert.equal(shown.text, `${SAME_CAUSE_3} ${TOOK_40_MIN}`);
  const held: { code: string; completed_at: string | null }[] = phone(
    kai,
    id,
  ).held;
  assert.deepEqual(
    held.map(({ completed_at }) => completed_at !== null),
    [true, false, false],
  );
  assert.deepEqual(
    held.map(({ code }) => code),
    [middle.code, newest.code, oldest.code],
  );
  for (const fix of held.slice(1))
    assert.match(
      fixesModel.fixText(fix, "This asset", "UTC").label,
      /\. This asset\. Date unknown\. /,
    );
  assert.equal(offline(id, kai), shown.text, "the same work, in its own order");
});

/** Closes the app for good and opens it for whoever signs in: their own files, by name. */
const opensOn = (folder: string) => {
  let last: Reader | undefined;
  return async (who: Reader) => {
    last?.device.store.close();
    shelf = openShelf();
    last = phoneOf(
      who.id,
      who.token,
      who.roles,
      who.guest,
      join(folder, storeFileName(SERVER, who.id)),
    );
    return last;
  };
};

for (const [left, signedOut] of [
  ["signed out", true],
  ["left their lines behind", false],
] as const)
  for (const [next, asGuest] of [
    ["another technician who may see the same work", false],
    ["a guest who may see only some of it", true],
  ] as const)
    it(`never gives ${next} the lines of someone who ${left} on the same phone`, async (t) => {
      const folder = mkdtempSync(join(tmpdir(), "hum-phone-1520-"));
      t.after(() => rmSync(folder, { recursive: true, force: true }));
      const open = opensOn(folder);
      const first = await member("Technician");
      const second = asGuest
        ? await guest(`${randomUUID()}@northside.example`)
        : await member("Technician");
      const HIDDEN = "Gearbox howls";
      const asset = await machine();
      const theirs = { assignees: [second.id], done: true, minutes: 0 };
      const shared = [
        await job(asset, { ...theirs, day: 12 }),
        await job(asset, { ...theirs, day: 9 }),
      ];
      for (const { id } of shared) await addTime(id, second.id, 40);
      const hidden = await job(asset, { day: 2, done: true, title: HIDDEN });
      const { id } = await job(asset, { assignees: [second.id] });

      let a = await open(first);
      await pull(a);
      assert.equal(
        (await online(id, a)).text,
        `${SAME_CAUSE_3} ${TOOK_40_MIN}`,
      );
      // Marked, so what is theirs can't pass for Hum's own answer to the next person.
      const MARK = "Kept by the first person.";
      const fileOf = (who: Reader) =>
        files.get(summary.summaryFileName(SERVER, who.id));
      for (const [key, text] of fileOf(a) ?? [])
        fileOf(a)?.set(key, text.replace(SAME_CAUSE_3, MARK));
      assert.equal(offline(id, a), `${MARK} ${TOOK_40_MIN}`);
      const copyOf = (who: Reader) => {
        const { held, orders } = phone(who, id);
        return summary.heldCopy(held, orders);
      };
      const copy = copyOf(a);
      assert.ok(copy);
      if (signedOut) shelf.clear(SERVER, a.id);

      const b = await open(second);
      const kept = (who: Reader) => summariesOf(who).open().read(id, copy);
      assert.equal(phone(b, id).orders.length, 0, "a store of their own");
      assert.equal(kept(b), null);
      await pull(b);
      assert.equal(offline(id, b), null);
      assert.equal(kept(b), null, "nor over the very list they were kept for");
      if (!asGuest)
        assert.equal(copyOf(b), copy, "only the person tells them apart");

      const seen = asGuest ? shared : [...shared, hidden];
      const codesOf = (list: { code?: string }[]) => list.map((f) => f.code);
      assert.deepEqual(codesOf(phone(b, id).held), codesOf(seen));
      const { fixes, text } = await online(id, b);
      assert.deepEqual(codesOf(fixes), codesOf(seen));
      const own = `The same cause was recorded on ${seen.length} of ${seen.length} work orders. ${TOOK_40_MIN}`;
      assert.equal(text, own);
      assert.equal(offline(id, b), own);

      // Everything this phone holds for the second person, as it is on disk.
      const onDisk = [
        ...readdirSync(folder)
          .filter((name) => name.includes(b.id))
          .map((name) => readFileSync(join(folder, name), "latin1")),
        ...(fileOf(b)?.values() ?? []),
      ].join();
      assert.ok(onDisk.includes((shared[0] as Job).code));
      assert.ok(!onDisk.includes(MARK));
      for (const secret of [hidden.id, hidden.code, HIDDEN])
        assert.equal(onDisk.includes(secret), !asGuest, secret);

      a = await open({ ...first, token: (await h.signIn(first.id)).token });
      assert.equal(
        offline(id, a),
        signedOut ? null : `${MARK} ${TOOK_40_MIN}`,
        signedOut ? "gone for them too" : "their file was there all along",
      );
      await online(id, a);
      assert.equal(offline(id, a), `${SAME_CAUSE_3} ${TOOK_40_MIN}`);
      a.device.store.close();
    });

for (const [minutes, usual, says] of [
  [[6, 6], 6, " Work usually took about 6 min."],
  [[1, 2], undefined, ""],
] as const)
  it(`says ${usual ? "about 6 min" : "no usual time"} for work of ${minutes.join(" and ")} minutes`, async () => {
    const asset = await machine();
    await job(asset, { day: 12, done: true, minutes: minutes[0] });
    await job(asset, { day: 9, done: true, minutes: minutes[1] });
    const { id } = await job(asset);
    if (!usual) show = ["same_cause"];
    await pull();
    const { text } = await online(id);
    assert.equal(
      text,
      `The same cause was recorded on 2 of 2 work orders.${says}`,
    );
    assert.equal(offline(id), text);
    assert.equal(JSON.parse(received.at(-1) ?? "").data.usual_minutes, usual);
  });

for (const [role, seesMoney] of [
  ["Technician", false],
  ["Manager", true],
] as const)
  it(`never sends or repeats money someone typed, for a ${role}`, async () => {
    assert.equal(can(role, "seeLabourCost"), seesMoney);
    const who = seesMoney ? await member(role) : tech;
    const typed = {
      title: "Belt slips, last one was 4,180 EUR",
      cause: "Worn belt, 4,180 EUR to replace",
      remedy: "Belt replaced at 57.50 an hour",
      used: parts("Belt at 4,180 EUR"),
    };
    const { id } = await history(typed);
    show = ["same_cause", "same_part"];
    await pull(who);
    received.length = 0;
    const { fixes, text } = await online(id, who);
    assert.equal(text, `${SAME_CAUSE_3} ${SAME_PART_3}`);
    assert.equal(offline(id, who), `${SAME_CAUSE_3} ${SAME_PART_3}`);
    assert.deepEqual(received, [
      '{"feature":"similar_fixes","data":{"work_orders":3,"same_cause":3,"same_remedy":3,"same_part":3,"same_asset":3,"usual_minutes":40}}',
    ]);
    for (const list of [fixes, phone(who, id).held])
      for (const fix of list)
        assert.deepEqual(
          [fix.problem, fix.cause, fix.remedy, fix.parts],
          [
            typed.title,
            typed.cause,
            typed.remedy,
            [{ name: "Belt at 4,180 EUR", quantity: 1 }],
          ],
        );
  });

it("shows none while the provider is down", async () => {
  await correct(earlier[2] as Job, "remedy", picked("Pulley tightened"));
  await pull();
  aiStatus = 503;
  const { fixes, states } = await online();
  aiStatus = 200;
  assert.deepEqual(states, ["writing", null]);
  assert.equal(fixes.length, 3);
  assert.equal(offline(), null);
});

it("forgets them once Hum was restored", async () => {
  await online();
  assert.equal(offline(), `${SAME_CAUSE_2} ${TOOK_40_MIN}`);
  await h.pool.query("UPDATE sync_epoch SET id = gen_random_uuid()");
  await pull();
  assert.equal(offline(), null);
  await online();
  assert.equal(
    offline(),
    `${SAME_CAUSE_2} ${TOOK_40_MIN}`,
    "and keeps the restored Hum's own",
  );
});

interface SignedInProps {
  profile: { view: SessionView };
  token: string;
  onLost: (error: unknown) => Promise<void>;
}

interface SignInProps {
  state: { kind: string; profile?: { ended: string | null } };
  onSignedIn: (server: string, answer: unknown) => Promise<void>;
}

/**
 * The shipped App on one phone, over what its disk keeps. Its signed-in screen
 * is the phone's own sync, and what it forgets besides the lines is left out.
 */
function appOn(folder: string) {
  const secure = new Map<string, string>();
  let profile: string | null = null;
  const storage = phoneStorage(
    {
      get: async (key: string) => secure.get(key) ?? null,
      set: async (key: string, value: string) => void secure.set(key, value),
      delete: async (key: string) => void secure.delete(key),
    },
    {
      get: () => profile,
      set: (text: string) => {
        profile = text;
      },
    },
  );
  const screen: {
    signedIn?: SignedInProps | undefined;
    signIn?: SignInProps | undefined;
  } = {};
  const nothing = { clear: () => {}, forgetList: () => {} };
  const within = ({ children }: { children: unknown }) => children;
  const start = () => {
    shelf = openShelf();
    return mount(
      {
        platform: "ios",
        fontScale: 1,
        width: 320,
        sync: { kind: "synced", ago: "just-now" },
        mayBeEmpty: true,
      },
      "../App.tsx",
      "App",
      {
        ...signInStates,
        ...sessionLoss,
        ...storage,
        loadSaved: storage.load,
        newProfile,
        authApi: (server: string) => authApi(server, options),
        phoneSummaries: shelf,
        phonePeople: nothing,
        phoneCompliance: nothing,
        phoneWeekPms: nothing,
        phoneFirstWeek: nothing,
        phoneApprovals: nothing,
        clearPushAccess: async () => {},
        // The sync alone finds the session gone here.
        observeSession: () => ({ wake: () => {}, stop: () => {} }),
        credentialFetch: () => options.fetch,
        devBuild: false,
        openPhoneStore: () => ({ close: () => {} }),
        pendingOf: () => 0,
        humCloudUrl: SERVER,
        deviceId: storage.deviceId,
        Platform: { OS: "ios" },
        useFonts: () => [true, null],
        useHumAppearance: () => ({ scheme: "light", colors: {} }),
        Geist_400Regular: "",
        Geist_500Medium: "",
        Geist_600SemiBold: "",
        Geist_700Bold: "",
        GestureHandlerRootView: "View",
        SafeAreaProvider: within,
        ShellProvider: within,
        StatusBar: () => null,
        CheckingSignIn: () => null,
        SignInScreen: (props: SignInProps) => {
          screen.signIn = props;
          return null;
        },
        SignedIn: (props: SignedInProps) => {
          screen.signedIn = props;
          return null;
        },
      },
    );
  };
  let view = start();
  /** Draws until App shows the screen a test needs. */
  async function shows<K extends keyof typeof screen>(name: K) {
    for (let i = 0; i < 100; i++) {
      delete screen.signIn;
      delete screen.signedIn;
      view.show(() => ({}));
      const props = screen[name];
      if (props) return props as NonNullable<(typeof screen)[K]>;
      await new Promise((done) => setTimeout(done, 5));
    }
    return assert.fail(`App never showed ${name}`);
  }
  const openStore = (id: string) =>
    DeviceStore.open(
      nodeSqliteDriver(join(folder, storeFileName(SERVER, id))),
      () => true,
    );
  return {
    async signIn(answer: { kind: string; value: { session: SessionView } }) {
      assert.equal(answer.kind, "ok");
      await (await shows("signIn")).onSignedIn(SERVER, answer.value);
    },
    signedOut: () => shows("signIn"),
    openStore,
    /** Stops the app and opens it again. */
    restart(who: Reader) {
      who.device.store.close();
      view.unmount();
      view.unmount();
      view = start();
      who.device.store = openStore(who.id);
    },
    /** One sync as `SignedIn` runs it: done, or the session was lost and App has settled why. */
    async sync(who: Reader): Promise<"synced" | "lost"> {
      const { profile, token, onLost } = await shows("signedIn");
      who.token = token;
      const syncIdentity = profile.view.sync_identity;
      assert.ok(syncIdentity);
      return new Promise((done, failed) => {
        const transport = httpTransport({
          baseUrl: SERVER,
          token: () => token,
          fetch: options.fetch,
          syncIdentity,
        });
        const lane = syncLane({
          syncIdentity,
          store: who.device.store,
          transport: summary.onCursorRefused(transport, () =>
            shelf.clear(SERVER, who.id),
          ),
          linkUp: true,
          active: true,
          onStatus: ({ failureId }: { failureId: number | null }) => {
            if (failureId !== null) failed(new Error("the sync failed"));
          },
          onSynced: () => {
            lane.retire();
            done("synced");
          },
          onLost: (error: unknown) =>
            onLost(error).then(() => done("lost"), failed),
        });
        lane.sync();
      });
    },
  };
}

/** A new Hum with this one's export restored into it, as an owner would. */
async function restoreElsewhere(t: TestContext, path: string) {
  humHere.migrations = migrationFiles();
  const check = await exported(h.appPool, h.admin, path);
  const target = await restoreDatabase();
  t.after(() => target.close());
  const client = await target.owner.connect();
  try {
    const result = await loadRestore({
      client,
      check,
      admin: { personId: h.admin, passwordHash: await hashPassword(PASSWORD) },
      restoreId: randomUUID(),
    });
    assert.ok(result.ok, JSON.stringify(result));
  } finally {
    client.release(true);
  }
  return target.app;
}

it("keeps them through a restart, and none from before once an export is restored at the same address (#1508)", async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "hum-phone-1508-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const { id: order } = await history();
  const { id } = await member("Technician");
  const { rows } = await h.pool.query(
    "SELECT email FROM login WHERE person_id = $1",
    [id],
  );
  const device_id = randomUUID();
  const phoneApp = appOn(folder);
  await phoneApp.signIn(
    await authApi(SERVER, options).signIn({
      email: rows[0].email,
      password: PASSWORD,
      client: "phone",
      device_id,
    }),
  );
  const store = phoneApp.openStore(id);
  // Its syncs go through App's lane, not an engine of its own.
  const who: Reader = {
    ...tech,
    id,
    device: { ...tech.device, store },
  };
  t.after(() => who.device.store.close());
  const LINES = `${SAME_CAUSE_3} ${TOOK_40_MIN}`;
  const onDisk = () =>
    JSON.stringify([...(files.get(summary.summaryFileName(SERVER, id)) ?? [])]);

  assert.equal(await phoneApp.sync(who), "synced");
  const { fixes, text } = await online(order, who);
  assert.equal(text, LINES);
  phoneApp.restart(who);
  assert.equal(offline(order, who), LINES, "an ordinary restart keeps them");

  const restored = await restoreElsewhere(t, join(folder, "export.zip"));
  const original = app;
  t.after(() => {
    app = original;
  });
  // The old Hum answers once more, and the answer is still on its way. The
  // sheet's own wait never ends, so only what it may keep can stop it.
  let deliver = () => {};
  delivery = new Promise((done) => {
    deliver = done;
  });
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const late = follow(who, order, fixes);
  t.mock.timers.reset();
  delivery = undefined;

  app = humOn(restored);
  const asked = received.length;
  const untouched = () => assert.equal(received.length, asked, "no AI call");
  assert.equal(await phoneApp.sync(who), "lost");
  const { state } = await phoneApp.signedOut();
  assert.equal(state.kind, "session-ended");
  assert.equal(state.profile?.ended, "restored");
  assert.doesNotMatch(onDisk(), /same cause/);
  assert.equal(offline(order, who), null);
  const { signal } = new AbortController();
  const refused = await summary
    .summaryApi(SERVER, who.token, options)
    .write(order, signal);
  assert.notEqual(refused.kind, "ok", "the old session has none written");
  untouched();

  // The same person, on the same phone, by the link their Admin gives them.
  const issued = await services(restored).people.issueLink(h.admin, id);
  assert.ok("link" in issued);
  const { token, ...session } = (await post(
    `/api/links/${issued.link.token}`,
    "",
    { password: PASSWORD, client: "phone", device_id },
  )) as SessionView & { token: string };
  await phoneApp.signIn({
    kind: "ok",
    value: { session, token } as { session: SessionView },
  });
  assert.equal(await phoneApp.sync(who), "synced");
  assert.equal(offline(order, who), null);
  deliver();
  assert.equal((await late).text, LINES, "the old answer landed");
  assert.equal(offline(order, who), null);
  phoneApp.restart(who);
  assert.equal(offline(order, who), null, "nor after a restart with no signal");
  assert.doesNotMatch(onDisk(), /same cause/);
  const unwritten = await summary
    .summaryApi(SERVER, who.token, options)
    .read(order, signal);
  assert.deepEqual(unwritten, {
    kind: "ok",
    value: { ai_on: true, ready: true, summary: null },
  });
  untouched();

  assert.equal((await online(order, who)).text, LINES);
  assert.equal(received.length, asked + 1, "written again once they ask");
  assert.equal(offline(order, who), LINES);
});

/** A work order with one before it, which is no pattern. */
let lone = "";

it("keeps them when another work order has too little to go on, and sends nothing for it", async () => {
  const press = await machine();
  await job(press, { day: 2, done: true });
  lone = (await job(press)).id;
  await pull();
  await online();
  const asked = received.length;
  const { fixes, states } = await online(lone);
  assert.deepEqual(
    fixes.map(({ cause, worked_ms }) => [cause, worked_ms]),
    [["Worn belt", 40 * 60_000]],
  );
  assert.deepEqual(states, [null]);
  assert.equal(received.length, asked);
  assert.equal(offline(), `${SAME_CAUSE_2} ${TOOK_40_MIN}`);
});

it("shows and keeps none once AI is off, and asks it nothing", async () => {
  await online();
  assert.equal(offline(), `${SAME_CAUSE_2} ${TOOK_40_MIN}`);
  await setAi("off");
  const asked = received.length;
  assert.deepEqual((await online(lone)).states, [null]);
  assert.equal(offline(), null);
  const { fixes, states } = await online();
  assert.deepEqual(states, [null]);
  assert.equal(fixes.length, 3);
  assert.equal(received.length, asked);
  assert.equal(offline(), null);
});

describe("when some of the list has the open job's problem (#1695)", () => {
  const LEAKING = JSON.stringify({ key: "leaking", text: "Leaking" });
  const PART_2 = "The same part was used on 2 of 2 work orders.";
  const PART_3 = "The same part was used on 3 of 3 work orders.";
  let mine = "";
  let list: Job[] = [];
  /** The two newest match, so a change of problem leaves the list as it is. */
  beforeEach(async () => {
    show = ["same_part"];
    await setAi("local");
    const made = await history();
    mine = made.id;
    list = made.done;
    await act(async (tx) => {
      await createRecord(tx, "work_order_closeout", {
        id: mine,
        site_id: site,
        problem: LEAKING,
      });
      await stamp(tx, "work_order_closeout", mine);
    });
    for (const done of list.slice(0, 2))
      await correct(done, "problem", LEAKING);
    await pull();
  });
  const here = { id: "", code: "" };

  it("keeps lines counted as Hum counted them, until the problem changes", async () => {
    assert.equal((await online(mine)).text, PART_2);
    assert.equal(offline(mine), PART_2);
    const { held } = phone(tech, mine);
    await correct({ ...here, id: mine }, "problem", null);
    await pull();
    assert.deepEqual(
      phone(tech, mine).held.map(({ id }: Job) => id),
      held.map(({ id }: Job) => id),
    );
    assert.equal(offline(mine), null, "2 of 2 is no longer what Hum says");
    assert.equal((await online(mine)).text, PART_3);
    assert.equal(offline(mine), PART_3);
  });

  it("forgets the lines once one matching job is left", async () => {
    assert.equal((await online(mine)).text, PART_2);
    await correct(list[1] as Job, "problem", null);
    await pull();
    assert.equal(offline(mine), null);
    assert.equal((await online(mine)).text, null);
    assert.equal(offline(mine), null);
  });

  it("keeps nothing counted over other jobs than the phone would count", async () => {
    await correct({ ...here, id: mine }, "problem", null);
    assert.equal((await online(mine)).text, PART_3, "the phone hasn't pulled");
    assert.equal(offline(mine), null);
    await pull();
    assert.equal((await online(mine)).text, PART_3);
    assert.equal(offline(mine), PART_3);
  });
});
