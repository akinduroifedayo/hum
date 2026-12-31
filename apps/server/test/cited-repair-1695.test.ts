import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import { parseSimilarFixSummary, type Role } from "@hum/session";
import type { AiGateway } from "../src/ai.ts";
import { createApp } from "../src/app.ts";
import { createDocumentPages, type PagesOf } from "../src/document-pages.ts";
import { createSimilarFixSummaries } from "../src/similar-fixes-summary.ts";
import { pdfOf } from "./pdfs.ts";
import {
  PASSWORD,
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

const SEAL = { name: "Shaft seal", quantity: 1 };
const UNWRITTEN = { ai_on: true, ready: true, summary: null };
const PAGES = [
  "Overview\nShaft seal ........ 3",
  "Lubrication",
  "Replacing the shaft seal\nPress the new shaft seal home.",
];

let h: SyncHarness;
let app: ReturnType<typeof createApp>;
let site = "";
let line = "";
let type = "";
let pump = "";
let twin = "";
let open = "";
let newer = "";
let older = "";
let codes = 0;
const people = new Map<string, { id: string; token: string }>();
const sent: Record<string, unknown>[] = [];
let ready = true;
let answer: () => Promise<{ status: number; body: unknown }>;
let pagesOf: PagesOf;
const shows =
  (...show: string[]) =>
  async () => ({ status: 200, body: { show } });

async function direct(sql: string, values: unknown[] = []) {
  const client = await h.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL session_replication_role = replica");
    await client.query("SELECT set_config('hum.actor', $1, true)", [h.admin]);
    await client.query(sql, values);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function job(
  day: number,
  {
    status = "closed",
    asset = pump,
    cause = null as string | null,
    remedy = "Replaced",
    parts = [SEAL],
    assignees = [] as string[],
  } = {},
) {
  const id = randomUUID();
  const at = `2026-08-${String(day).padStart(2, "0")}T10:00:00.000Z`;
  await direct(
    `INSERT INTO work_order (id, site_id, code, asset_id, location_id, title, work_type,
       status, status_since, urgency, priority, target_from, finish_by, assignee_ids, created_by)
     VALUES ($1, $2, $3, $4, $5, 'Pump leaks', 'breakdown', $6, $7, 'normal', 3, $7, $7, $8, $9)`,
    [
      id,
      site,
      `WO-${7000 + ++codes}`,
      asset,
      line,
      status,
      at,
      JSON.stringify(assignees),
      h.admin,
    ],
  );
  const pick = (text: string | null) =>
    text === null ? null : JSON.stringify({ key: "other", text });
  if (status === "closed")
    await direct(
      `INSERT INTO work_order_closeout (id, site_id, cause, remedy, parts_used) VALUES ($1, $2, $3, $4, $5)`,
      [id, site, pick(cause), pick(remedy), JSON.stringify(parts)],
    );
  return id;
}

const call = (method: string, path: string, body?: unknown, who = "Planner") =>
  app.request(path, {
    method,
    headers: {
      ...h.bearer(people.get(who)?.token ?? ""),
      "content-type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

/** A verified PDF on `owner`, or a new version of one, through Hum's own upload. */
async function manual(
  pages: readonly string[],
  {
    title = "Pump service manual",
    owner = { kind: "asset", id: pump },
    of = "",
    by = "Planner",
  } = {},
) {
  const bytes = Buffer.from(await pdfOf(pages));
  const sha = createHash("sha256").update(bytes).digest();
  const file = {
    version_id: randomUUID(),
    file_name: "manual.pdf",
    mime_type: "application/pdf",
    byte_size: bytes.length,
    part_size: 1024 * 1024,
    part_count: 1,
    digest: createHash("sha256").update(sha).digest("hex"),
  };
  const made = of
    ? await call("POST", `/api/documents/${of}/versions`, file, by)
    : await call("POST", "/api/documents", { owner, title, file }, by);
  const { document_id, version_id } = (await made.json()) as Record<
    string,
    string
  >;
  assert.equal(made.status, 201);
  const put = await app.request(
    `/api/document-versions/${version_id}/parts/0`,
    {
      method: "PUT",
      headers: {
        ...h.bearer(people.get(by)?.token ?? ""),
        "content-type": "application/octet-stream",
        "x-hum-part-sha256": sha.toString("hex"),
      },
      body: bytes,
    },
  );
  assert.ok(put.ok, await put.text());
  return { document_id: String(document_id), version_id: String(version_id) };
}

const summaryAt = (id: string) =>
  `/api/work-orders/${id}/similar-fixes/summary`;
async function ask(method: "GET" | "POST", who = "Technician", id = open) {
  const res = await call(method, summaryAt(id), undefined, who);
  const raw = await res.text();
  assert.equal(res.status, 200, raw);
  return { raw, ...parseSimilarFixSummary(JSON.parse(raw)) };
}
const write = (who?: string) => ask("POST", who);
const read = (who?: string) => ask("GET", who);
const pageIn = ({ summary }: Awaited<ReturnType<typeof ask>>) =>
  summary?.claims.find(({ about }) => about === "same_part")?.manual_page;
const listed = async (who = "Technician") =>
  (
    await call("GET", `/api/work-orders/${open}/similar-fixes`, undefined, who)
  ).json();

function freshApp() {
  const { relay: _, ...all } = services(h.appPool);
  const gateway = {
    ready: async () => ready,
    send: async (_site: string, _feature: string, input: object) => {
      sent.push({ ...input });
      return { sent: true, ...(await answer()) };
    },
  } as unknown as AiGateway;
  app = createApp({
    checkDatabase: async () => ({ version: "test" }),
    services: {
      ...all,
      similarFixSummaries: createSimilarFixSummaries({
        pool: h.appPool,
        gateway,
        similarFixes: all.workOrders.similarFixes,
        workOrderDocuments: all.documents.forWorkOrder,
        pagesOf: (version) => pagesOf(version),
        waitMs: 1_000,
      }),
    },
  });
}

before(async () => {
  h = await startSyncHarness();
  for (const who of ["Technician", "Planner"]) {
    const id = await h.person(`Sample ${who}`);
    people.set(who, { id, token: (await h.signIn(id)).token });
  }
  people.set("Admin", { id: h.admin, token: (await h.signIn(h.admin)).token });
  const id = (who: string) => people.get(who)?.id ?? "";
  site = (
    await h.createSite("Lakeside Plant", [id("Technician")], ["Technician"])
  ).id;
  await withActor(h.pool, h.admin, async (tx) => {
    await createRecord(tx, "site_member", {
      site_id: site,
      person_id: id("Planner"),
      roles: ["Planner"] satisfies Role[],
    });
    type =
      (
        await tx.client.query<{ id: string }>(
          "SELECT id FROM asset_type WHERE deleted_at IS NULL ORDER BY name LIMIT 1",
        )
      ).rows[0]?.id ?? "";
    line = (
      await createRecord(tx, "location", { site_id: site, name: "Line 3" })
    ).id;
    const asset = async (name: string) =>
      (
        await createRecord(tx, "asset", {
          site_id: site,
          name,
          location_id: line,
          asset_type_id: type,
        })
      ).id;
    pump = await asset("Pump P-14");
    twin = await asset("Pump P-09");
  });
});
after(() => h.close());
beforeEach(async () => {
  await direct("DELETE FROM work_order_closeout");
  await direct("DELETE FROM work_order");
  await direct("UPDATE document SET deleted_at = now()");
  sent.length = 0;
  ready = true;
  answer = shows("same_part", "same_remedy");
  pagesOf = createDocumentPages({ pool: h.appPool });
  freshApp();
  open = await job(20, { status: "in_progress" });
  newer = await job(9);
  older = await job(2);
});

describe("what a sentence rests on", () => {
  it("links the work orders it was counted from and the page that names the part", async () => {
    const other = await job(12, { remedy: "Cleaned", parts: [] });
    const { document_id, version_id } = await manual(PAGES);
    const was = await listed();
    const written = await write();
    assert.deepEqual(written.summary?.claims, [
      {
        about: "same_part",
        text: "The same part was used on 2 of 3 work orders.",
        work_order_ids: [newer, older],
        manual_page: {
          document_id,
          version_id,
          title: "Pump service manual",
          number: 1,
          page: 3,
        },
      },
      {
        about: "same_remedy",
        text: "The same remedy was recorded on 2 of 3 work orders.",
        work_order_ids: [newer, older],
        manual_page: null,
      },
    ]);
    assert.ok(written.summary?.fixes.some(({ id }) => id === other));
    assert.equal((await read()).raw, written.raw);
    assert.deepEqual(await listed(), was);
    // Counts alone, as before: no manual, page or typed word leaves Hum.
    assert.deepEqual(sent, [
      { work_orders: 3, same_remedy: 2, same_part: 2, same_asset: 3 },
    ]);
    // The lines quote neither the part nor the manual.
    assert.doesNotMatch(written.summary?.text ?? "", /seal|manual/i);
  });

  it("never backs a recorded cause with a page, as if it were established", async () => {
    await direct("UPDATE work_order_closeout SET cause = $1", [
      JSON.stringify({ key: "other", text: "Dry running" }),
    ]);
    await manual(["Dry running ruins a seal. Dry running voids the warranty."]);
    answer = shows("same_cause");
    const { summary } = await write();
    assert.deepEqual(
      summary?.claims.map(({ about, manual_page }) => [about, manual_page]),
      [["same_cause", null]],
    );
  });

  it("backs a remedy only when the page has all its words", async () => {
    await direct(
      "UPDATE work_order_closeout SET parts_used = '[]', remedy = $1",
      [JSON.stringify({ key: "other", text: "Replaced both seals" })],
    );
    await manual([
      "Replaced parts are scrap.",
      "Once you have replaced both seals, prime it.",
    ]);
    answer = shows("same_remedy");
    assert.equal((await write()).summary?.claims[0]?.manual_page?.page, 2);
  });

  for (const [what, pages] of [
    ["names another part", ["Fit the gasket."]],
    ["has only a near spelling", ["Fit the shaft seels."]],
    ["lists the part in its contents alone", ["Shaft seal ........ 3"]],
  ] as const)
    it(`cites no page when the manual ${what}`, async () => {
      await manual(pages);
      const written = await write();
      assert.equal(written.summary?.claims.length, 2);
      assert.equal(pageIn(written), null);
      assert.doesNotMatch(written.raw, /service manual/);
    });

  it("uses the asset type's manual too, and no other asset's", async () => {
    await manual(PAGES, {
      title: "Twin's own",
      owner: { kind: "asset", id: twin },
    });
    assert.equal(pageIn(await write()), null);
    freshApp();
    await manual(PAGES, {
      title: "Every pump",
      owner: { kind: "asset_type", id: type },
      by: "Admin",
    });
    assert.equal(pageIn(await write())?.title, "Every pump");
  });

  it("gives a guest who may read the work, and not its documents, no manual", async () => {
    await manual(PAGES);
    const invited = (await (
      await call("POST", `/api/sites/${site}/guests`, {
        name: "Kai Brandt",
        email: "kai.brandt@northside.example",
        ends_on: "2099-12-31",
      })
    ).json()) as { guest: { id: string }; link: { token: string } };
    const { token } = (await (
      await call("POST", `/api/links/${invited.link.token}`, {
        password: PASSWORD,
        client: "phone",
        device_id: randomUUID(),
      })
    ).json()) as { token: string };
    people.set("Guest", { id: invited.guest.id, token });
    await direct("UPDATE work_order SET assignee_ids = $1", [
      JSON.stringify([invited.guest.id]),
    ]);
    assert.equal(pageIn(await write())?.page, 3);
    const guest = await write("Guest");
    assert.equal(guest.summary?.claims.length, 2);
    assert.equal(pageIn(guest), null);
    assert.doesNotMatch(guest.raw, /service manual/);
  });
});

describe("an AI answer that cites something itself", () => {
  for (const [what, body] of [
    ["a page", { show: ["same_part"], page: 3 }],
    ["a document", { show: ["same_part"], document_id: randomUUID() }],
    ["a job", { show: ["same_part"], work_order_ids: [randomUUID()] }],
    ["a page as a pick", { show: ["same_part", "page 3"] }],
    ["a manual as a pick", { show: ["manual_page"] }],
    ["its own claims", { claims: [{ about: "same_part", page: 3 }] }],
    ["nothing", null],
  ] as const)
    it(`is refused whole when it names ${what}, and the list stays`, async () => {
      await manual(PAGES);
      const was = await listed();
      answer = async () => ({ status: 200, body });
      const { raw } = await write();
      assert.deepEqual(JSON.parse(raw), UNWRITTEN);
      assert.deepEqual(JSON.parse((await read()).raw), UNWRITTEN);
      assert.deepEqual(await listed(), was);
    });
});

describe("a manual the reader may no longer open", () => {
  const archive = (id: string) => call("POST", `/api/documents/${id}/archive`);

  it("is gone from the next read, whole, while the lines stay", async () => {
    const { document_id, version_id } = await manual(PAGES);
    assert.ok(pageIn(await write()));
    assert.ok((await archive(document_id)).ok);
    for (const answered of [await read(), await write()]) {
      assert.equal(pageIn(answered), null);
      assert.equal(answered.summary?.claims.length, 2);
      for (const secret of [document_id, version_id, "service manual"])
        assert.ok(!answered.raw.includes(secret), secret);
    }
    assert.equal(sent.length, 1);
  });

  it("is not shown when it went while the AI wrote or the manual was read", async () => {
    for (const during of ["ai", "pages"]) {
      freshApp();
      const { document_id } = await manual(PAGES);
      const real = createDocumentPages({ pool: h.appPool });
      const gone = async () => assert.ok((await archive(document_id)).ok);
      answer = async () => {
        if (during === "ai") await gone();
        return shows("same_part")();
      };
      pagesOf = async (version) => {
        const pages = await real(version);
        if (during === "pages") await gone();
        return pages;
      };
      const written = await write();
      assert.equal(written.summary?.claims.length, 1, during);
      assert.equal(pageIn(written), null, during);
      assert.ok(!written.raw.includes(document_id), during);
    }
  });

  it("gives way to its new version, which has to name the part itself", async () => {
    const { document_id, version_id } = await manual(PAGES);
    assert.equal(pageIn(await write())?.version_id, version_id);
    await manual(["Fit the gasket."], { of: document_id });
    assert.equal(pageIn(await read()), null);
    const third = await manual(["Shaft seal"], { of: document_id });
    let page = pageIn(await read());
    // The lines don't wait for a manual added since; a later read has it.
    for (let tries = 0; !page && tries < 100; tries += 1) {
      await new Promise((done) => setTimeout(done, 100));
      page = pageIn(await read());
    }
    assert.deepEqual(
      [page?.version_id, page?.number, page?.page],
      [third.version_id, 3, 1],
    );
    assert.equal(sent.length, 1);
  });

  it("goes with the work order when the person's access to the site ends", async () => {
    await manual(PAGES);
    assert.ok(pageIn(await write()));
    const set = (value: string) =>
      direct(
        `UPDATE site_member SET deleted_at = ${value} WHERE site_id = $1 AND person_id = $2`,
        [site, people.get("Technician")?.id],
      );
    await set("now()");
    try {
      for (const method of ["GET", "POST"]) {
        const res = await call(
          method,
          summaryAt(open),
          undefined,
          "Technician",
        );
        assert.equal(res.status, 404);
        assert.doesNotMatch(await res.text(), /manual/);
      }
    } finally {
      await set("NULL");
    }
  });
});

describe("without the AI or a readable manual", () => {
  it("lists the same work with AI off, and names no manual", async () => {
    await manual(PAGES);
    await write();
    const was = await listed();
    ready = false;
    for (const { raw } of [await read(), await write()])
      assert.deepEqual(JSON.parse(raw), {
        ai_on: false,
        ready: false,
        summary: null,
      });
    assert.deepEqual(await listed(), was);
  });

  it("shows the lines without waiting for a manual that takes long", async () => {
    await manual(PAGES);
    let go = () => {};
    const gate = new Promise<void>((done) => {
      go = done;
    });
    const real = createDocumentPages({ pool: h.appPool });
    pagesOf = async (version) => {
      await gate;
      return real(version);
    };
    const started = performance.now();
    const written = await write();
    assert.ok(performance.now() - started < 2_900);
    assert.equal(written.summary?.claims.length, 2);
    assert.equal(pageIn(written), null);
    go();
    let page = null;
    for (let tries = 0; !page && tries < 100; tries += 1) {
      await new Promise((done) => setTimeout(done, 100));
      page = pageIn(await read());
    }
    assert.equal(page?.page, 3);
  });

  it("keeps the lines when the manual can't be read", async () => {
    await manual(PAGES);
    for (const problem of [
      "locked",
      "no_text",
      "unreadable",
      "too_large",
      "busy",
    ] as const) {
      freshApp();
      pagesOf = async () => ({ problem });
      const written = await write();
      assert.equal(written.summary?.claims.length, 2, problem);
      assert.equal(pageIn(written), null, problem);
    }
  });
});
