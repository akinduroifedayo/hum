import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AUDIT_SOURCES_HEADER, auditSources } from "@hum/session";
import {
  type AuditEntryView,
  auditQuery,
  createAuditApi,
  exportBody,
  parseAuditPage,
} from "../src/audit-api.ts";

const SITE = "00000000-0000-4000-8000-000000000d02";

const entry: AuditEntryView = {
  id: "e1",
  table: "asset",
  recordId: "a1",
  code: "AST-0301",
  name: "Drive Motor M-304",
  kind: "Assets",
  activityKind: "Field edits",
  action: "Serial number changed",
  fields: [{ name: "Serial number", before: null, after: "SG-BX4-1187" }],
  actorId: "p1",
  actorName: "Lena Okafor",
  actorRole: "Planner",
  companyRole: false,
  companyWide: false,
  madeAt: "2026-12-02T15:40:00.000Z",
  receivedAt: "2026-12-02T15:40:01.000Z",
  offline: false,
  clockAhead: false,
  source: "Person",
  reason: null,
  proposedBy: "Plant Copilot",
};

const page = {
  entries: [entry],
  total: 1,
  nextCursor: null,
  timeZone: "America/Chicago",
  people: [{ id: "p1", name: "Lena Okafor" }],
  activityCounts: { "Field edits": 1 },
};

function fakeFetch(
  answer: () => Response | Promise<Response>,
  calls: { url: string; init?: RequestInit }[] = [],
): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), init });
    return answer();
  }) as typeof fetch;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

describe("audit query", () => {
  it("orders the filters and leaves empty ones out", () => {
    assert.equal(auditQuery({}), "");
    assert.equal(
      auditQuery({
        cursor: "c2",
        source: "Person,Import",
        q: "motor",
        kind: "Assets",
        actor: "",
      }),
      "?q=motor&kind=Assets&source=Person%2CImport&cursor=c2",
    );
  });

  it("asks record Activity with table and record together", () => {
    assert.equal(
      auditQuery({ table: "asset", record: "a1", activity: "Field edits" }),
      "?record=a1&table=asset&activity=Field+edits",
    );
  });

  it("never sends a cursor or an Activity kind with an export", () => {
    assert.deepEqual(
      exportBody({ q: "mo", cursor: "c", activity: "Flags", kind: "Flags" }),
      { q: "mo", kind: "Flags" },
    );
  });
});

describe("audit page parsing", () => {
  it("reads a page and keeps an email only when the server sent one", () => {
    const parsed = parseAuditPage(page);
    assert.equal(parsed.entries[0]?.actorEmail, undefined);
    const withEmail = parseAuditPage({
      ...page,
      entries: [{ ...entry, actorEmail: "lena@northfield.example" }],
    });
    assert.equal(withEmail.entries[0]?.actorEmail, "lena@northfield.example");
  });

  it("refuses an unknown kind or source rather than guessing", () => {
    assert.throws(() =>
      parseAuditPage({ ...page, entries: [{ ...entry, kind: "PMs" }] }),
    );
    assert.throws(() =>
      parseAuditPage({ ...page, entries: [{ ...entry, source: "Robot" }] }),
    );
  });

  it("keeps which field names an integration, and nothing else as one (#1464)", () => {
    const [field] = entry.fields;
    const [parsed] = parseAuditPage({
      ...page,
      entries: [
        {
          ...entry,
          fields: [
            { ...field, program: "integration" },
            { ...field, program: "robot" },
          ],
        },
      ],
    }).entries;
    assert.deepEqual(parsed?.fields, [
      { ...field, program: "integration" },
      field,
    ]);
  });

  it("keeps a clash's two values as a clash, and nothing else as one (#238)", () => {
    const parsed = parseAuditPage({
      ...page,
      entries: [{ ...entry, action: "Two values clashed", clash: true }, entry],
    });
    assert.equal(parsed.entries[0]?.clash, true);
    assert.equal(parsed.entries[1]?.clash, undefined);
  });

  it("keeps a granted write's Role table rows, and nothing else as one (#573)", () => {
    const granted = {
      ...entry,
      source: "Agent",
      underGrant: ["Create, assign and schedule work orders"],
    };
    const parsed = parseAuditPage({
      ...page,
      entries: [granted, { ...entry, underGrant: [42] }, entry],
    });
    assert.deepEqual(parsed.entries[0]?.underGrant, [
      "Create, assign and schedule work orders",
    ]);
    assert.equal("underGrant" in (parsed.entries[1] ?? {}), false);
    assert.equal("underGrant" in (parsed.entries[2] ?? {}), false);
  });

  it("preserves an explicit interval dismissal marker", () => {
    const parsed = parseAuditPage({
      ...page,
      entries: [
        { ...entry, intervalDismissed: true },
        { ...entry, intervalDismissed: "true" },
        entry,
      ],
    });
    assert.equal(parsed.entries[0]?.intervalDismissed, true);
    assert.equal(parsed.entries[1]?.intervalDismissed, undefined);
    assert.equal(parsed.entries[2]?.intervalDismissed, undefined);
  });

  it("drops an unknown role to none instead of showing it", () => {
    const parsed = parseAuditPage({
      ...page,
      entries: [{ ...entry, actorRole: "Overlord" }],
    });
    assert.equal(parsed.entries[0]?.actorRole, null);
  });

  it("keeps whose code a timer row carries, so it chips the work order code (#647)", () => {
    const timer = {
      ...entry,
      table: "work_order_time",
      code: "WO-0001",
      codeTable: "work_order",
    };
    const parsed = parseAuditPage({ ...page, entries: [timer, entry] });
    assert.equal(parsed.entries[0]?.codeTable, "work_order");
    assert.equal("codeTable" in (parsed.entries[1] ?? {}), false);
  });

  it("keeps the nameplate AI line, ledger summary and field marks (#178)", () => {
    const parsed = parseAuditPage({
      ...page,
      entries: [
        {
          ...entry,
          created: true,
          action: "Added from a nameplate photo",
          ai: {
            line: "Hum read 2 fields. Lena confirmed 1 as read and edited 1.",
            summary: "Hum read 2 · confirmed 1 · edited 1",
          },
          fields: [
            {
              name: "Make",
              before: null,
              after: "Northwind",
              nameplate: "confirmed",
            },
            {
              name: "Speed",
              before: "1785 RPM",
              after: "1765 RPM",
              nameplate: "edited",
            },
            {
              name: "Serial number",
              before: null,
              after: "SN-1",
              nameplate: "typed",
            },
            { name: "Name", before: null, after: "Pump 1", nameplate: "also" },
            { name: "Other", before: null, after: "X", nameplate: "bogus" },
          ],
        },
      ],
    });
    const parsedEntry = parsed.entries[0];
    assert.deepEqual(parsedEntry?.ai, {
      line: "Hum read 2 fields. Lena confirmed 1 as read and edited 1.",
      summary: "Hum read 2 · confirmed 1 · edited 1",
    });
    assert.deepEqual(
      parsedEntry?.fields.map((f) => f.nameplate),
      ["confirmed", "edited", "typed", "also", undefined],
    );
  });
});

describe("a server that sends every source (#1464)", () => {
  it("keeps the exact source, name and role", () => {
    const by = { name: "Lena Ortiz", role: "Planner", company: false };
    const sent = auditSources.map((source, i) => ({
      ...entry,
      id: `e${i}`,
      source,
      actorName: source,
      ...(source === "Automation rule" || source === "Import"
        ? { actorRole: null, sourceBy: by }
        : {}),
    }));
    const counts = Object.fromEntries(auditSources.map((s) => [s, 1]));
    const parsed = parseAuditPage({
      ...page,
      entries: sent,
      activityCounts: counts,
    });
    assert.deepEqual(parsed.entries, sent);
    assert.deepEqual(parsed.activityCounts, counts);
  });
});

describe("a server from before Integration and Automation rule (#1464)", () => {
  it("reads its page, its counts and its proposals", () => {
    const sources = ["Person", "Import", "Sensor feed", "Agent", "Hum"];
    const sent = sources.map((source, i) => ({
      ...entry,
      id: `e${i}`,
      source,
    }));
    const parsed = parseAuditPage({
      ...page,
      entries: sent,
      total: 5,
      activityCounts: Object.fromEntries(sources.map((s) => [s, 1])),
    });
    assert.deepEqual(parsed.entries, sent);
    assert.deepEqual(Object.keys(parsed.activityCounts), sources);
    assert.equal(parsed.entries[0]?.proposedBy, "Plant Copilot");
    assert.equal(parsed.entries[0]?.proposedByKind, undefined);
  });
});

describe("audit api", () => {
  it("names the sources it reads on every call (#1464)", async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const api = createAuditApi(fakeFetch(() => json(null), calls));
    await api.page(SITE, {});
    await api.page(SITE, { record: "a1", table: "asset" });
    await api.startExport(SITE, {});
    await api.latestExport(SITE);
    await api.download(SITE, "x1");
    assert.equal(calls.length, 5);
    for (const { url, init } of calls)
      assert.equal(
        new Headers(init?.headers).get(AUDIT_SOURCES_HEADER),
        "Person,Import,Sensor feed,Agent,Integration,Automation rule,Hum",
        url,
      );
    assert.equal(
      new Headers(calls[2]?.init?.headers).get("content-type"),
      "application/json",
    );
  });

  it("gets one page for the site, with the session cookie", async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const api = createAuditApi(fakeFetch(() => json(page), calls));
    const result = await api.page(SITE, { kind: "Assets" });
    assert.equal(result.ok, true);
    assert.equal(calls[0]?.url, `/api/sites/${SITE}/audit?kind=Assets`);
    assert.equal(calls[0]?.init?.credentials, "same-origin");
    assert.equal(calls[0]?.init?.cache, "no-store");
  });

  it("answers signed out, refused, malformed and no connection", async () => {
    const out = await createAuditApi(
      fakeFetch(() => json({ error: "signed_out" }, 401)),
    ).page(SITE, {});
    assert.deepEqual(out, { ok: false, error: { error: "signed_out" } });
    const refused = await createAuditApi(
      fakeFetch(() => json({ error: "role_refused" }, 403)),
    ).page(SITE, {});
    assert.deepEqual(refused, { ok: false, error: { error: "role_refused" } });
    const bad = await createAuditApi(
      fakeFetch(() => json({ entries: "nope" })),
    ).page(SITE, {});
    assert.deepEqual(bad, {
      ok: false,
      error: { error: "server_error", status: 200 },
    });
    const offline = await createAuditApi(
      fakeFetch(() => Promise.reject(new TypeError("offline"))),
    ).page(SITE, {});
    assert.deepEqual(offline, { ok: false, error: { error: "no_connection" } });
  });

  it("downloads a small export at once, named by the server", async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const api = createAuditApi(
      fakeFetch(
        () =>
          new Response("When,Who\n", {
            headers: {
              "content-type": "text/csv; charset=utf-8",
              "content-disposition": 'attachment; filename="hum-audit.csv"',
            },
          }),
        calls,
      ),
    );
    const result = await api.startExport(SITE, { kind: "Assets", cursor: "x" });
    assert.ok(result.ok && result.value.kind === "file");
    assert.equal(result.value.file.name, "hum-audit.csv");
    assert.equal(await result.value.file.blob.text(), "When,Who\n");
    assert.equal(calls[0]?.url, `/api/sites/${SITE}/audit/exports`);
    assert.equal(calls[0]?.init?.method, "POST");
    assert.deepEqual(JSON.parse(String(calls[0]?.init?.body)), {
      kind: "Assets",
    });
  });

  it("never trusts a file name that isn't a plain CSV name", async () => {
    const api = createAuditApi(
      fakeFetch(
        () =>
          new Response("x", {
            headers: {
              "content-type": "text/csv",
              "content-disposition": 'attachment; filename="../../evil.sh"',
            },
          }),
      ),
    );
    const result = await api.startExport(SITE, {});
    assert.ok(result.ok && result.value.kind === "file");
    assert.equal(result.value.file.name, "hum-audit.csv");
  });

  it("starts a background export and reads the latest one", async () => {
    const job = {
      state: "preparing",
      id: "x1",
      count: 12480,
      startedAt: "2026-12-02T15:40:00.000Z",
      finishedAt: null,
    };
    const api = createAuditApi(fakeFetch(() => json(job)));
    const started = await api.startExport(SITE, {});
    assert.ok(started.ok && started.value.kind === "job");
    assert.equal(started.value.job.count, 12480);
    const latest = await api.latestExport(SITE);
    assert.deepEqual(latest, { ok: true, value: job });
    const none = await createAuditApi(fakeFetch(() => json(null))).latestExport(
      SITE,
    );
    assert.deepEqual(none, { ok: true, value: null });
  });

  it("reports an expired download as the server says", async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const api = createAuditApi(
      fakeFetch(() => json({ error: "expired" }, 410), calls),
    );
    const result = await api.download(SITE, "x/1");
    assert.deepEqual(result, { ok: false, error: { error: "expired" } });
    assert.equal(calls[0]?.url, `/api/sites/${SITE}/audit/exports/x%2F1`);
  });
});
