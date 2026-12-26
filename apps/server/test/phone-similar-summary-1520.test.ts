import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import type { SimilarFix } from "@hum/session";
import { createAiGateway, parseAiConfig } from "../src/ai.ts";
import { createApp } from "../src/app.ts";
import { createSimilarFixSummaries } from "../src/similar-fixes-summary.ts";
import {
  type Device,
  noonZone,
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

// The phone's own calls, store and kept AI lines against a real Hum whose AI
// is a loopback stub (#1520).

// The compiler doesn't follow this path: phone code has its own settings.
const phoneSource = "../../mobile/src/work-orders";
const fixesModel = await import(`${phoneSource}/similar-fixes.ts`);
const summary = await import(`${phoneSource}/similar-summary.ts`);
const phoneStore = await import(`${phoneSource}/store.ts`);

const SERVER = "https://hum.example.test";
/** The older work order's cause and remedy: the one the tests correct. */
const CHOICE = { fix: 1, cause: true, remedy: true, part: null };
const REPLACED =
  "Cause (2 of 2): Worn belt. Remedy (2 of 2): Belt replaced. Usual time: 40 min.";
const RETENSIONED =
  "Cause (2 of 2): Worn belt. Remedy (1 of 2): Belt retensioned. Usual time: 40 min.";
const TRIMMED =
  "Cause (2 of 2): Worn belt. Remedy (1 of 2): Belt trimmed. Usual time: 40 min.";

let h: SyncHarness;
let stub: Server;
let app: ReturnType<typeof createApp>;
let aiStatus = 200;
const received: string[] = [];
let site = "";
let me = "";
let open = "";
let older = "";
/** On another asset, where earlier work records only safety steps. */
let guarded = "";
let token = "";
let device: Device;
const files = new Map<string, Map<string, string>>();
const shelf = summary.summaryShelf((name: string) => {
  const data = files.get(name) ?? new Map<string, string>();
  files.set(name, data);
  return {
    getItemSync: (key: string) => data.get(key) ?? null,
    setItemSync: (key: string, value: string) => void data.set(key, value),
    clearSync: () => data.clear(),
  };
});

/** Rows in a state their own rules would take many steps to reach. */
const act = <T>(work: Parameters<typeof withActor<T>>[2]) =>
  withActor(h.pool, h.admin, async (tx) => {
    await tx.client.query("SET LOCAL session_replication_role = replica");
    return work(tx);
  });

/** Another person corrects the older close-out; phones pull it like any change. */
const correct = (remedy: string) =>
  act((tx) =>
    tx.client.query(
      `UPDATE work_order_closeout SET remedy = $2, version = version + 1,
         sync_seq = DEFAULT, sync_txid = DEFAULT WHERE id = $1`,
      [older, JSON.stringify({ key: "other", text: remedy })],
    ),
  );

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

before(async () => {
  stub = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
    });
    req.on("end", () => {
      received.push(body);
      res.writeHead(aiStatus, { "content-type": "application/json" });
      res.end(JSON.stringify(CHOICE));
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
  const { relay: _, ...all } = services(h.appPool);
  app = createApp({
    checkDatabase: async () => ({ version: "test" }),
    services: {
      ...all,
      similarFixSummaries: createSimilarFixSummaries({
        pool: h.appPool,
        gateway: createAiGateway({ pool: h.appPool, config }),
        similarFixes: all.workOrders.similarFixes,
      }),
    },
  });
  me = await h.person("Sample Technician");
  site = (
    await h.createSite("Lakeside Plant", [me], ["Technician"], noonZone())
  ).id;
  await act(async (tx) => {
    const { id: line } = await createRecord(tx, "location", {
      site_id: site,
      name: "Line 3",
      code: "L-3",
    });
    const { id: asset } = await createRecord(tx, "asset", {
      site_id: site,
      name: "Conveyor",
      code: "C-14",
      location_id: line,
    });
    const { id: press } = await createRecord(tx, "asset", {
      site_id: site,
      name: "Press",
      code: "P-02",
      location_id: line,
    });
    const job = async (
      code: string,
      day: number,
      status: string,
      on = asset,
      notes = { cause: "Worn belt", remedy: "Belt replaced", parts: ["Belt"] },
    ) => {
      const at = new Date(Date.UTC(2026, 7, day, 10));
      const { id } = await createRecord(tx, "work_order", {
        site_id: site,
        asset_id: on,
        location_id: line,
        code,
        title: "Belt slips",
        work_type: "breakdown",
        urgency: "normal",
        priority: 3,
        status,
        status_since: at,
        target_from: at,
        finish_by: at,
      });
      if (status === "closed") {
        await createRecord(tx, "work_order_closeout", {
          id,
          site_id: site,
          cause: JSON.stringify({ key: "other", text: notes.cause }),
          remedy: JSON.stringify({ key: "other", text: notes.remedy }),
          parts_used: JSON.stringify(
            notes.parts.map((name) => ({ name, quantity: 1 })),
          ),
        });
        await createRecord(tx, "work_order_time", {
          site_id: site,
          work_order_id: id,
          person_id: me,
          kind: "manual",
          started_at: at,
          ended_at: new Date(at.getTime() + 40 * 60_000),
        });
      }
      return id;
    };
    open = await job("WO-9001", 20, "in_progress");
    older = await job("WO-9002", 2, "closed");
    await job("WO-9003", 9, "closed");
    guarded = await job("WO-9101", 20, "in_progress", press);
    await job("WO-9102", 2, "closed", press, {
      cause: "Lockout skipped",
      remedy: "Wear safety gloves",
      parts: [],
    });
    for (const table of [
      "work_order",
      "work_order_closeout",
      "work_order_time",
    ])
      await tx.client.query(`UPDATE ${table} SET created_by = $1`, [h.admin]);
  });
  await setAi("local");
  device = await h.device(me, "summary-phone", (transport) =>
    summary.onCursorRefused(transport, () => shelf.clear(SERVER, me)),
  );
  token = device.token;
});
after(async () => {
  stub.close();
  stub.closeAllConnections();
  await h.close();
});

/** What the phone's screen reads: its own store, as `SignedIn` hands it over. */
function phone(id = open) {
  const { store } = device;
  const { orders, pending, holds } = phoneStore.workOrdersOf(
    store,
    site,
    { id: me, roles: ["Technician"] },
    [],
  );
  const data = {
    orders,
    guest: false,
    personId: me,
    may: () => true,
    closeOut: { shown: (id: string) => phoneStore.closeOutShown(store, id) },
    timeSheetOf: (id: string, now: string) =>
      phoneStore.timeSheetOf(store, id, holds, now),
    similar: { completions: () => fixesModel.completionDates(store, pending) },
  };
  const order = orders.find((w: { id: string }) => w.id === id);
  const held: SimilarFix[] = fixesModel.heldFixes(
    data,
    order,
    new Date().toISOString(),
  );
  return { orders, held };
}

const summaries = {
  open: () =>
    shelf.open({
      server: SERVER,
      personId: me,
      siteId: site,
      access: "false/Technician",
    }),
  get api() {
    return summary.summaryApi(SERVER, token, options);
  },
};
const options = {
  fetch: async (url: string, init: RequestInit) => app.request(url, init),
};

/** Opens the list online, and answers with every state the lines went through. */
async function online(id = open) {
  const answer = await fixesModel.similarReader(
    SERVER,
    token,
    options,
  )(id, new AbortController().signal);
  assert.equal(answer.kind, "ok");
  const fixes: SimilarFix[] = answer.value;
  const states: unknown[] = [];
  await new Promise<void>((done) =>
    summary.followSummary({
      summaries,
      id,
      list: JSON.stringify(fixes),
      noted: true,
      copy: () => {
        const { held, orders } = phone(id);
        return summary.holdsSame(held, fixes)
          ? summary.heldCopy(held, orders)
          : null;
      },
      show: (shown: unknown) => {
        states.push(shown);
        if (shown !== "writing") done();
      },
    }),
  );
  return { fixes, states };
}

function offline() {
  const { held, orders } = phone();
  return {
    codes: held.map(({ code }) => code),
    text:
      summaries.open().read(open, summary.heldCopy(held, orders))?.text ?? null,
  };
}
const CODES = ["WO-9003", "WO-9002"];
const auditRows = async () =>
  (await h.pool.query("SELECT count(*)::int AS n FROM audit_entry")).rows[0].n;

it("shows Hum's lines, writes them once, and keeps them for no signal", async () => {
  await device.engine.pull();
  assert.deepEqual(offline(), { codes: CODES, text: null });
  const audited = await auditRows();
  const first = await online();
  assert.deepEqual(
    first.fixes.map(({ code }) => code),
    CODES,
  );
  assert.equal(first.states[0], "writing");
  assert.equal((first.states[1] as { text: string }).text, REPLACED);
  const again = await online();
  assert.equal(again.states.length, 1, "already written: no bars");
  assert.equal(received.length, 1);
  assert.deepEqual(offline(), { codes: CODES, text: REPLACED });
  assert.equal(await auditRows(), audited, "it changes no record");
});

it("hides kept lines once a source changes, and takes the new ones", async () => {
  await correct("Belt retensioned");
  // The phone hasn't synced the change: Hum's lines aren't about its copy.
  const { states } = await online();
  assert.equal((states.at(-1) as { text: string }).text, RETENSIONED);
  await device.engine.pull();
  assert.deepEqual(offline(), { codes: CODES, text: null });
  await online();
  assert.equal(offline().text, RETENSIONED);
});

it("shows none while the provider is down", async () => {
  await correct("Belt trimmed");
  await device.engine.pull();
  aiStatus = 503;
  const { fixes, states } = await online();
  aiStatus = 200;
  assert.deepEqual(states, ["writing", null]);
  assert.equal(fixes.length, 2);
  assert.deepEqual(offline(), { codes: CODES, text: null });
});

it("forgets them once Hum was restored", async () => {
  await online();
  assert.equal(offline().text, TRIMMED);
  await h.pool.query("UPDATE sync_epoch SET id = gen_random_uuid()");
  await device.engine.pull();
  assert.deepEqual(offline(), { codes: CODES, text: null });
  await online();
  assert.equal(offline().text, TRIMMED, "and keeps the restored Hum's own");
});

it("keeps them when another work order has only safety steps, which it never sends", async () => {
  await online();
  assert.deepEqual(offline(), { codes: CODES, text: TRIMMED });
  const asked = received.length;
  const { fixes, states } = await online(guarded);
  assert.deepEqual(
    fixes.map(({ code, cause, remedy }) => [code, cause, remedy]),
    [["WO-9102", "Lockout skipped", "Wear safety gloves"]],
  );
  assert.deepEqual(states, [null]);
  assert.equal(received.length, asked);
  assert.deepEqual(offline(), { codes: CODES, text: TRIMMED });
});

it("shows and keeps none once AI is off, and asks it nothing", async () => {
  await online();
  assert.deepEqual(offline(), { codes: CODES, text: TRIMMED });
  await setAi("off");
  const asked = received.length;
  assert.deepEqual((await online(guarded)).states, [null]);
  assert.deepEqual(offline(), { codes: CODES, text: null });
  const { fixes, states } = await online();
  assert.deepEqual(states, [null]);
  assert.equal(fixes.length, 2);
  assert.equal(received.length, asked);
  assert.deepEqual(offline(), { codes: CODES, text: null });
});
