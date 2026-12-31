import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import { AI_FEATURES, parseSimilarFixSummary, type Role } from "@hum/session";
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
/** The manuals being read, and what each read gave once it ended. */
const reading = new Set<Promise<void>>();
const hasRead = new Map<string, Awaited<ReturnType<PagesOf>>>();
const waitingFor = new Map<string, () => void>();
/** Runs once each thing an answer is made from has been read, before Hum goes on. */
let afterRead: (what: "list" | "ai" | "documents") => Promise<unknown>;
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
    problem = null as string | null,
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
  if (status === "closed" || problem)
    await direct(
      `INSERT INTO work_order_closeout (id, site_id, problem, cause, remedy, parts_used) VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        id,
        site,
        problem && JSON.stringify({ key: problem, text: "Leaking" }),
        pick(cause),
        pick(status === "closed" ? remedy : null),
        JSON.stringify(status === "closed" ? parts : []),
      ],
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

/** A contractor guest, assigned to every work order there is. */
async function inviteGuest() {
  if (!people.has("Guest")) {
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
  }
  await direct("UPDATE work_order SET assignee_ids = $1", [
    JSON.stringify([people.get("Guest")?.id]),
  ]);
}

const plainAt = (id: string) => `/api/work-orders/${id}/similar-fixes/summary`;
const summaryAt = (id: string) => `${plainAt(id)}?sources=1`;
async function ask(method: "GET" | "POST", who = "Technician", id = open) {
  const res = await call(method, summaryAt(id), undefined, who);
  const raw = await res.text();
  assert.equal(res.status, 200, raw);
  const { summary, ...rest } = parseSimilarFixSummary(JSON.parse(raw));
  if (!summary) return { raw, ...rest, summary };
  const { claims, counted } = summary;
  assert.ok(claims && counted, raw);
  return { raw, ...rest, summary: { ...summary, claims, counted } };
}
const write = (who?: string) => ask("POST", who);
const read = (who?: string) => ask("GET", who);

/** Reads for the app as `pagesOf` does, and says when each read has ended. */
function observed(version: string): ReturnType<PagesOf> {
  const answered = pagesOf(version);
  const over = () => {
    reading.delete(read);
    // Hum has the answer first, and keeps it, before anyone who waits goes on.
    setImmediate(() => waitingFor.get(version)?.());
  };
  const read: Promise<void> = answered.then((gave) => {
    hasRead.set(version, gave);
    over();
  }, over);
  reading.add(read);
  return answered;
}
/** Until one manual has been read, for what has to happen after it in one answer. */
const ended = (version: string) =>
  comes(
    `the end of reading ${version}`,
    new Promise<void>((go) => {
      if (hasRead.has(version)) go();
      else waitingFor.set(version, go);
    }),
  );
/** Fails, rather than hangs, when what a test waits for never comes. */
async function comes(what: string, promise: Promise<void>) {
  let late: NodeJS.Timeout | undefined;
  await Promise.race([
    promise,
    new Promise((_, fail) => {
      late = setTimeout(() => fail(new Error(`${what} never came`)), 60_000);
    }),
  ]).finally(() => clearTimeout(late));
}
/** Until every manual Hum has begun on is read. An answer starts its reads before it leaves. */
async function manualsRead() {
  do {
    await Promise.all(reading);
    await new Promise((done) => setImmediate(done));
  } while (reading.size > 0);
}
/** An answer without its manual pages, and those pages in their order. */
function apart(answer: unknown) {
  const pages: unknown[] = [];
  const rest = JSON.stringify(answer, (key, value) => {
    if (key === "raw") return JSON.parse(value);
    if (key !== "manual_page") return value;
    pages.push(value);
    return null;
  });
  return { rest: JSON.parse(rest ?? "null"), pages };
}
/**
 * The answer once the manuals behind it are read. An answer waits only so long
 * for a manual, and a reader's process can start slower than that, so a page
 * may still be missing from the first. All else in the first has to be there
 * already, and any page it has is the very one that stays.
 */
async function onceRead<T>(answer: () => Promise<T>): Promise<T> {
  const first = apart(await answer());
  await manualsRead();
  const settled = await answer();
  const then = apart(settled);
  assert.deepEqual(first.rest, then.rest);
  for (const [at, page] of first.pages.entries())
    if (page !== null) assert.deepEqual(page, then.pages[at]);
  return settled;
}
/** That Hum has a manual's pages, so an answer without one is a choice. */
const assertRead = (version: string) =>
  assert.ok("pages" in (hasRead.get(version) ?? {}), "the manual was not read");
const pageIn = ({ summary }: Awaited<ReturnType<typeof ask>>) =>
  summary?.claims.find(({ about }) => about === "same_part")?.manual_page;
const listed = async (who = "Technician") =>
  (
    await call("GET", `/api/work-orders/${open}/similar-fixes`, undefined, who)
  ).json();

function freshApp() {
  const { relay: _, ...all } = services(h.appPool);
  const gateway = {
    ready: async () => {
      const was = ready;
      await afterRead("ai");
      return was;
    },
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
        similarFixes: async (...of) => {
          const found = await all.workOrders.similarFixes(...of);
          await afterRead("list");
          return found;
        },
        technicalDocuments: async (...of) => {
          const found = await all.documents.technicalFor(...of);
          await afterRead("documents");
          return found;
        },
        pagesOf: observed,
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
  // A read that outlived its test ends before the next one counts its own.
  await manualsRead();
  await direct("DELETE FROM work_order_closeout");
  await direct("DELETE FROM work_order");
  await direct("UPDATE document SET deleted_at = now()");
  sent.length = 0;
  ready = true;
  answer = shows("same_part", "same_remedy");
  pagesOf = createDocumentPages({ pool: h.appPool });
  afterRead = async () => {};
  hasRead.clear();
  waitingFor.clear();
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
    // The AI answers once the manual is read, so this first answer has the page.
    const pick = answer;
    answer = async () => {
      await ended(version_id);
      return pick();
    };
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
    const { version_id } = await manual([
      "Dry running ruins a seal. Dry running voids the warranty.",
    ]);
    answer = shows("same_cause");
    const { summary } = await onceRead(write);
    assertRead(version_id);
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
    const { summary } = await onceRead(write);
    assert.equal(summary?.claims[0]?.manual_page?.page, 2);
  });

  for (const [what, pages] of [
    ["names another part", ["Fit the gasket."]],
    ["has only a near spelling", ["Fit the shaft seels."]],
    ["lists the part in its contents alone", ["Shaft seal ........ 3"]],
  ] as const)
    it(`cites no page when the manual ${what}`, async () => {
      const { version_id } = await manual(pages);
      const written = await onceRead(write);
      assertRead(version_id);
      assert.equal(written.summary?.claims.length, 2);
      assert.equal(pageIn(written), null);
      assert.doesNotMatch(written.raw, /service manual/);
    });

  it("uses the asset type's manual too, and no other asset's", async () => {
    await manual(PAGES, {
      title: "Twin's own",
      owner: { kind: "asset", id: twin },
    });
    assert.equal(pageIn(await onceRead(write)), null);
    // It is not this pump's, so Hum has no reason to open it.
    assert.equal(hasRead.size, 0);
    freshApp();
    await manual(PAGES, {
      title: "Every pump",
      owner: { kind: "asset_type", id: type },
      by: "Admin",
    });
    assert.equal(pageIn(await onceRead(write))?.title, "Every pump");
  });

  it("gives a guest who may read the work, and not its documents, no manual", async () => {
    await manual(PAGES);
    await inviteGuest();
    assert.equal(pageIn(await onceRead(write))?.page, 3);
    const guest = await onceRead(() => write("Guest"));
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
    assert.ok(pageIn(await onceRead(write)));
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
      const { document_id, version_id } = await manual(PAGES);
      const real = createDocumentPages({ pool: h.appPool });
      const gone = async () => assert.ok((await archive(document_id)).ok);
      answer = async () => {
        // The AI answers last, so the manual's page is known by then.
        await ended(version_id);
        if (during === "ai") await gone();
        return shows("same_part")();
      };
      pagesOf = async (version) => {
        const pages = await real(version);
        if (during === "pages") await gone();
        return pages;
      };
      const written = await write();
      assertRead(version_id);
      assert.equal(written.summary?.claims.length, 1, during);
      assert.equal(pageIn(written), null, during);
      assert.ok(!written.raw.includes(document_id), during);
    }
  });

  it("gives way to its new version, which has to name the part itself", async () => {
    const { document_id, version_id } = await manual(PAGES);
    assert.equal(pageIn(await onceRead(write))?.version_id, version_id);
    const second = await manual(["Fit the gasket."], { of: document_id });
    assert.equal(pageIn(await read()), null);
    assert.equal(pageIn(await onceRead(read)), null);
    assertRead(second.version_id);
    const third = await manual(["Shaft seal"], { of: document_id });
    // The lines don't wait for a manual added since; the read after it has it.
    const page = pageIn(await onceRead(read));
    assert.deepEqual(
      [page?.version_id, page?.number, page?.page],
      [third.version_id, 3, 1],
    );
    assert.equal(sent.length, 1);
  });

  it("goes with the work order when the person's access to the site ends", async () => {
    await manual(PAGES);
    assert.ok(pageIn(await onceRead(write)));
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

  it("shows the lines without waiting for a reader that starts slowly, and the next read has the page", async () => {
    const { document_id, version_id } = await manual(PAGES);
    let start = () => {};
    const gate = new Promise<void>((done) => {
      start = done;
    });
    const real = createDocumentPages({ pool: h.appPool });
    pagesOf = async (version) => {
      await gate;
      return real(version);
    };
    const about = (manual_page: object | null) => [
      {
        about: "same_part",
        text: "The same part was used on 2 of 2 work orders.",
        work_order_ids: [newer, older],
        manual_page,
      },
      {
        about: "same_remedy",
        text: "The same remedy was recorded on 2 of 2 work orders.",
        work_order_ids: [newer, older],
        manual_page: null,
      },
    ];
    // The reader starts only after both answers, so neither can have waited for it.
    const started = performance.now();
    const written = await write();
    const took = performance.now() - started;
    assert.ok(took < 2_900, `${took} ms`);
    // It did give the reader its time, though the AI answered at once.
    assert.ok(took > 1_400, `${took} ms`);
    assert.deepEqual(written.summary?.claims, about(null));
    assert.deepEqual((await read()).summary?.claims, about(null));
    assert.equal(reading.size, 1);
    assert.equal(hasRead.size, 0);
    start();
    await manualsRead();
    assert.deepEqual(
      (await read()).summary?.claims,
      about({
        document_id,
        version_id,
        title: "Pump service manual",
        number: 1,
        page: 3,
      }),
    );
    assert.equal(sent.length, 1);
  });

  it("keeps the lines when the manual can't be read", async () => {
    const { version_id } = await manual(PAGES);
    for (const problem of [
      "locked",
      "no_text",
      "unreadable",
      "too_large",
      "busy",
    ] as const) {
      freshApp();
      pagesOf = async () => ({ problem });
      hasRead.clear();
      const written = await onceRead(write);
      assert.deepEqual(hasRead.get(version_id), { problem });
      assert.equal(written.summary?.claims.length, 2, problem);
      assert.equal(pageIn(written), null, problem);
    }
  });
});

describe("one earlier job with the same recorded problem", () => {
  let match = "";
  const OTHER_WORK = { remedy: "Cleaned", parts: [] };
  const NONE = { ai_on: true, ready: false, summary: null };
  /** An older seal repair behind three newer jobs with nothing in common. */
  beforeEach(async () => {
    await direct("DELETE FROM work_order_closeout");
    await direct("DELETE FROM work_order");
    open = await job(20, { status: "in_progress", problem: "leaking" });
    match = await job(2, { problem: "leaking", cause: "Dry running" });
    await job(9, OTHER_WORK);
    await job(10, { ...OTHER_WORK, remedy: "Adjusted", problem: "noisy" });
    await job(11, { ...OTHER_WORK, remedy: "Tightened" });
  });
  const problemOf = (id: string, value: object | null) =>
    direct("UPDATE work_order_closeout SET problem = $2 WHERE id = $1", [
      id,
      value && JSON.stringify(value),
    ]);
  const evidence = async (method: "GET" | "POST" = "GET", who?: string) =>
    (await ask(method, who)).same_problem;
  /** The evidence once the manual there is now has been read. */
  async function withPage(page: number | null, { version_id = "" } = {}) {
    const found = await onceRead(evidence);
    if (version_id) assertRead(version_id);
    assert.equal(found?.manual_page?.page ?? null, page);
    return found;
  }

  it("is named alone, with what was tried and the page, and asks the AI nothing", async () => {
    const { document_id, version_id } = await manual(PAGES);
    for (const method of ["GET", "POST"] as const) {
      const { raw } = await onceRead(() => ask(method));
      assert.deepEqual(JSON.parse(raw), {
        ...NONE,
        same_problem: {
          work_order_id: match,
          code: `WO-${7000 + codes - 3}`,
          problem: "Leaking",
          remedy: "Replaced",
          parts: [SEAL],
          manual_page: {
            document_id,
            version_id,
            title: "Pump service manual",
            number: 1,
            page: 3,
            names: "part",
          },
        },
      });
      // The cause stays in the list: one job establishes none.
      assert.doesNotMatch(raw, /Dry running|cause/);
    }
    assert.equal(sent.length, 0);
  });

  it("is answered without its page while the reader starts slowly, and has it next", async () => {
    const { version_id } = await manual(PAGES);
    let start = () => {};
    const gate = new Promise<void>((done) => {
      start = done;
    });
    const real = createDocumentPages({ pool: h.appPool });
    pagesOf = async (version) => {
      await gate;
      return real(version);
    };
    const started = performance.now();
    const first = await evidence();
    const took = performance.now() - started;
    assert.ok(took > 1_400 && took < 2_900, `${took} ms`);
    assert.equal(first?.work_order_id, match);
    assert.equal(first?.manual_page, null);
    start();
    await manualsRead();
    const page = (await evidence())?.manual_page;
    assert.deepEqual([page?.version_id, page?.page], [version_id, 3]);
  });

  it("gets no AI line whatever the list shares, and the six counts are still all there is", async () => {
    await manual(PAGES);
    await direct(
      "UPDATE work_order_closeout SET parts_used = $1 WHERE id <> $2",
      [JSON.stringify([SEAL]), open],
    );
    const { ready, summary, same_problem } = await write();
    assert.deepEqual([ready, summary], [false, null]);
    assert.equal(same_problem?.work_order_id, match);
    assert.deepEqual(sent, []);
    assert.deepEqual(
      AI_FEATURES.similar_fixes.sends.map(({ field }) => field),
      [
        "work_orders",
        "same_cause",
        "same_remedy",
        "same_part",
        "same_asset",
        "usual_minutes",
      ],
    );
  });

  it("cites a remedy's page only when no page names a part, and never a cause's", async () => {
    await direct("UPDATE work_order_closeout SET remedy = $1 WHERE id = $2", [
      JSON.stringify({ key: "other", text: "Replaced the gland" }),
      match,
    ]);
    const { document_id } = await manual([
      "Dry running",
      "Replaced the gland?",
    ]);
    assert.equal((await withPage(2))?.manual_page?.names, "remedy");
    const second = await manual(["Dry running"], { of: document_id });
    assert.equal((await withPage(null, second))?.work_order_id, match);
  });

  for (const [what, value] of [
    ["has no recorded problem", null],
    ["says Other", { key: "other", text: "Leaking" }],
    ["has a problem no listed job has", { key: "stuck", text: "Leaking" }],
  ] as const)
    it(`is absent when the open job ${what}`, async () => {
      await manual(PAGES);
      await problemOf(open, value);
      for (const { raw } of [await read(), await write()])
        assert.deepEqual(JSON.parse(raw), NONE);
    });

  it("is absent for another asset's job, and when two jobs match", async () => {
    await direct("UPDATE work_order SET asset_id = $1 WHERE id = $2", [
      twin,
      match,
    ]);
    assert.equal(await evidence(), undefined);
    await direct("UPDATE work_order SET asset_id = $1 WHERE id = $2", [
      pump,
      match,
    ]);
    assert.ok(await evidence());
    await job(3, { problem: "leaking" });
    assert.equal(await evidence(), undefined);
  });

  it("isn't in the list's own answer, and AI off answers as before", async () => {
    await manual(PAGES);
    assert.deepEqual(Object.keys((await listed()) as object), ["fixes"]);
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

  it("follows the problem, the job, its part, its remedy and the manual's version", async () => {
    const { document_id } = await manual([...PAGES, "Fit the gasket"]);
    await withPage(3);
    await direct(
      "UPDATE work_order_closeout SET parts_used = $1 WHERE id = $2",
      [JSON.stringify([{ name: "Gasket", quantity: 1 }]), match],
    );
    assert.deepEqual((await withPage(4))?.parts, [
      { name: "Gasket", quantity: 1 },
    ]);
    await direct("UPDATE work_order_closeout SET remedy = $1 WHERE id = $2", [
      JSON.stringify({ key: "adjusted", text: "Adjusted" }),
      match,
    ]);
    assert.equal((await evidence())?.remedy, "Adjusted");
    await manual(["Gasket"], { of: document_id });
    assert.equal((await withPage(1))?.manual_page?.number, 2);
    await problemOf(match, { key: "noisy", text: "Noisy" });
    assert.equal(await evidence(), undefined);
    await problemOf(open, { key: "noisy", text: "Noisy" });
    // The other noisy job matches too now, so neither stands alone.
    assert.equal(await evidence(), undefined);
  });

  for (const when of ["before a read", "during a read", "during a write"])
    it(`is gone from the next answer when access ends ${when}`, async () => {
      const member = [site, people.get("Technician")?.id];
      const set = (to: string) => () =>
        direct(
          `UPDATE site_member SET ${to} WHERE site_id = $1 AND person_id = $2`,
          member,
        );
      const orders = (to: string) => () =>
        direct(`UPDATE work_order SET deleted_at = ${to} WHERE id = $1`, [
          match,
        ]);
      let doc = "";
      const none = async () => {};
      for (const [what, end, back] of [
        [
          "document",
          async () =>
            assert.ok((await call("POST", `/api/documents/${doc}/archive`)).ok),
          none,
        ],
        ["job", orders("now()"), orders("NULL")],
        ["role", set("roles = '{Requester}'"), set("roles = '{Technician}'")],
        ["site", set("deleted_at = now()"), set("deleted_at = NULL")],
      ] as const) {
        freshApp();
        const made = await manual(PAGES);
        doc = made.document_id;
        const real = createDocumentPages({ pool: h.appPool });
        pagesOf = real;
        let looks = 0;
        // After the first look, Hum is at its last check. That one waits here
        // until the manual is read and access has ended, however long it took.
        afterRead = async (read) => {
          if (when !== "before a read" && read === "documents" && ++looks > 1)
            await ended(made.version_id);
        };
        if (when === "before a read") {
          assert.ok((await onceRead(evidence))?.manual_page, what);
          await end();
        } else
          pagesOf = async (version) => {
            const pages = await real(version);
            await end();
            return pages;
          };
        const res = await call(
          when === "during a write" ? "POST" : "GET",
          summaryAt(open),
          undefined,
          "Technician",
        );
        const raw = await res.text();
        afterRead = none;
        await back();
        assertRead(made.version_id);
        assert.doesNotMatch(raw, /service manual/, what);
        assert.ok(!raw.includes(made.version_id), what);
        if (what === "document") {
          assert.equal(JSON.parse(raw).same_problem.work_order_id, match);
          assert.equal(JSON.parse(raw).same_problem.manual_page, null);
        } else {
          assert.ok(!raw.includes(match), what);
          assert.doesNotMatch(raw, /same_problem/, what);
          assert.equal(res.status, what === "job" ? 200 : 404, what);
        }
        await direct("UPDATE document SET deleted_at = now()");
      }
    });
});

describe("lines over a list where some jobs have the open job's problem", () => {
  const GASKET: { name: string; quantity: number } = {
    name: "Gasket",
    quantity: 1,
  };
  const worked = (id: string, minutes: number) =>
    direct(
      `INSERT INTO work_order_time (site_id, work_order_id, person_id, kind, started_at, ended_at)
       VALUES ($1, $2, $3, 'manual', '2026-08-01T08:00:00Z',
               '2026-08-01T08:00:00Z'::timestamptz + make_interval(mins => $4))`,
      [site, id, people.get("Technician")?.id, minutes],
    );
  const leaking = (day: number, of: Parameters<typeof job>[1] = {}) =>
    job(day, { ...of, problem: "leaking" });
  beforeEach(async () => {
    await direct("DELETE FROM work_order_time");
    await direct("DELETE FROM work_order_closeout");
    await direct("DELETE FROM work_order");
    open = await job(20, { status: "in_progress", problem: "leaking" });
    // The AI picks whatever it was sent, so nothing hides behind its choice.
    answer = async () => {
      const facts = Object.keys(sent.at(-1) ?? {});
      const show = facts.filter((fact) => fact !== "work_orders").slice(-2);
      return { status: 200, body: { show } };
    };
  });

  const shares: [string, Parameters<typeof job>[1], number][] = [
    ["only an asset", {}, 0],
    ["an asset and a part", { parts: [GASKET] }, 0],
    ["a part", { parts: [GASKET] }, 0],
    ["a remedy", { remedy: "Cleaned it" }, 0],
    ["a cause", { cause: "Worn" }, 0],
    ["similar minutes", {}, 40],
  ];
  for (const [what, shared, minutes] of shares)
    it(`makes no pattern of one matching job when two others share ${what}`, async () => {
      const match = await leaking(2);
      await worked(match, 200);
      for (const n of [1, 2]) {
        const id = await job(8 + n, {
          remedy: `Adjusted ${n}`,
          parts: [],
          ...shared,
          // On another pump, the rest is all they share.
          asset: what.includes("asset") ? pump : twin,
        });
        if (minutes) await worked(id, minutes + n);
      }
      const { ready, summary, same_problem } = await write();
      assert.deepEqual(sent, []);
      assert.deepEqual([ready, summary], [false, null]);
      assert.equal(same_problem?.work_order_id, match);
    });

  it("counts only the matching jobs, and names only them", async () => {
    const older = await leaking(2);
    const newer = await leaking(5, { remedy: "Tightened" });
    const other = await job(9, { remedy: "Tightened" });
    await worked(older, 40);
    await worked(newer, 44);
    await worked(other, 200);
    const { summary, same_problem } = await write();
    // Over all three it was same_remedy 2, same_part 3 and same_asset 3.
    assert.deepEqual(sent, [
      { work_orders: 2, same_part: 2, same_asset: 2, usual_minutes: 40 },
    ]);
    assert.deepEqual(summary?.counted, [newer, older]);
    for (const { work_order_ids } of summary?.claims ?? [])
      assert.deepEqual(work_order_ids, [newer, older]);
    assert.ok(summary?.fixes.some(({ id }) => id === other));
    assert.equal(same_problem, undefined);
  });

  it("counts the whole list when the open job names no problem or none matches", async () => {
    for (const day of [2, 5, 9]) await job(day, { problem: "noisy" });
    const whole = [
      { work_orders: 3, same_remedy: 3, same_part: 3, same_asset: 3 },
    ];
    for (const problem of [
      null,
      { key: "other", text: "Leaking" },
      { key: "leaking", text: "Leaking" },
    ]) {
      freshApp();
      sent.length = 0;
      await direct(
        "UPDATE work_order_closeout SET problem = $2 WHERE id = $1",
        [open, problem && JSON.stringify(problem)],
      );
      const { summary } = await write();
      assert.deepEqual(sent, whole);
      assert.equal(summary?.counted.length, 3);
    }
  });

  for (const when of ["before a read", "during a write"])
    it(`recounts when a matching job goes ${when}, and one left is no pattern`, async () => {
      const kept = await leaking(2);
      const second = await leaking(4);
      const third = await leaking(6);
      await manual(PAGES);
      const goes = (id: string) => () =>
        direct("UPDATE work_order SET deleted_at = now() WHERE id = $1", [id]);
      const step = async (end: () => Promise<unknown>) => {
        if (when === "before a read") {
          assert.ok((await write()).summary);
          await end();
          return onceRead(write);
        }
        freshApp();
        const pick = answer;
        answer = async () => {
          answer = pick;
          await end();
          return pick();
        };
        await write();
        return onceRead(write);
      };
      const two = await step(goes(third));
      assert.deepEqual(two.summary?.counted, [second, kept]);
      assert.equal(sent.at(-1)?.work_orders, 2);
      assert.equal(sent.at(-1)?.same_part, 2);
      assert.ok(!two.raw.includes(third));
      const one = await step(goes(second));
      assert.deepEqual([one.ready, one.summary], [false, null]);
      assert.equal(one.same_problem?.work_order_id, kept);
      assert.equal(one.same_problem?.manual_page?.page, 3);
      assert.ok(!one.raw.includes(second));
      const list = JSON.stringify(await listed());
      assert.ok(!list.includes(second) && !list.includes(third));
    });

  it("answers the write itself without the job or manual that went during it", async () => {
    const kept = await leaking(2);
    const gone = await leaking(4);
    const { document_id, version_id } = await manual(PAGES);
    const pick = answer;
    answer = async () => {
      // Its page is known by now, so only the last check keeps it out.
      await ended(version_id);
      await direct("UPDATE work_order SET deleted_at = now() WHERE id = $1", [
        gone,
      ]);
      assert.ok(
        (await call("POST", `/api/documents/${document_id}/archive`)).ok,
      );
      return pick();
    };
    const { raw, ready, summary, same_problem } = await write();
    assert.deepEqual([ready, summary], [false, null]);
    assert.deepEqual(
      [same_problem?.work_order_id, same_problem?.manual_page],
      [kept, null],
    );
    assert.ok(!raw.includes(gone) && !raw.includes(version_id));
  });
});

/**
 * Nothing Hum read is still in the answer once it is gone, whichever read was
 * the last to start. What a person may see of labour here is time, never cost:
 * staff see all of it, and a guest only their own.
 */
describe("what is taken away while an answer is being made", () => {
  const TITLE = "Pump service manual";
  const NOW = "now()";
  let doc = { document_id: "", version_id: "" };
  let codesOf = new Map<string, string>();
  const time = (id: string, who: string, minutes: number) =>
    direct(
      `INSERT INTO work_order_time (site_id, work_order_id, person_id, kind, started_at, ended_at)
       VALUES ($1, $2, $3, 'manual', '2026-08-01T08:00:00Z',
               '2026-08-01T08:00:00Z'::timestamptz + make_interval(mins => $4))`,
      [site, id, people.get(who)?.id, minutes],
    );
  const order = (id: () => string, set: string) => () =>
    direct(`UPDATE work_order SET ${set} WHERE id = $1`, [id()]);
  const member = (set: string) => () =>
    direct(
      `UPDATE site_member SET ${set} WHERE site_id = $1 AND person_id = $2`,
      [site, people.get("Technician")?.id],
    );
  const guestEnds = (at: string) => () =>
    direct(`UPDATE site_guest SET deleted_at = ${at} WHERE person_id = $1`, [
      people.get("Guest")?.id,
    ]);
  const mine = () => open;
  const listedJob = () => older;
  const jobOf = (id: string) => [id, String(codesOf.get(id))];
  const page = () => [doc.document_id, doc.version_id, TITLE];
  const work = () => [...jobOf(older), ...jobOf(newer), ...page()];
  const none = async () => {};
  const ANSWERS = [
    { matches: 2, at: summaryAt },
    { matches: 1, at: summaryAt },
    { matches: 2, at: plainAt },
  ] as const;

  interface Loss {
    take: () => Promise<unknown>;
    back?: () => Promise<unknown>;
    who?: string;
    /** What the whole answer must not hold any more. */
    gone: () => string[];
    status?: 404;
    /** Only an answer with its sources holds it. */
    cited?: true;
  }
  const LOSSES: Record<string, Loss> = {
    "the open job": {
      take: order(mine, `undone_at = ${NOW}`),
      gone: work,
      status: 404,
    },
    "access to the site": {
      take: member(`deleted_at = ${NOW}`),
      back: member("deleted_at = NULL"),
      gone: work,
      status: 404,
    },
    "the role that reads its records": {
      take: member("roles = '{Requester}'"),
      back: member("roles = '{Technician}'"),
      gone: work,
      status: 404,
    },
    "a listed job, deleted": {
      take: order(listedJob, `deleted_at = ${NOW}`),
      gone: () => jobOf(older),
    },
    "a guest's assignment to the open job": {
      who: "Guest",
      take: order(mine, "assignee_ids = '[]'"),
      gone: work,
      status: 404,
    },
    "a guest's assignment to a listed job": {
      who: "Guest",
      take: order(listedJob, "assignee_ids = '[]'"),
      gone: () => jobOf(older),
    },
    "a guest's access": {
      who: "Guest",
      take: guestEnds(NOW),
      back: guestEnds("NULL"),
      gone: work,
      status: 404,
    },
    "a guest's own time": {
      who: "Guest",
      take: () =>
        direct(
          "UPDATE work_order_time SET person_id = $1 WHERE person_id = $2",
          [people.get("Technician")?.id, people.get("Guest")?.id],
        ),
      gone: () => ["2460000", "2520000", "about 40 min"],
    },
    "time on a listed job": {
      take: () => direct("DELETE FROM work_order_time"),
      gone: () => ["3660000", "3720000", "about 1 h"],
    },
    "the manual, archived": {
      take: async () =>
        assert.ok(
          (await call("POST", `/api/documents/${doc.document_id}/archive`)).ok,
        ),
      gone: page,
      cited: true,
    },
    "the manual's version": {
      take: () => manual(["Nothing here"], { of: doc.document_id }),
      gone: () => [doc.version_id],
      cited: true,
    },
    "the AI": {
      // As an Admin turns it off: the setting's row is what a gateway reads.
      take: async () => {
        await direct(
          "INSERT INTO site_ai_setting (site_id, mode) VALUES ($1, 'off')",
          [site],
        );
        ready = false;
      },
      back: () => direct("DELETE FROM site_ai_setting"),
      gone: work,
    },
  };

  const raw = async (method: string, at: string, who: string) => {
    const res = await call(method, at, undefined, who);
    return { status: res.status, raw: await res.text() };
  };

  /** Lines over two jobs, or the one job with the open one's problem. */
  async function scene(
    { matches, at }: (typeof ANSWERS)[number],
    who: string,
  ): Promise<string> {
    await direct("DELETE FROM work_order_time");
    await direct("DELETE FROM work_order_closeout");
    await direct("DELETE FROM work_order");
    await direct("UPDATE document SET deleted_at = now()");
    ready = true;
    freshApp();
    // Its first version, as the real reader has it: that one is tested above.
    const pages = PAGES.map((text, i) => ({ page: i + 1, text }));
    pagesOf = async (version) => ({
      pages: version === doc.version_id ? pages : [],
    });
    answer = shows("same_part", "usual_minutes");
    const problem = "leaking";
    open = await job(20, { status: "in_progress", problem });
    newer = await job(9, matches === 2 ? { problem } : {});
    older = await job(2, { problem });
    codesOf = new Map(
      [open, newer, older].map((id, i) => [id, `WO-${7000 + codes - 2 + i}`]),
    );
    if (who === "Guest") await inviteGuest();
    // 41 and 42 minutes of the guest's own, 61 and 62 for staff.
    for (const [n, id] of [older, newer].entries()) {
      await time(id, "Technician", who === "Guest" ? 20 : 61 + n);
      if (who === "Guest") await time(id, "Guest", 41 + n);
    }
    doc = await manual(PAGES);
    const { raw: before } = await onceRead(() => raw("POST", at(open), who));
    assert.ok(before.includes(older), before);
    if (at === summaryAt && who !== "Guest")
      assert.ok(before.includes(doc.version_id), before);
    return at(open);
  }

  for (const [what, loss] of Object.entries(LOSSES))
    for (const reads of loss.cited
      ? [["documents"]]
      : [["documents"], ["list", "ai"]])
      it(`is not in it: ${what}, lost while Hum reads the ${reads.join(" or the ")}`, async () => {
        const { take, back = none, who = "Technician", gone, status } = loss;
        let taken = 0;
        for (const answers of ANSWERS) {
          // Manuals are read only for an answer with sources. The list and the
          // switch are read alike for both, so the plain one stands for them.
          if ((answers.at === plainAt) === reads.includes("documents"))
            continue;
          for (const method of ["GET", "POST"])
            for (let n = 1, fired = true; fired; n += 1) {
              const url = await scene(answers, who);
              let seen = 0;
              fired = false;
              afterRead = async (read) => {
                if (!reads.includes(read) || ++seen !== n) return;
                fired = true;
                await take();
              };
              const got = await raw(method, url, who);
              afterRead = none;
              const next = await raw("GET", url, who);
              await back();
              if (!fired) continue;
              taken += 1;
              const where = `${method} ${url}, read ${n}: ${got.raw}`;
              for (const secret of gone())
                assert.ok(!got.raw.includes(secret), `${secret} in ${where}`);
              assert.equal(got.status, status ?? 200, where);
              assert.deepEqual(got, next, where);
            }
        }
        assert.ok(taken >= 2);
      });

  it("says nothing is written when its records never hold still", async () => {
    for (const { at } of [{ at: summaryAt }, { at: plainAt }])
      for (const method of ["GET", "POST"]) {
        const url = await scene({ matches: 2, at }, "Technician");
        let reads = 0;
        afterRead = async (read) => {
          if (read !== "list") return;
          reads += 1;
          await direct("UPDATE work_order_time SET ended_at = ended_at");
        };
        const got = await raw(method, url, "Technician");
        afterRead = none;
        assert.deepEqual(JSON.parse(got.raw), UNWRITTEN);
        assert.ok(reads <= 5, String(reads));
        const { raw: still } = await raw("GET", url, "Technician");
        assert.ok(still.includes(older));
      }
  });

  it("keeps what was written apart: neither answer is made from the other's", async () => {
    await scene({ matches: 2, at: summaryAt }, "Technician");
    assert.equal(sent.length > 0, true);
    sent.length = 0;
    const plain = async (method: string) =>
      JSON.parse((await raw(method, plainAt(open), "Technician")).raw);
    assert.deepEqual(await plain("GET"), UNWRITTEN);
    const { fixes } = (await listed()) as { fixes: unknown[] };
    // Side by side, each has its own. The AI answers neither before it has been
    // asked for both, and the real reader starts only after both answers.
    freshApp();
    hasRead.clear();
    let start = () => {};
    const gate = new Promise<void>((done) => {
      start = done;
    });
    const real = createDocumentPages({ pool: h.appPool });
    pagesOf = async (version) => {
      await gate;
      return real(version);
    };
    let bothAsked = () => {};
    const both = new Promise<void>((done) => {
      bothAsked = done;
    });
    answer = async () => {
      if (sent.length === 2) bothAsked();
      await comes("the other request", both);
      return shows("same_part")();
    };
    const post = (at: string) => raw("POST", at, "Technician");
    const [cited, whole] = await Promise.all([
      post(summaryAt(open)),
      post(plainAt(open)),
    ]);
    assert.equal(hasRead.size, 0);
    const text = "The same part was used on 2 of 2 work orders.";
    const answered = (body: string, more: object) => {
      const { written_at } = JSON.parse(body).summary;
      assert.equal(new Date(written_at).toISOString(), written_at);
      assert.deepEqual(JSON.parse(body), {
        ai_on: true,
        ready: true,
        summary: { text, written_at, fixes, ...more },
      });
    };
    const sources = (manual_page: object | null) => ({
      claims: [
        {
          about: "same_part",
          text,
          work_order_ids: [newer, older],
          manual_page,
        },
      ],
      counted: [newer, older],
    });
    assert.deepEqual([cited.status, whole.status], [200, 200]);
    answered(cited.raw, sources(null));
    // Nothing of the cited answer is in the plain one.
    answered(whole.raw, {});
    // Each was asked of the AI for itself, with the very same numbers here.
    assert.equal(sent.length, 2);
    assert.deepEqual(sent[0], sent[1]);
    start();
    await manualsRead();
    const next = await read();
    answered(next.raw, sources({ ...doc, title: TITLE, number: 1, page: 3 }));
    // Only the page is new, and neither is written again.
    assert.deepEqual(apart(next).rest.raw, apart(cited).rest.raw);
    assert.deepEqual(await plain("GET"), JSON.parse(whole.raw));
    assert.equal(sent.length, 2);
  });
});
