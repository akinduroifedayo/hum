import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { SqlDriver } from "../src/device/driver.ts";
import {
  DeviceStore,
  SyncEngine,
  TransportError,
} from "../src/device/index.ts";
import { nodeSqliteDriver } from "../src/device/node-sqlite.ts";
import type { PullResponse } from "../src/protocol.ts";

// A record Hum said isn't available, while a download of several pages is
// under way (#1701). The page that holds the record isn't yet the copy a
// screen reads. Invented ids.

const SITE = "site-1";
const OTHER = "site-2";
const JOB = "work_order";
type Row = { table: string; row: Record<string, unknown> };
const row = (
  table: string,
  id: string,
  version = 1,
  over: object = {},
): Row => ({
  table,
  row: {
    id,
    site_id: SITE,
    version,
    field_versions: {},
    deleted_at: null,
    ...over,
  },
});
const job = (version = 1, over: object = {}) =>
  row(JOB, "a", version, { title: `Copy ${version}`, ...over });
const note = (id: string, version = 1, over: object = {}) =>
  row("comment", id, version, { work_order_id: "a", ...over });
const DELETED = { deleted_at: "2026-12-02T00:00:00Z" };

/** A phone whose app can end and start again on the same file. */
function phone() {
  const at = join(mkdtempSync(join(tmpdir(), "hum-pages-")), "hum.db");
  let db: SqlDriver = nodeSqliteDriver(at);
  let store: DeviceStore = DeviceStore.open(db);
  let cursor = 0;
  const p = {
    get store() {
      return store;
    },
    get db() {
      return db;
    },
    page(
      more: boolean,
      rows: Row[],
      {
        asked = store.refusedRecordsNow(),
        site = SITE,
        sites = [SITE],
      }: {
        asked?: ReadonlyMap<string, number>;
        site?: string;
        sites?: string[];
      } = {},
    ) {
      store.applyPull(
        {
          sites,
          pages: [{ site_id: site, cursor: `c${++cursor}`, more, rows }],
        } as unknown as PullResponse,
        [],
        asked,
      );
    },
    refuse: (site = SITE, id = "a") => store.refuseRecord(site, JOB, id),
    restart() {
      store.close();
      db = nodeSqliteDriver(at);
      store = DeviceStore.open(db);
    },
    held: (site = SITE) => store.isRefusedRecord(site, JOB, "a"),
    title: () => store.record(JOB, "a")?.data.title,
    comments: () => store.confirmedRecords("comment").map((c) => c.id),
    marks: () =>
      db.all("SELECT key FROM sync_meta WHERE key LIKE 'refused:%'").length,
    /** Held now, and still after the app ends and starts again offline. */
    stays(held: boolean, why: string) {
      assert.equal(p.held(), held, why);
      const second = DeviceStore.open(nodeSqliteDriver(at));
      assert.equal(
        second.isRefusedRecord(SITE, JOB, "a"),
        held,
        `${why}, reopened`,
      );
      second.close();
    },
  };
  p.page(false, [job(), note("old")]);
  return p;
}

describe("a refused record while its site downloads page by page", () => {
  for (const restarts of [false, true])
    it(`is held until the whole new copy shows${restarts ? ", also over restarts" : ""}`, () => {
      const p = phone();
      const next = () => restarts && p.restart();
      p.refuse();
      p.store.startRedownload(SITE);
      p.stays(true, "asked again from the start");
      next();
      p.page(true, [job(2)]);
      p.stays(true, "the job is in, unseen");
      assert.equal(p.title(), "Copy 1");
      next();
      p.page(true, [note("new")]);
      p.stays(true, "a page without it");
      next();
      p.page(false, []);
      p.stays(false, "the swap");
      assert.equal(p.title(), "Copy 2");
      assert.deepEqual(p.comments(), ["new"]);
      assert.equal(p.marks(), 0);
    });

  it("isn't given back by a page asked for before the refusal", () => {
    for (const fresh of [true, false]) {
      const p = phone();
      if (fresh) p.store.startRedownload(SITE);
      const asked = p.store.refusedRecordsNow();
      p.refuse();
      p.page(true, [job(2)], { asked });
      p.stays(true, "in flight at the refusal");
      p.page(true, [note("new")]);
      p.page(false, []);
      p.stays(true, "later pages don't bring it");
      p.page(false, [job(3)]);
      p.stays(false, "asked for since");
    }
  });

  it("is held by a newer refusal, before the swap or with a page in flight", () => {
    for (const fresh of [true, false])
      for (const inFlight of [true, false]) {
        const p = phone();
        p.refuse();
        if (fresh) p.store.startRedownload(SITE);
        p.page(true, [job(2)]);
        const asked = p.store.refusedRecordsNow();
        p.refuse();
        p.stays(true, "refused again");
        p.page(false, inFlight ? [job(3)] : [], inFlight ? { asked } : {});
        p.stays(true, `${fresh}, ${inFlight}`);
      }
  });

  it("resumes from its saved cursor after a restart, and is given back", async () => {
    const p = phone();
    p.refuse();
    p.store.startRedownload(SITE);
    const answers = [
      { cursor: "one", more: true, rows: [job(2)] },
      null,
      { cursor: "two", more: false, rows: [note("new")] },
    ];
    const asked: unknown[] = [];
    const engine = () =>
      new SyncEngine(p.store, {
        push: async () => ({ receipts: [] }),
        pull: async ({ cursors }) => {
          asked.push(cursors[SITE]);
          const page = answers.shift();
          if (!page) throw new TransportError("no connection");
          return {
            sites: [SITE],
            pages: [{ site_id: SITE, ...page }],
          } as unknown as PullResponse;
        },
      });
    assert.equal(await engine().pull(), false);
    p.stays(true, "cut off");
    p.restart();
    assert.equal(await engine().pull(), true);
    assert.deepEqual(asked, [undefined, "one", "one"]);
    p.stays(false, "the job wasn't sent twice");
  });

  it("counts nothing from a download that was started over", () => {
    for (const restarts of [false, true]) {
      const p = phone();
      p.refuse();
      p.store.startRedownload(SITE);
      p.page(true, [job(2)]);
      p.store.startRedownload(SITE);
      if (restarts) p.restart();
      p.page(false, [note("new")]);
      assert.equal(p.title(), undefined);
      assert.equal(p.marks(), 0, "nothing here to hold");
      p.page(true, [job(3)]);
      if (!restarts) assert.equal(p.held(), true, "held while the app runs");
    }
    // Ordinary pages, then Hum refuses the cursor: the old copy still shows.
    const p = phone();
    p.refuse();
    p.page(true, [job(2)]);
    p.store.startRedownload(SITE);
    p.page(true, [note("new")]);
    p.stays(true, "started over");
  });

  it("is held when the new copy has it deleted, and the mark goes when it lacks it", () => {
    const p = phone();
    p.refuse();
    p.store.startRedownload(SITE);
    p.page(true, [job(2)]);
    p.page(false, [job(3, DELETED)]);
    p.stays(true, "deleted on a later page");
    p.page(false, [job(4)]);
    p.stays(false, "returned");
    p.refuse();
    p.store.startRedownload(SITE);
    p.page(true, [note("new")]);
    assert.equal(p.marks(), 1, "the old copy still shows");
    p.page(false, []);
    assert.equal(p.title(), undefined);
    assert.equal(p.marks(), 0);
    assert.equal(p.held(), true, "until the app ends");
  });

  it("is held between the pages of an ordinary sync, however it ends", () => {
    const p = phone();
    p.refuse();
    p.page(true, [job(2)]);
    p.stays(true, "page one, where the pull may stop");
    assert.deepEqual(p.comments(), ["old"], "Hum may have removed it since");
    p.page(false, [note("old", 2, DELETED), note("new")]);
    p.stays(false, "the last page");
    assert.deepEqual(p.comments(), ["new"]);
    p.refuse();
    p.page(false, [job(3)]);
    p.stays(false, "one page");
    p.refuse();
    p.store.confirmRecord(SITE, JOB, "a");
    p.stays(false, "Activity answers at any time");
  });

  it("is kept for a record that comes in after its refusal, mid-download", () => {
    const p = phone();
    const early = p.store.refusedRecordsNow();
    p.store.refuseRecord(SITE, JOB, "b");
    p.page(
      true,
      [row(JOB, "b"), row("comment", "b1", 1, { work_order_id: "b" })],
      {
        asked: early,
      },
    );
    p.restart();
    assert.equal(p.store.isRefusedRecord(SITE, JOB, "b"), true);
  });

  it("agrees in memory and in the file after a step that fails", () => {
    const p = phone();
    p.refuse();
    p.store.startRedownload(SITE);
    p.page(true, [job(2)]);
    const fails = (when: string, act: () => void) => {
      const run = p.db.run.bind(p.db);
      p.db.run = (sql, params) => {
        if (sql.includes(when)) throw new Error("disk full");
        return run(sql, params);
      };
      assert.throws(act, /disk full/);
      p.db.run = run;
    };
    fails("DELETE FROM assigned_bin_count_copy AS c", () => p.page(false, []));
    p.stays(true, "the swap was undone");
    assert.equal(p.title(), "Copy 1");
    fails("INSERT OR IGNORE INTO sync_redownload", () =>
      p.store.startRedownload(SITE),
    );
    p.page(false, []);
    p.stays(false, "what was received still counts");
    p.refuse();
    p.store.startRedownload(SITE);
    fails("DELETE FROM assigned_bin_count_copy AS c", () =>
      p.page(true, [job(3)]),
    );
    p.page(false, [note("new")]);
    assert.equal(p.held(), true, "a page that was undone counts for nothing");
  });

  it("goes by each site's own pages", () => {
    const p = phone();
    const theirs = {
      ...job(1),
      row: { ...job(1).row, id: "z", site_id: OTHER },
    };
    const sites = [SITE, OTHER];
    p.page(false, [theirs], { site: OTHER, sites });
    p.refuse();
    p.refuse(OTHER, "z");
    p.store.startRedownload(SITE);
    p.store.startRedownload(OTHER);
    p.store.applyPull(
      {
        sites,
        pages: [
          { site_id: SITE, cursor: "x", more: true, rows: [job(2)] },
          {
            site_id: OTHER,
            cursor: "y",
            more: false,
            rows: [{ ...theirs, row: { ...theirs.row, version: 2 } }],
          },
        ],
      } as unknown as PullResponse,
      [],
      p.store.refusedRecordsNow(),
    );
    p.stays(true, "its site isn't all here");
    assert.equal(p.store.isRefusedRecord(OTHER, JOB, "z"), false);
    p.page(false, [], { sites: [OTHER] });
    assert.equal(p.marks(), 0, "the site left");
  });

  it("holds a company-wide record, which shows at once, until the site is complete", () => {
    const p = phone();
    const part = (version: number): Row => ({
      table: "part",
      row: {
        id: "p",
        organisation_id: "o",
        version,
        field_versions: {},
        deleted_at: null,
      },
    });
    p.page(false, [part(1)]);
    p.store.refuseRecord(SITE, "part", "p");
    p.store.startRedownload(SITE);
    p.page(true, [part(2)]);
    assert.equal(p.store.record("part", "p")?.version, 2);
    assert.equal(p.store.isRefusedRecord(SITE, "part", "p"), true);
    p.page(false, []);
    assert.equal(p.store.isRefusedRecord(SITE, "part", "p"), false);
  });

  it("counts no company-wide record from a download started over", () => {
    const part = {
      table: "part",
      row: {
        id: "p",
        organisation_id: "o",
        version: 1,
        field_versions: {},
        deleted_at: null,
      },
    };
    for (const restarts of [false, true]) {
      const p = phone();
      p.store.refuseRecord(SITE, "part", "p");
      p.page(true, [part]);
      p.store.startRedownload(SITE);
      if (restarts) p.restart();
      p.page(false, []);
      assert.ok(p.store.record("part", "p"), "it skips the staged copy");
      assert.equal(p.store.isRefusedRecord(SITE, "part", "p"), true);
    }
  });

  it("is held through a restore's download, where received pages count anew", () => {
    const p = phone();
    p.store.beginSession("copy-1");
    p.refuse();
    p.page(true, [job(2)]);
    p.store.beginSession("copy-2");
    assert.deepEqual(
      p.db
        .all<{ value: string }>(
          "SELECT value FROM sync_meta WHERE key LIKE 'refused:%'",
        )
        .map((mark) => mark.value),
      ['["work_order","a"]'],
    );
    p.page(true, [note("new")]);
    p.stays(true, "wiped, and part of it back");
    p.page(true, [job(1)]);
    p.stays(true, "the job is back, not all of it");
    p.page(false, []);
    p.stays(false, "all of it");
  });

  it("queues no comment while pages come in, and sends what waited as it was", () => {
    const p = phone();
    const fields = { work_order_id: "a", body: "On my way" };
    p.store.create("comment", SITE, fields);
    const waiting = () => JSON.stringify(p.store.outbox());
    const before = waiting();
    p.refuse();
    p.store.startRedownload(SITE);
    p.page(true, [job(2)]);
    assert.throws(() => p.store.create("comment", SITE, fields));
    p.restart();
    assert.throws(() => p.store.create("comment", SITE, fields));
    p.page(false, []);
    assert.equal(waiting(), before);
    p.store.create("comment", SITE, fields);
    assert.equal(p.store.oldestQueuedPerRecord(9).length, 2);
  });

  it("never shows a row from before the refusal, in any order of steps", () => {
    let seed = 1701;
    const any = (n: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % n;
    };
    let lifted = 0;
    let shown = 0;
    for (let run = 0; run < 150; run++) {
      const p = phone();
      // Every row says how many refusals there had been when it was asked for.
      let refusals = 0;
      let version = 1;
      let asked = { marks: p.store.refusedRecordsNow(), refusals };
      const steps: string[] = [];
      const said = (at: number) => ({ asked_after: at });
      for (let step = 0; step < 14; step++) {
        const what = any(8);
        steps.push(String(what));
        if (what === 0) {
          p.refuse();
          refusals += 1;
        } else if (what === 1) p.store.startRedownload(SITE);
        else if (what === 2) {
          p.restart();
          asked = { marks: p.store.refusedRecordsNow(), refusals };
        } else if (what === 3)
          asked = { marks: p.store.refusedRecordsNow(), refusals };
        else {
          if (what > 4)
            asked = { marks: p.store.refusedRecordsNow(), refusals };
          version += 1;
          const by = said(asked.refusals);
          const more = any(3) > 0;
          // The last page of a site says what became of every old comment.
          const rows = [
            ...(any(2)
              ? [job(version, { ...by, ...(any(5) ? {} : DELETED) })]
              : []),
            ...(more ? [] : [note("old", version, { ...by, ...DELETED })]),
          ];
          p.page(more, rows, { asked: asked.marks });
        }
        const { store } = p;
        const seen = [
          store.record(JOB, "a"),
          ...store.confirmedRecords("comment"),
        ];
        const stale = seen.some(
          (r) =>
            r &&
            !r.data.deleted_at &&
            Number(r.data.asked_after ?? 0) < refusals,
        );
        if (refusals && stale) {
          shown += 1;
          assert.equal(p.held(), true, `run ${run}: ${steps.join(" ")}`);
        } else if (refusals && !p.held()) lifted += 1;
      }
    }
    assert.ok(
      shown > 100 && lifted > 100,
      `${shown} held, ${lifted} given back`,
    );
  });
});
