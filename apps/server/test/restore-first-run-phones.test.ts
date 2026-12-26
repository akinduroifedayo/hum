import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { createRecord, migrationFiles, updateRecord, withActor } from "@hum/db";
import {
  type AuditPage,
  parseImportPreview,
  parseImportReport,
  parseImportUndo,
  SESSION_STATUS_PATH,
  sitePhotoTime,
} from "@hum/session";
import {
  mediaDigest,
  type PullResponse,
  type PushResponse,
  sha256,
} from "@hum/sync";
import pg from "pg";
import { authApi } from "../../mobile/src/auth/api.ts";
import { newProfile } from "../../mobile/src/auth/profile.ts";
import { settledLoss } from "../../mobile/src/auth/session-loss.ts";
import { exported, server } from "./restore-fixture.ts";
import { appOn, type Hum, Phone, signInAgain } from "./restore-phone.ts";
import { field, type Restored, restored } from "./restore-stack.ts";
import {
  noCloseOutRequired,
  PASSWORD,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// Phones that come back to a Hum restored from a full export at first run
// (#1487): two real processes on their own cluster, and the phone's own store
// and engine over HTTP.

const PART = 64 * 1024;
const RESTORED = { error: "session_ended", restored: true };
const online: Phone["wire"] = (_path, go) => go();
const lost = (): never => {
  throw new Error("connection lost");
};

/**
 * What happens to one phone, in the order it happens. The first `yield` ends
 * what goes into the export, the second what the old Hum still took after it.
 * The rest runs on the restored Hum.
 */
type Story = AsyncGenerator<void, void, Restored>;

describe("phones and a full export restored at first run (#1487)", {
  timeout: 170_000,
}, () => {
  let h: SyncHarness;
  let dir = "";
  let old: Hum;
  let mill = "";
  let yard = "";
  let bay = "";
  let order = "";
  let ada = "";
  let ivo = "";
  let madeAt = "";
  let back: Restored;
  /** Calls at the new Hum's address before and while it loads the export. */
  const during: Parameters<typeof restored>[3] = {};
  const closing: Array<() => unknown> = [];
  const t = { after: (close: () => unknown) => void closing.unshift(close) };

  async function phoneOf(name: string, sites = [mill]) {
    const id = await h.person(name);
    await withActor(h.pool, h.admin, async (tx) => {
      for (const site_id of sites)
        await createRecord(tx, "site_member", {
          site_id,
          person_id: id,
          roles: ["Planner"],
        });
    });
    const email = `${name.toLowerCase().replace(/\W+/g, ".")}@example.test`;
    const p = new Phone(dir, { id, email }, old);
    t.after(() => p.store.close());
    return p;
  }
  const asset = (name: string) =>
    withActor(
      h.pool,
      h.admin,
      async (tx) =>
        (
          await createRecord(tx, "asset", {
            site_id: mill,
            location_id: bay,
            name,
          })
        ).id,
    );
  const rename = (id: string, name: string) =>
    withActor(h.pool, h.admin, (tx) => updateRecord(tx, "asset", id, { name }));

  /** A photo of three parts on the work order, waiting on the phone. */
  async function takePhoto(p: Phone) {
    const bytes = randomBytes(2 * PART + 41);
    const path = join(dir, `${randomUUID()}.jpg`);
    await writeFile(path, bytes);
    const parts = [0, 1, 2].map((i) =>
      sha256(bytes.subarray(i * PART, (i + 1) * PART)),
    );
    const { media_id } = p.store.attachMedia({
      siteId: mill,
      recordTable: "work_order",
      recordId: order,
      path,
      fields: {
        kind: "photo",
        mime_type: "image/jpeg",
        byte_size: bytes.length,
        part_size: PART,
        part_count: 3,
        duration_ms: null,
        digest: mediaDigest(parts),
      },
    });
    return { id: media_id, bytes };
  }
  /** Sends one part of the photos on the phone, then loses the connection. */
  async function sendOnePart(p: Phone) {
    let parts = 0;
    p.wire = (path, go) =>
      /\/parts\/\d/.test(path) && ++parts > 1 ? lost() : go();
    assert.equal(await p.engine.uploadMedia(), false);
    p.wire = online;
  }

  const trail = async (pool: pg.Pool, id: string, action: string) =>
    (
      await pool.query(
        "SELECT FROM audit_entry WHERE record_id = $1 AND action = $2",
        [id, action],
      )
    ).rowCount;
  const nameOf = async (pool: pg.Pool, id: string) =>
    (await pool.query("SELECT name FROM asset WHERE id = $1", [id])).rows[0]
      .name;
  const conflictsOn = async (pool: pg.Pool, id: string) =>
    (
      await pool.query(
        `SELECT route, status, client_value, server_value FROM sync_conflict
         WHERE record_id = $1 ORDER BY sync_seq`,
        [id],
      )
    ).rows;
  const identity = async (pool: pg.Pool) =>
    (await pool.query("SELECT id FROM sync_epoch")).rows[0].id;
  /** Keeps every answer to a push, and loses the first when told to. */
  function pushes(p: Phone, { loseFirst = false } = {}) {
    const answers: PushResponse[] = [];
    p.wire = async (path, go) => {
      const res = await go();
      if (path !== "/api/sync/push") return res;
      answers.push((await res.clone().json()) as PushResponse);
      return loseFirst && answers.length === 1 ? lost() : res;
    };
    return answers;
  }
  /** Each answer's outcome for one change, and whether it was sent before. */
  const outcomes = (answers: PushResponse[], change: string) =>
    answers.flatMap(({ receipts }) =>
      receipts
        .filter((r) => r.change_id === change)
        .map((r) => (r.replayed ? `${r.outcome}, replayed` : r.outcome)),
    );
  const queued = (p: Phone) => p.store.outbox().map(({ change }) => change);
  const marks = (p: Phone) =>
    queued(p).map((change) => change.before_restore ?? false);
  const clash = (mine: string, theirs: string) => ({
    route: "conflict_inbox",
    status: "open",
    client_value: mine,
    server_value: theirs,
  });

  async function call(path: string, body?: unknown) {
    const res = await h.app.request(`/api/sites/${mill}/imports${path}`, {
      method: body ? "POST" : "GET",
      headers: { ...h.bearer(ada), "content-type": "application/json" },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    assert.ok(res.ok, `${path} ${res.status}`);
    return res.json();
  }
  /** Imports assets, and says how to undo that. */
  async function importAssets(...names: string[]) {
    const send = {
      file_name: "assets.csv",
      file: Buffer.from(
        ["ID,Name,Location", ...names.map((n, i) => `A${i},${n},Bay`)].join(
          "\n",
        ),
      ).toString("base64"),
      mapping: {
        kind: "asset",
        columns: [null, "name", "location"],
        identify: 0,
      },
    };
    const { digest } = parseImportPreview(await call("/preview", send));
    const made = parseImportReport(
      await call("", { ...send, id: randomUUID(), digest }),
    );
    return {
      ids: names.map((_, i) => {
        const id = made.outcomes.find(
          (o) => o.source_id === `A${i}`,
        )?.record_id;
        assert.ok(id);
        return id;
      }),
      async undo() {
        const ready = parseImportUndo(await call(`/${made.id}/undo`));
        assert.ok(ready.state === "ready");
        await call(`/${made.id}/undo`, { digest: ready.digest });
      },
    };
  }

  const stories: Record<string, () => Story> = {
    async *"ends the old session, tells its own phone alone why, and keeps the queue"() {
      const p = await phoneOf("Tess Reed");
      const other = await phoneOf("Omar Field");
      const early = await phoneOf("Lena Marsh");
      await p.signIn();
      await other.signIn();
      await early.signIn({ old: true });
      const valve = await asset("Valve");
      for (const each of [p, other, early]) await each.engine.pull();
      yield;
      p.store.update("asset", valve, { name: "Steam valve" });
      early.store.update("asset", valve, { name: "Check valve" });
      const mine = queued(p);
      const stale = other.credentials.identity;

      const { c, url } = yield;
      p.hum = early.hum = { url, send: fetch };
      await signInAgain(other, back);
      const written = async () =>
        (
          await c.admin.query(
            `SELECT (SELECT count(*) FROM audit_entry) AS trail,
                    (SELECT count(*) FROM sync_change) AS changes,
                    (SELECT count(*) FROM auth_session) AS sessions`,
          )
        ).rows;
      const before = await written();
      /** The one answer to every call a phone makes with these. */
      async function answer(as: Phone["credentials"]) {
        const answers = [
          await p.ask("GET", "/api/session", undefined, as),
          await p.ask("GET", SESSION_STATUS_PATH, undefined, as),
          await p.ask("POST", "/api/sync/pull", { cursors: {} }, as),
          await p.ask("POST", "/api/sync/push", { changes: mine }, as),
        ];
        for (const each of answers) assert.deepEqual(each, answers[0]);
        assert.equal(answers[0]?.status, 401);
        return answers[0]?.body;
      }
      const theirs = other.credentials;
      const signedOut = { error: "signed_out" };
      assert.deepEqual(await answer(p.credentials), RESTORED);
      assert.deepEqual(
        await answer({ ...theirs, identity: p.credentials.identity }),
        signedOut,
      );
      assert.deepEqual(
        await answer({ ...p.credentials, identity: theirs.identity }),
        signedOut,
      );
      assert.deepEqual(await answer({ ...theirs, identity: stale }), RESTORED);
      assert.deepEqual(await answer(early.credentials), signedOut);
      assert.equal(await p.engine.push(), false);
      assert.deepEqual(await written(), before);
      assert.deepEqual(queued(p), mine);

      await signInAgain(p, back);
      assert.deepEqual(marks(p), [true]);
      await p.engine.syncUntilDrained();
      const { rows } = await c.admin.query(
        "SELECT device_id FROM sync_change WHERE change_id = $1",
        [mine[0]?.change_id],
      );
      assert.deepEqual(rows, [{ device_id: p.device_id }]);
      // The updated app has no identity to compare, but Hum refuses its cursor.
      await signInAgain(early, back);
      assert.deepEqual(marks(early), [false]);
      await early.engine.pull();
      assert.deepEqual(marks(early), [true]);
      await early.engine.syncUntilDrained();
      assert.deepEqual(await conflictsOn(c.admin, valve), [
        clash("Steam valve", "Valve"),
        clash("Check valve", "Valve"),
      ]);
    },

    async *"sends nothing until the last page of every site is in"() {
      const p = await phoneOf("Nora Lind", [mill, yard]);
      const crane = await asset("Crane");
      await p.signIn();
      await p.engine.pull();
      yield;
      p.store.update("asset", crane, { name: "Gantry crane" });
      const photo = await takePhoto(p);

      const { c } = yield;
      await signInAgain(p, back);
      const downloaded: string[] = [];
      const sites: string[][] = [];
      while (p.store.restorePending()) {
        let calls = 0;
        p.wire = async (_path, go) => {
          if (++calls > 1) return lost();
          const res = await go();
          const { pages } = (await res.clone().json()) as PullResponse;
          sites.push(pages.flatMap((s) => (s.more ? [] : s.site_id)).sort());
          for (const { rows } of pages)
            downloaded.push(...rows.map((r) => `${r.table} ${r.row.id}`));
          return res;
        };
        assert.equal(await p.engine.push(), false);
        if (!p.store.restorePending()) break;
        assert.equal(await p.engine.uploadMedia(), false);
        assert.deepEqual(new Set(p.calls), new Set(["/api/sync/pull"]));
        p.reopen();
        assert.equal(queued(p).length, 2);
      }
      // The small site was whole at once, the large one after three pages.
      assert.deepEqual(sites, [[mill], [mill], [mill, yard].sort()]);
      assert.equal(new Set(downloaded).size, downloaded.length);
      assert.equal(p.calls.at(-1), "/api/sync/push");

      p.wire = online;
      await p.engine.syncUntilDrained();
      assert.equal(await nameOf(c.admin, crane), "Crane");
      assert.deepEqual(await conflictsOn(c.admin, crane), [
        clash("Gantry crane", "Crane"),
      ]);
      assert.deepEqual(
        await p.download(`/api/media/${photo.id}/content`),
        photo.bytes,
      );
    },

    async *"finishes a photo the export holds half of, and one it never saw"() {
      const p = await phoneOf("Iris Holt");
      await p.signIn();
      await p.engine.pull();
      const half = await takePhoto(p);
      assert.equal(await p.engine.push(), true);
      await sendOnePart(p);
      yield;
      const unseen = await takePhoto(p);
      assert.equal(await p.engine.push(), true);
      assert.equal(p.store.pendingCount(), 0);
      await sendOnePart(p);

      const { c } = yield;
      await signInAgain(p, back);
      await p.engine.syncUntilDrained();
      for (const [photo, sent] of [
        [half, 2],
        [unseen, 3],
      ] as const) {
        const content = `/api/media/${photo.id}/content`;
        assert.deepEqual(await p.download(content), photo.bytes);
        const parts = p.calls.filter((path) =>
          path.startsWith(`/api/media/${photo.id}/parts/`),
        );
        assert.equal(parts.length, sent);
        assert.equal(await trail(c.admin, photo.id, "create"), 1);
      }
    },

    async *"asks a person about an edit whose restored value differs, and only then"() {
      const p = await phoneOf("Ruth Penn");
      const pump = await asset("Pump");
      const fan = await asset("Fan");
      const { ids, undo } = await importAssets("Belt", "Chain");
      const [belt = "", chain = ""] = ids;
      await p.signIn();
      await p.engine.pull();
      p.store.update("asset", belt, { name: "Wide belt" });
      p.store.update("asset", chain, { name: "Chain" });
      await undo();
      yield;
      for (const id of [pump, fan])
        for (const name of ["Second name", "Third name"])
          await rename(id, name);
      await p.engine.pull();
      p.store.update("asset", pump, { name: "Phone's pump" });
      p.store.update("asset", fan, { name: "Fan" });
      const bases = queued(p).map((change) => change.base.name);
      assert.deepEqual(bases, [0, 0, 3, 3]);

      const { c } = yield;
      const stored = async () =>
        (
          await c.admin.query(
            `SELECT to_jsonb(a) AS row,
                    (SELECT count(*) FROM audit_entry WHERE record_id = a.id) AS trail
             FROM asset a WHERE id = ANY($1) ORDER BY id`,
            [[belt, chain, pump]],
          )
        ).rows;
      const before = await stored();
      assert.equal(before.filter(({ row }) => row.deleted_at).length, 2);
      await signInAgain(p, back);
      await p.engine.syncUntilDrained();
      assert.deepEqual(await stored(), before);
      assert.equal(await nameOf(c.admin, fan), "Fan");
      const about = [pump, fan, belt, chain].map((id) =>
        conflictsOn(c.admin, id),
      );
      assert.deepEqual(await Promise.all(about), [
        [clash("Phone's pump", "Pump")],
        [],
        [clash("Wide belt", "Belt")],
        [],
      ]);
    },

    async *"writes a change once when its answer was lost, before the export or after it"() {
      const p = await phoneOf("Marek Dale");
      await p.signIn();
      await p.engine.pull();
      const exportedOne = p.store.create("location", mill, { name: "Pit" });
      pushes(p, { loseFirst: true });
      assert.equal(await p.engine.push(), false);
      yield;
      const later = p.store.create("location", mill, { name: "Loft" });

      const { c } = yield;
      await signInAgain(p, back);
      const answers = pushes(p, { loseFirst: true });
      assert.equal(await p.engine.push(), false);
      assert.equal(p.store.pendingCount(), 2);
      p.reopen();
      await p.engine.syncUntilDrained();
      assert.deepEqual(outcomes(answers, exportedOne.change_id), [
        "applied, replayed",
        "applied, replayed",
      ]);
      assert.deepEqual(outcomes(answers, later.change_id), [
        "applied",
        "applied, replayed",
      ]);
      for (const { record_id } of [exportedOne, later])
        assert.equal(await trail(c.admin, record_id, "create"), 1);
    },

    async *"keeps a queue through a second restore and applies nothing twice"() {
      const p = await phoneOf("Gail Stone");
      const mixer = await asset("Mixer");
      await p.signIn();
      await p.engine.pull();
      yield;
      p.store.update("asset", mixer, { name: "Dough mixer" });
      const made = p.store.create("location", mill, { name: "Annex" });

      const { c } = yield;
      await signInAgain(p, back);
      const first = pushes(p, { loseFirst: true });
      assert.equal(await p.engine.push(), false);
      const unsent = p.store.create("location", mill, { name: "Attic" });
      assert.deepEqual(marks(p), [true, true, false]);

      const pool = new pg.Pool({ connectionString: c.appUrl });
      const path = join(dir, "second.zip");
      const { manifest } = await exported(pool, h.admin, path);
      await pool.end();
      const next = await restored(t, await readFile(path), ivo);
      await signInAgain(p, next);
      assert.deepEqual(marks(p), [true, true, true]);
      const second = pushes(p);
      await p.engine.syncUntilDrained();
      assert.deepEqual(outcomes(first, made.change_id), ["applied"]);
      assert.deepEqual(outcomes(second, made.change_id), ["applied, replayed"]);
      assert.deepEqual(outcomes(second, unsent.change_id), ["applied"]);
      for (const { record_id } of [made, unsent])
        assert.equal(await trail(next.c.admin, record_id, "create"), 1);
      assert.deepEqual(await conflictsOn(next.c.admin, mixer), [
        clash("Dough mixer", "Mixer"),
      ]);
      const ids = [h.pool, c.admin, next.c.admin].map(identity);
      assert.equal(new Set(await Promise.all(ids)).size, 3);

      // Each restore is in the trail with its own Admin and its own point.
      const trails = [
        [mill, "Europe/Berlin"],
        [yard, "Asia/Tokyo"],
      ].map(async ([site, zone = ""]) => {
        const { body } = await next.admin.send(
          "GET",
          `sites/${site}/audit?kind=Settings`,
        );
        const { entries } = body as AuditPage;
        assert.deepEqual(
          entries
            .filter((e) => e.action === "Restored from an export")
            .map((e) => [e.actorName, e.fields[0]?.after]),
          [
            ["Ivo West", sitePhotoTime(manifest.made_at, zone)],
            ["Ada Admin", sitePhotoTime(madeAt, zone)],
          ],
        );
      });
      await Promise.all(trails);
    },

    async *"loses nothing when the phone calls before the export is back"() {
      const p = await phoneOf("Vera Moss");
      const press = await asset("Press");
      const view = await p.signIn();
      await p.engine.pull();
      yield;
      p.store.update("asset", press, { name: "Coil press" });
      const photo = await takePhoto(p);
      const kept = new Map<string, Uint8Array>();
      const app = appOn(p, view, {
        text: (name) => {
          const bytes = kept.get(name);
          return bytes ? Buffer.from(bytes).toString() : null;
        },
        write: async (name, bytes) => void kept.set(name, bytes),
        remove: (name) => void kept.delete(name),
      });
      await app.notes().enqueue({
        noteId: randomUUID(),
        documentId: randomUUID(),
        documentTitle: "Bearing sheet",
        owner: { kind: "work_order", id: order, name: "Grease the bearings" },
        versionId: randomUUID(),
        versionNumber: 1,
        note: "Page 2 names the old grease",
        siteCode: "S1",
        authorName: "Vera Moss",
      });
      await app.notes().markQueued();
      const holds = async () => ({
        queue: queued(p),
        photos: p.store.mediaOn("work_order", order),
        notes: app.notes().all(),
        device: await app.storage.deviceId(),
      });
      const held = await holds();
      const told: unknown[] = [];
      const visit = async (url: string) => {
        const empty = async () => {
          const setup = await fetch(`${url}/api/setup`);
          return field(await setup.json(), "state") === "new";
        };
        p.hum = { url, send: fetch };
        const seen = await p.ask("GET", "/api/session");
        if (await empty()) told.push([seen.status, seen.body]);
        const { token } = p.credentials;
        const early = await p.ask("GET", "/api/session", undefined, { token });
        assert.deepEqual(early.body, { error: "signed_out" });
        assert.equal(await p.engine.push(), false);
        assert.equal(await p.engine.pull(), false);
        const refused = await p.ask("POST", "/api/auth/sign-in", {
          email: p.person.email,
          password: PASSWORD,
          client: "phone",
          device_id: p.device_id,
        });
        assert.deepEqual(refused, {
          status: 401,
          body: { error: "wrong_details" },
        });

        // The app: asked for a sign-in, and silent from then on.
        await app.signedInAt(url);
        const profile = newProfile(url, view);
        const screen = await app.open();
        const waiting = await empty();
        // Only a restore that committed during this visit is said to be back.
        assert.deepEqual(
          screen,
          waiting || screen.kind === "sign-in"
            ? {
                kind: "sign-in",
                server: null,
                profile,
                email: p.person.email,
                notice: null,
              }
            : {
                kind: "session-ended",
                profile: { ...profile, ended: "restored" },
              },
        );
        p.calls = [];
        assert.deepEqual(await app.open(), screen);
        assert.deepEqual(p.calls, []);
        assert.deepEqual(await holds(), held);
        assert.equal(p.store.restorePending(), false);
        return waiting;
      };
      during.empty = async (url) => assert.ok(await visit(url));
      during.loading = async (url) => {
        while (await visit(url));
      };

      const { c, url } = yield;
      assert.ok(told.length > 1);
      for (const seen of told)
        assert.deepEqual(seen, [401, { error: "signed_out" }]);

      // The export came back between the app's first answer and its second.
      assert.equal(
        await settledLoss(
          "signed_out",
          newProfile(url, view),
          p.credentials.token,
          authApi(url),
        ),
        "restored",
      );
      await signInAgain(p, back);
      assert.deepEqual(marks(p), [true, true]);
      assert.deepEqual(app.notes().all(), held.notes);
      await app.notes().replay(async () => assert.fail("sent a note early"));
      await p.engine.syncUntilDrained();
      assert.ok(
        p.calls.indexOf("/api/sync/push") > p.calls.indexOf("/api/sync/pull"),
      );
      assert.deepEqual(await conflictsOn(c.admin, press), [
        clash("Coil press", "Press"),
      ]);
      assert.equal(await trail(c.admin, photo.id, "create"), 1);
      assert.deepEqual(
        await p.download(`/api/media/${photo.id}/content`),
        photo.bytes,
      );
    },
  };

  const running = new Map<string, Story>();
  before(async () => {
    server.migrations = migrationFiles();
    dir = await mkdtemp(join(tmpdir(), "hum-first-run-phones-"));
    t.after(() => rm(dir, { recursive: true, force: true }));
    h = await startSyncHarness();
    t.after(() => h.close());
    old = { url: "http://hum.test", send: async (u, i) => h.app.request(u, i) };
    ada = (await h.signIn(h.admin)).token;
    ivo = await h.person("Ivo West", "Admin");
    mill = (await h.createSite("Birch Mill", [])).id;
    yard = (await h.createSite("Rail Yard", [], [], "Asia/Tokyo")).id;
    await noCloseOutRequired(h.pool, mill);
    await withActor(h.pool, h.admin, async (tx) => {
      const place = { site_id: mill, name: "Bay" };
      bay = (await createRecord(tx, "location", place)).id;
      order = (
        await createRecord(tx, "work_order", {
          site_id: mill,
          location_id: bay,
          title: "Grease the bearings",
          work_type: "inspection",
          urgency: "normal",
          priority: 3,
          target_from: new Date(),
          finish_by: new Date(Date.now() + 7 * 24 * 3600 * 1000),
        })
      ).id;
      for (let i = 0; i < 1100; i++)
        await createRecord(tx, "location", {
          site_id: yard,
          name: `Track ${i}`,
        });
    });
    for (const [name, story] of Object.entries(stories)) {
      const steps = story();
      await steps.next();
      running.set(name, steps);
    }
    const path = join(dir, "export.zip");
    madeAt = (await exported(h.appPool, h.admin, path)).manifest.made_at;
    for (const steps of running.values()) await steps.next();
    back = await restored(t, await readFile(path), h.admin, during);
  });
  after(async () => {
    for (const close of closing) await close();
  });

  for (const name of Object.keys(stories))
    it(name, async () => {
      assert.ok((await running.get(name)?.next(back))?.done);
    });

  it("keeps the Admin who restored it signed in", async () => {
    const { status, body } = await back.admin.send("GET", "session");
    assert.equal(status, 200);
    assert.equal(field(body, "person", "id"), h.admin);
  });

  it("treats a Hum set up without a restore as it always did", async () => {
    const p = await phoneOf("Paula Finch");
    const early = await phoneOf("Dan Ridge");
    const lathe = await asset("Lathe");
    const drill = await asset("Drill");
    const saw = await asset("Saw");
    await p.signIn();
    await early.signIn({ old: true });
    assert.equal(p.store.restorePending(), false);
    await p.engine.pull();
    await early.engine.pull();
    p.store.update("asset", lathe, { name: "Big lathe", make: "Norvane" });
    p.store.update("asset", saw, { name: "Band saw" });
    p.store.update("asset", drill, { name: "Pillar drill" });
    early.store.update("asset", drill, { name: "Bench drill" });
    await rename(lathe, "Long lathe");
    await rename(saw, "Table saw");
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "asset", drill, { make: "Norvane" }),
    );
    // Signing in again changes nothing, and neither does updating the app.
    await p.signIn();
    await early.signIn();
    assert.deepEqual(
      [marks(p), marks(early)],
      [[false, false, false], [false]],
    );
    const rows: number[] = [];
    early.wire = async (path, go) => {
      const res = await go();
      if (path === "/api/sync/pull") {
        const { pages } = (await res.clone().json()) as PullResponse;
        rows.push(...pages.map((page) => page.rows.length));
      }
      return res;
    };
    assert.equal(await early.engine.pull(), true);
    assert.deepEqual(marks(early), [false]);
    assert.equal(early.store.restorePending(), false);
    assert.ok(rows.reduce((sum, n) => sum + n) < 10, String(rows));

    const answers = pushes(p);
    await p.engine.syncUntilDrained();
    assert.deepEqual(
      answers.flatMap((a) => a.receipts.map((r) => r.outcome)).sort(),
      ["applied", "conflict", "merged"],
    );
    assert.deepEqual(await conflictsOn(h.pool, lathe), [
      clash("Big lathe", "Long lathe"),
    ]);
    assert.deepEqual(await conflictsOn(h.pool, saw), [
      clash("Band saw", "Table saw"),
    ]);
    assert.equal(await nameOf(h.pool, drill), "Pillar drill");
    assert.equal((await p.ask("GET", "/api/session")).status, 200);
  });
});
