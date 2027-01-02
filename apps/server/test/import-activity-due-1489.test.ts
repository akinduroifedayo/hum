import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import {
  createRecord,
  migrationFiles,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import { inLocale, type Locale } from "@hum/i18n";
import { t } from "@hum/i18n/mobile";
import { forReader } from "@hum/i18n/server";
import * as session from "@hum/session";
import type { Pool } from "pg";
import * as copy from "../../mobile/src/audit/copy.ts";
import * as model from "../../mobile/src/audit/model.ts";
import { parseAuditPage } from "../../mobile/src/audit/types.ts";
import { hashPassword } from "../src/passwords.ts";
import { loadRestore } from "../src/restore-load.ts";
import { copyDatabase, restoreDatabase } from "./restore-db.ts";
import { exported, server } from "./restore-fixture.ts";
import { importsAt, startImports } from "./restore-imports.ts";
import { PASSWORD } from "./sync-harness.ts";

// The due day of imported finished work in Activity (#1489; Import rule 6):
// brought in through the import's routes, read through the audit routes, and
// drawn by the web's and the phone's own rows. Hum keeps a deadline on every
// order, so one the file never gave must not read as one the old system set.

type Words = Record<string, unknown>;
// Both apps check their types with their own globals, so the server's leave these out.
const app = async (file: string) => (await import(`../../${file}`)) as Words;
await app("web/test/drive-component.ts");
const { ActivityEntry } = await app("web/src/audit/AuditEntry.tsx");
type Send = (path: string, init?: RequestInit) => Promise<Response>;
const { createAuditApi } = (await app("web/src/audit-api.ts")) as {
  createAuditApi: (net: Send) => {
    page: (
      site: string,
      filter: session.AuditFilter,
    ) => Promise<{ ok: true; value: session.AuditPage } | { ok: false }>;
  };
};
const { device } = (await app("mobile/test/phone-screen.ts")) as {
  device: Words;
};
const { markFile, markStands } = (await app("mobile/test/program-mark.ts")) as {
  markFile: string;
  markStands: Words;
};
const { mount } = (await app("mobile/test/render-bar.ts")) as {
  mount: (
    shell: Words,
    file: string,
    name: string,
    extra: Words,
    more: string[],
  ) => {
    show: (
      props: () => Words,
    ) => { parts: { type: unknown; props: Words }[] }[];
  };
};
const web = createRequire(new URL("../../web/package.json", import.meta.url));
const { createElement } = web("react");
const { renderToStaticMarkup } = web("react-dom/server");

const DUE = "Finish by";
const HEADS = "ID,Title,Asset,Status,Due,Closed";
const work = (...rows: string[]) => ({
  files: [
    {
      file_name: "work.csv",
      file: Buffer.from([HEADS, ...rows].join("\n")).toString("base64"),
      sources: [
        {
          sheet: null,
          header_row: 1,
          mappings: [
            {
              kind: "work_order",
              identify: 0,
              columns: [null, "name", "asset", "status", "due", "closed_on"],
              rules: [
                {
                  column: 3,
                  matches: [
                    { from: "Open", to: "approved" },
                    { from: "Shut", to: "closed" },
                  ].filter(({ from }) =>
                    rows.some((row) => row.includes(`,${from},`)),
                  ),
                },
              ],
              blanks: { priority: "normal", work_type: "corrective" },
            },
          ],
        },
      ],
    },
  ],
});
const ROWS = [
  "X3,No due,Mill,Shut,,2024-05-03",
  "Y2,Dated,Mill,Shut,2024-05-01,2024-05-02",
  "O1,Open dated,Mill,Open,2030-06-05,",
  "O2,Open plain,Mill,Open,,",
];

async function plant(tc: TestContext) {
  const h = await restoreDatabase();
  tc.after(() => h.close());
  const { admin, site } = await startImports(h.app);
  const mill = await withActor(h.app, admin, async (tx) => {
    const { id: location_id } = await createRecord(tx, "location", {
      site_id: site,
      name: "Bay",
    });
    const { id } = await createRecord(tx, "asset", {
      site_id: site,
      name: "Mill",
      location_id,
    });
    return { id, location_id };
  });
  return { h, admin, site, mill, api: await importsAt(h.app, site) };
}

/** What Hum answers about a site's trail, as each app asks and reads it. */
async function trailAt(pool: Pool, site: string, password = PASSWORD) {
  const at = await importsAt(pool, site, password);
  const login = await at.api.auth.signIn({
    email: "ada@example.test",
    password,
    client: "phone",
    device_id: randomUUID(),
  });
  assert.ok(login.ok);
  const send: Send = async (path, init = {}) =>
    at.app.request(`http://hum.test${path}`, {
      ...init,
      headers: {
        ...(init.headers as Record<string, string>),
        "content-type": "application/json",
        authorization: `Bearer ${login.token}`,
      },
    });
  const reader = createAuditApi(send);
  return {
    async page(filter: session.AuditFilter = {}, locale: Locale = "en") {
      const read = await forReader(locale, () => reader.page(site, filter));
      assert.ok(read.ok, JSON.stringify(read));
      const query = new URLSearchParams(filter as Record<string, string>);
      const res = await forReader(locale, () =>
        send(`/api/sites/${site}/audit?${query}`),
      );
      // The phone reads the very same entries.
      const { entries } = parseAuditPage(await res.json());
      const says = (e: session.AuditEntryView) => [
        [e.id, e.action, e.receivedAt],
        ...e.fields.map((f) => [f.name, f.before, f.after]),
      ];
      assert.deepEqual(entries.map(says), read.value.entries.map(says));
      return entries;
    },
    async csv() {
      const res = await send(`/api/sites/${site}/audit/exports`, {
        method: "POST",
        body: JSON.stringify({ kind: "Work orders" }),
      });
      assert.equal(res.status, 200);
      return res.text();
    },
  };
}
type Trail = Awaited<ReturnType<typeof trailAt>>;
type Entry = session.AuditEntryView;

const dues = (entry: Entry, name = DUE) =>
  entry.fields.filter((f) => f.name === name).map((f) => [f.before, f.after]);
const made = async (trail: Trail, record: string) => {
  const entry = (await trail.page({ table: "work_order", record })).find(
    (e) => e.created,
  );
  assert.ok(entry);
  return entry;
};

/**
 * A row also prints when Hum got its entry. Drawn as got at noon, in Berlin,
 * a 23:59 in it can only be a due time, whenever the test runs.
 */
const NOON = "2026-01-12T11:00:00.000Z";
const gotAtNoon = (entry: Entry): Entry => ({
  ...entry,
  madeAt: NOON,
  receivedAt: NOON,
});

function onWeb(entry: Entry, timeZone: string) {
  const html: string = renderToStaticMarkup(
    createElement(ActivityEntry, {
      entry: gotAtNoon(entry),
      timeZone,
      now: new Date(NOON),
      related: false,
    }),
  );
  return html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
}
/** What the phone's Activity row says to a screen reader, and what it draws. */
function onPhone(platform: string, entry: Entry, timeZone: string) {
  const spoken: string[] = [];
  const text = (node: unknown): string =>
    Array.isArray(node)
      ? node.map(text).join("")
      : typeof node === "string"
        ? node
        : "";
  const drawn = mount(
    { platform, fontScale: 1, width: 390, sync: { kind: "synced" } },
    "audit/ui.tsx",
    "EntryRow",
    {
      ...session,
      ...model,
      ...device,
      ...markStands,
      t,
      trail: copy.trail,
      entryCopy: copy.entry,
      activityCopy: copy.activity,
      sourceIcons: { Import: "upload" },
      activityIcons: {},
      TimelineRow: (p: { spoken: string; children: unknown }) => {
        spoken.push(p.spoken);
        return p.children;
      },
    },
    [markFile],
  )
    .show(() => ({
      entry: gotAtNoon(entry),
      timeZone,
      now: new Date(NOON),
      showRecord: false,
      onPress: () => {},
    }))
    .at(-1);
  const shown = (drawn?.parts ?? [])
    .filter((p) => p.type === "HumText")
    .map((p) => text(p.props.children))
    .join(" ");
  return { spoken: spoken.at(-1) ?? "", shown };
}

test("Activity gives imported finished work the file's due day or none, on web, phones and the file", async (tc) => {
  const { h, admin, site, mill, api } = await plant(tc);
  const started = Date.now();
  const report = await api.send(work(...ROWS));
  const id = (source: string) => {
    const found = report.outcomes.find((o) => o.source_id === source);
    assert.ok(found?.record_id, source);
    return found.record_id;
  };
  const hand = await withActor(h.app, admin, (tx) =>
    createRecord(tx, "work_order", {
      site_id: site,
      asset_id: mill.id,
      location_id: mill.location_id,
      title: "By hand",
      work_type: "corrective",
      urgency: "normal",
      priority: 3,
      target_from: new Date("2031-02-01T09:00:00Z"),
      // The end of a day someone chose reads as they chose it.
      finish_by: new Date("2031-02-03T22:59:00Z"),
    }),
  );
  const stored = async () =>
    (
      await h.app.query(
        `SELECT id, finish_by, target_from, status FROM work_order ORDER BY id`,
      )
    ).rows;
  const kept = await stored();
  const trail = await trailAt(h.app, site);

  const none = await made(trail, id("X3"));
  const dated = await made(trail, id("Y2"));
  const open = await made(trail, id("O1"));
  assert.deepEqual(dues(none), []);
  assert.deepEqual(dues(dated), [[null, "Wed 1 May 2024"]]);
  assert.deepEqual(dues(open), [[null, "Wed 5 Jun, 23:59"]]);
  assert.match(
    dues(await made(trail, id("O2")))[0]?.[1] ?? "",
    /^\w{3} \d+ \w{3}, \d\d:\d\d$/,
  );
  assert.deepEqual(dues(await made(trail, hand.id)), [
    [null, "Mon 3 Feb, 23:59"],
  ]);

  // Still when Hum got it, from which file and by whom, with Hum's priority.
  for (const entry of [none, dated]) {
    assert.ok(Date.parse(entry.receivedAt) >= started);
    assert.equal(entry.source, "Import");
    assert.equal(entry.actorName, "work.csv");
    assert.equal(entry.sourceBy?.name, "Ada West");
    assert.ok(entry.fields.some((f) => /Priority/.test(f.name)));
  }

  const zone = "Europe/Berlin";
  assert.doesNotMatch(onWeb(none, zone), /Finish by|23:59/);
  assert.match(onWeb(none, zone), /Priority/);
  assert.match(onWeb(dated, zone), /Finish by Now Wed 1 May 2024 /);
  assert.doesNotMatch(onWeb(dated, zone), /23:59/);
  // The rows do show a due time where there is one, beside the entry's own.
  assert.match(onWeb(open, zone), / 12:00 .*Finish by Now Wed 5 Jun, 23:59 /);
  for (const platform of ["ios", "android"]) {
    const without = onPhone(platform, none, zone);
    assert.doesNotMatch(without.spoken + without.shown, /Finish by|23:59/);
    assert.match(without.spoken, /Priority/);
    const day = onPhone(platform, dated, zone);
    assert.match(day.spoken, /Finish by: Now Wed 1 May 2024(,|$)/);
    assert.match(day.shown, /Wed 1 May 2024/);
    assert.doesNotMatch(day.spoken + day.shown, /23:59/);
    const timed = onPhone(platform, open, zone);
    assert.match(timed.spoken, / 12:00,.*Finish by: Now Wed 5 Jun, 23:59(,|$)/);
  }

  // Every other way to the same entry: its asset, its location, the site and the file.
  for (const filter of [
    { table: "asset", record: mill.id },
    { table: "location", record: mill.location_id },
    {},
  ] as const) {
    const entries = (await trail.page(filter)).filter((e) => e.created);
    const of = (e: Entry) => entries.find((x) => x.id === e.id);
    assert.deepEqual(of(none)?.fields, none.fields);
    assert.deepEqual(of(dated)?.fields, dated.fields);
  }
  const lines = (await trail.csv()).split("\r\n");
  const inFile = (entry: Entry) =>
    lines.filter((l) => l.includes(`"${entry.code}"`) && l.includes(DUE));
  assert.deepEqual(inFile(none), []);
  assert.equal(inFile(dated).length, 1);
  assert.match(inFile(dated)[0] ?? "", /"Finish by","","Wed 1 May 2024"/);

  // In another language the words change and the day doesn't.
  const pseudo = await trail.page(
    { table: "work_order", record: id("Y2") },
    "pseudo",
  );
  const finish = inLocale("pseudo", () => session.auditDisplayWords.finishBy);
  assert.notEqual(finish, DUE);
  const day = inLocale("pseudo", () => session.dayWithYear("2024-05-01"));
  assert.deepEqual(
    pseudo.filter((e) => e.created).map((e) => dues(e, finish)),
    [[[null, day]]],
  );

  // A calendar day stays that day wherever the site's clock goes.
  for (const time_zone of ["Pacific/Auckland", "America/Los_Angeles"]) {
    await withActor(h.app, admin, (tx) =>
      updateRecord(tx, "site", site, { time_zone }),
    );
    assert.deepEqual(dues(await made(trail, id("X3"))), []);
    assert.deepEqual(dues(await made(trail, id("Y2"))), dues(dated));
    assert.doesNotMatch(
      dues(await made(trail, id("O1")))[0]?.[1] ?? "",
      /23:59/,
    );
  }
  assert.deepEqual(await stored(), kept);
});

test("the entry stays as the file gave it once the work is reopened, replanned, undone, imported again or restored", async (tc) => {
  const { h, admin, site, api } = await plant(tc);
  const first = await api.send(work(...ROWS));
  const id = (report: typeof first, source: string) =>
    report.outcomes.find((o) => o.source_id === source)?.record_id ?? "";
  const change = (order: string, values: Words) =>
    withActor(h.app, admin, async (tx) => {
      await setAuditContext(tx, { role: { role: "Admin", company: true } });
      await tx.client.query("SELECT set_config('hum.reason', 'Noisy', true)");
      await updateRecord(tx, "work_order", order, values);
    });
  const trail = await trailAt(h.app, site);
  const x3 = id(first, "X3");
  const y2 = id(first, "Y2");
  const was = [await made(trail, x3), await made(trail, y2)];

  // Reopened, it is Hum's own work: a deadline someone changes reads as one.
  for (const order of [x3, y2]) {
    await change(order, { status: "in_progress" });
    await change(order, { finish_by: new Date("2031-03-04T22:59:00Z") });
  }
  assert.deepEqual([await made(trail, x3), await made(trail, y2)], was);
  const edits = (await trail.page({ table: "work_order", record: y2 })).flatMap(
    (e) => (e.created ? [] : dues(e)),
  );
  assert.deepEqual(edits, [["Wed 1 May, 23:59", "Tue 4 Mar, 23:59"]]);

  // Undone and imported again, twice: each order's own entry says the same.
  const older = [
    "V1,Older none,Mill,Shut,,2023-02-03",
    "V2,Older dated,Mill,Shut,2023-02-01,2023-02-02",
  ];
  const seen: string[] = [];
  for (let run = 0; run < 3; run++) {
    const again = await api.send(work(...older));
    seen.push(id(again, "V1"), id(again, "V2"));
    if (run < 2) await api.undo(again.id);
    const entries = (await trail.page()).filter((e) => e.created);
    assert.deepEqual(
      seen.map((order) =>
        entries.filter((e) => e.recordId === order).flatMap((e) => dues(e)),
      ),
      seen.map((_, i) => (i % 2 ? [[null, "Wed 1 Feb 2023"]] : [])),
    );
  }
  assert.equal(new Set(seen).size, 6);

  const says = async (pool: Pool, password = PASSWORD) => {
    const restored = await trailAt(pool, site, password);
    return [await made(restored, x3), await made(restored, y2)].map((e) =>
      dues(e),
    );
  };
  const file = [[], [[null, "Wed 1 May 2024"]]];
  const dir = await mkdtemp(join(tmpdir(), "hum-activity-due-"));
  assert.deepEqual(
    await says(await copyDatabase(tc, h, join(dir, "copy.dump"))),
    file,
  );

  server.migrations = migrationFiles();
  const check = await exported(h.app, admin, join(dir, "hum.zip"));
  const target = await restoreDatabase();
  tc.after(() => target.close());
  const client = await target.owner.connect();
  const password = "New test phrase 987!";
  try {
    const result = await loadRestore({
      client,
      check,
      restoreId: randomUUID(),
      admin: { personId: admin, passwordHash: await hashPassword(password) },
    });
    assert.ok(result.ok, JSON.stringify(result));
  } finally {
    client.release();
  }
  assert.deepEqual(await says(target.app, password), file);
});
