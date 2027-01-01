import assert from "node:assert/strict";
import { type ChildProcess, fork } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import { storeFileName } from "../src/sync/person-store.ts";
import type { Phone, Seen, SignInOptions } from "./activity-lifecycle-phone.ts";

// Whether "not available" outlives a session on a phone (#1701): signing out,
// a restart and a connection that comes and goes, on a store that is a real
// file, against a running Hum on PostgreSQL. Invented data.

const { startSyncHarness, services } = await import(
  "../../server/test/sync-harness.ts" as string
);
const { serve } = await import(
  "../../server/node_modules/@hono/node-server/dist/index.mjs" as string
);
const { createApp } = await import("../../server/src/app.ts" as string);
const { createRecord, removeRecord, restoreRecord, updateRecord, withActor } =
  await import("../../../packages/db/src/index.ts" as string);

// Shares one Hum: each test has its own person, site and phone file.
const phones: ChildProcess[] = [];
/** A phone in a new process, on the store files it is told. */
function phone(): Phone & { kill: () => Promise<void> } {
  const child = fork(new URL("./activity-lifecycle-phone.ts", import.meta.url));
  phones.push(child);
  let n = 0;
  const waiting = new Map<number, (said: never) => void>();
  child.on("message", (said: { n: number }) => {
    waiting.get(said.n)?.(said as never);
    waiting.delete(said.n);
  });
  return new Proxy({} as Phone & { kill: () => Promise<void> }, {
    get: (_, name: string) =>
      name === "then"
        ? undefined
        : name === "kill"
          ? async () => {
              const over = once(child, "exit");
              child.kill("SIGKILL");
              await over;
            }
          : (...args: unknown[]) =>
              new Promise((resolve, reject) => {
                waiting.set(++n, ({ value, error }: never) =>
                  error ? reject(new Error(error)) : resolve(value),
                );
                child.send({ n, name, args });
              }),
  });
}

const SAID = "Bearing is noisy";
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

describe("a record that isn't available, across sessions on one phone", () => {
  // biome-ignore lint/suspicious/noExplicitAny: the server's harness, untyped here
  let h: any;
  // biome-ignore lint/suspicious/noExplicitAny: the server's listener, untyped here
  let listener: any;
  let base = "";
  let folder = "";
  let mina = "";
  let site = "";
  let order = "";
  let other = "";
  let member = "";
  let people = 0;

  const asAdmin = <T>(run: (tx: unknown) => Promise<T>): Promise<T> =>
    withActor(h.pool, h.admin, run);
  const commentOn = (work_order_id: string, body: string) =>
    asAdmin(async (tx) => {
      const id = randomUUID();
      await createRecord(tx, "comment", {
        id,
        site_id: site,
        work_order_id,
        to_requester: false,
      });
      for (const [number, kind, words] of [
        [1, "post", `${body}?`],
        [2, "edit", body],
      ] as const)
        await createRecord(tx, "comment_version", {
          id: number === 1 ? id : randomUUID(),
          site_id: site,
          comment_id: id,
          number,
          kind,
          body: words,
          mentions: "[]",
        });
      await createRecord(tx, "media", {
        id: randomUUID(),
        site_id: site,
        comment_id: id,
        work_order_id,
        kind: "photo",
        mime_type: "image/jpeg",
        byte_size: 4,
        part_size: 65_536,
        part_count: 1,
        digest: "0".repeat(64),
      });
      return id as string;
    });
  const joins = async (person: string) =>
    (
      await asAdmin(
        (tx) =>
          createRecord(tx, "site_member", {
            site_id: site,
            person_id: person,
            roles: ["Manager"],
          }) as Promise<{ id: string }>,
      )
    ).id;
  const leaves = (id: string) =>
    asAdmin((tx) => removeRecord(tx, "site_member", id));
  const returns = (id: string) =>
    asAdmin((tx) => restoreRecord(tx, "site_member", id));
  const given = async (
    person = mina,
    over: Partial<SignInOptions> = {},
  ): Promise<SignInOptions> => ({
    base,
    token: (await h.signIn(person)).token,
    file: join(folder, storeFileName(base, person)),
    personId: person,
    siteId: site,
    ...over,
  });

  before(async () => {
    h = await startSyncHarness();
    const { relay: _, ...rest } = services(h.appPool);
    const app = createApp({
      checkDatabase: async () => ({ version: "test" }),
      services: rest,
    });
    listener = serve({ fetch: app.fetch, port: 0, hostname: "127.0.0.1" });
    if (!listener.listening) await once(listener, "listening");
    base = `http://127.0.0.1:${listener.address().port}`;
  });
  beforeEach(async () => {
    folder = mkdtempSync(join(tmpdir(), "hum-lifecycle-"));
    mina = await h.person(`Mina Park ${++people}`);
    site = (await h.createSite("North Works", [])).id;
    member = await joins(mina);
    [order, other] = await asAdmin(async (tx) => {
      const { id: location_id } = await createRecord(tx, "location", {
        site_id: site,
        name: "Bay 2",
      });
      const ids: string[] = [];
      for (const title of ["Example job", "Another job"])
        ids.push(
          (
            await createRecord(tx, "work_order", {
              site_id: site,
              location_id,
              title,
              work_type: "corrective",
              urgency: "normal",
              priority: 3,
              target_from: new Date(),
              finish_by: new Date(Date.now() + 86_400_000),
            })
          ).id,
        );
      return ids as [string, string];
    });
    await commentOn(order, SAID);
    await commentOn(other, "Belt slips");
  });
  afterEach(() => {
    for (const child of phones.splice(0)) child.kill("SIGKILL");
  });
  after(async () => {
    listener?.closeAllConnections();
    await new Promise((done) => listener?.close(done) ?? done(null));
    await h?.close();
  });

  /** Signed in and synced, with the record's Activity on screen. */
  async function reading(over: Partial<SignInOptions> = {}) {
    const p = phone();
    await p.signIn(await given(mina, over));
    assert.equal(await p.sync(), "synced");
    await p.open(order);
    const seen = await p.look();
    assert.deepEqual(seen.comments, [SAID]);
    return p;
  }
  /** Hum refuses the record, and the sync that would say why gets no answer. */
  async function refused() {
    const p = await reading();
    await leaves(member);
    await p.net({ sync: "held" });
    let seen = await p.again();
    for (let i = 0; i < 100 && !seen.gone; i++) {
      await pause(20);
      seen = await p.look();
    }
    nothing(seen, "refused");
    return p;
  }
  const nothing = (seen: Seen, why: string) =>
    assert.deepEqual(
      [seen.comments, seen.photos, seen.history, seen.count, seen.entries],
      [[], 0, 0, null, 0],
      `${why}: ${JSON.stringify(seen)}`,
    );

  /** Nothing Hum had confirmed at first paint, nor after. */
  const holds = async (p: Phone, why: string) => {
    nothing(await p.open(order), `${why}, first paint`);
    nothing(await p.look(), why);
  };
  /** The unrelated record reads as it did. */
  const reads = async (p: Phone) => {
    const { comments, photos, history } = await p.open(other);
    assert.deepEqual([comments, photos, history], [["Belt slips"], 1, 2]);
  };
  const NETS = ["on", "held", "off"] as const;
  const again = async (
    p: ReturnType<typeof phone>,
    how: "signed out" | "restarted",
    net: (typeof NETS)[number],
  ) => {
    let next = p;
    if (how === "restarted") {
      await p.kill();
      next = phone();
    } else await p.signOut();
    await next.signIn(await given(mina, { net: { sync: net, audit: net } }));
    return next;
  };

  for (const how of ["signed out", "restarted"] as const)
    for (const net of NETS)
      it(`holds once ${how} and in again: the connection ${net}`, async () => {
        const p = await again(await refused(), how, net);
        await holds(p, net);
        if (net === "on") return;
        assert.equal((await p.look()).listed, "Example job", "it still opens");
        await reads(p);
        if (net === "held") {
          // The lane's own 8 seconds, and the shorter wait set for Activity.
          await pause(8_300);
          assert.equal((await p.look()).connection, "offline");
          await holds(p, "timed out");
        }
        await p.net({ sync: "on", audit: "on" });
        assert.equal(await p.sync(), "synced");
        const { stored, listed } = await p.look();
        assert.deepEqual(
          [stored, listed],
          [{ order: null, comments: 0 }, null],
        );
      });

  it("gives everything back once Hum has the record again, by the pull that brings it", async () => {
    for (const how of ["signed out", "restarted"] as const) {
      const p = await refused();
      await returns(member);
      const next = await again(p, how, "off");
      await holds(next, how);
      // Activity still gets no answer. A pull that doesn't bring the record
      // says nothing about it; the first that does settles it.
      await next.net({ sync: "on" });
      assert.equal(await next.sync(), "synced");
      await holds(next, "a pull without it");
      await asAdmin((tx) =>
        updateRecord(tx, "work_order", order, { title: "Example job 2" }),
      );
      assert.equal(await next.sync(), "synced");
      const seen = await next.open(order);
      assert.deepEqual(
        [seen.gone, seen.comments, seen.photos],
        [false, [SAID], 1],
      );
      await next.signOut();
      const last = await again(next, "restarted", "off");
      assert.deepEqual((await last.open(order)).comments, [SAID]);
      await last.kill();
    }
  });

  it("downloads the record in full when the site comes back after a sync took it", async () => {
    const p = await again(await refused(), "restarted", "on");
    assert.equal(await p.sync(), "synced");
    await returns(member);
    await p.sync();
    const seen = await p.open(order);
    assert.deepEqual(
      [seen.listed, seen.comments, seen.photos, seen.history],
      ["Example job", [SAID], 1, 2],
    );
  });

  it("holds through the background, a new token and another person's turn", async () => {
    const p = await refused();
    await p.active(false);
    await p.active(true);
    await holds(p, "background and back");
    // A new token ends and starts the session effect with the app still open.
    await p.signOut();
    await p.signIn(await given(mina, { net: { sync: "off", audit: "off" } }));
    await holds(p, "a new token");
    await p.signOut();
    const jo = await h.person(`Jo Reyes ${++people}`);
    await joins(jo);
    await p.signIn(await given(jo));
    assert.equal(await p.sync(), "synced");
    assert.deepEqual((await p.open(order)).comments, [SAID], "Jo may read it");
    await p.signOut();
    await p.signIn(await given(mina, { net: { sync: "off", audit: "off" } }));
    await holds(p, "back after someone else");
  });

  it("sends what was queued before, unchanged, once the record is back", async () => {
    const p = await reading();
    await p.net({ sync: "off" });
    await p.comment("On my way");
    const before = await p.outbox();
    await leaves(member);
    for (let i = 0; i < 100 && !(await p.again()).gone; i++) await pause(20);
    const { comments } = await p.look();
    assert.deepEqual(comments, ["On my way"]);
    await p.kill();
    await returns(member);
    const next = phone();
    await next.signIn(
      await given(mina, { net: { sync: "off", audit: "off" } }),
    );
    assert.deepEqual((await next.open(order)).comments, ["On my way"]);
    const ids = (entries: typeof before) => entries?.map((e) => e.change);
    assert.deepEqual(ids(await next.outbox()), ids(before));
    await next.net({ sync: "on", audit: "on" });
    assert.equal(await next.sync(), "synced");
    const { rows } = await h.pool.query(
      "SELECT body FROM comment_version WHERE site_id = $1 AND body = $2",
      [site, "On my way"],
    );
    assert.equal(rows.length, 1);
  });

  it("changes nothing for a phone nobody refused", async () => {
    for (const how of ["signed out", "restarted"] as const)
      for (const net of ["held", "off"] as const) {
        const p = await again(await reading(), how, net);
        const seen = await p.open(order);
        assert.deepEqual(
          [seen.gone, seen.comments, seen.photos, seen.history, seen.listed],
          [false, [SAID], 1, 2, "Example job"],
          `${how}, ${net}`,
        );
        await p.kill();
      }
  });
});
