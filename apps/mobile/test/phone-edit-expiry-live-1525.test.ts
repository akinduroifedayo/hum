import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import { type AgentProposalView, COMMENT_EDIT_MS } from "@hum/session";
import {
  type AgentProposalsApi,
  agentProposalsApi,
} from "../src/agent-proposals/api.ts";
import type { Fetch } from "../src/auth/api.ts";
import {
  button,
  fieldNamed,
  pressable,
  screen,
  tap,
  write,
} from "./inbox-screen.ts";
import { files, lists, stands, withLost } from "./proposals-1352.ts";
import { type Drawn, mount } from "./render-bar.ts";

// The 15 minutes to confirm a program's edit (#1525), between the phone's
// shipped page and a running Hum on PostgreSQL, over loopback HTTP. The two
// clocks disagree, and only Hum's decides.

// Keep the server's TypeScript project out of the phone's.
const { startSyncHarness, services } = await import(
  "../../server/test/sync-harness.ts" as string
);
const { serve } = await import(
  "../../server/node_modules/@hono/node-server/dist/index.mjs" as string
);
const { createApp } = await import("../../server/src/app.ts" as string);
const { createAgentsService } = await import(
  "../../server/src/agents.ts" as string
);
const { createRecord, updateRecord, withActor } = await import(
  "../../../packages/db/src/index.ts" as string
);

const MINUTE = 60_000;
const RAN_OUT =
  "The 15 minutes to edit the comment ran out, so this can’t be confirmed. Nothing changed.";
const UNSURE = (code: string) =>
  `${code}: The connection dropped, so Hum can’t tell if your choice on Plant Copilot’s proposal was saved. Check the proposal.`;
const NOTHING = /Nothing (was )?changed/;

// The page looks again after an Undo closes; no test waits for that.
const realTimeout = globalThis.setTimeout;
globalThis.setTimeout = ((run: () => void, ms?: number, ...rest: []) => {
  const timer = realTimeout(run, ms, ...rest);
  return (ms ?? 0) > 5_000 ? timer.unref() : timer;
}) as typeof setTimeout;

const realNow = Date.now;
/** How far the phone's clock is ahead of Hum's. */
let skew = 0;
/** Runs what the phone does at once, by the phone's clock. */
function onPhone<T>(run: () => T): T {
  Date.now = () => realNow() + skew;
  try {
    return run();
  } finally {
    Date.now = realNow;
  }
}

describe("the time to confirm an edit, on Hum's clock", () => {
  // biome-ignore lint/suspicious/noExplicitAny: the server's harness, untyped here
  let h: any;
  // biome-ignore lint/suspicious/noExplicitAny: the server's app, untyped here
  let app: any;
  // biome-ignore lint/suspicious/noExplicitAny: the server's listener, untyped here
  let listener: any;
  let finalizeDue: () => Promise<number>;
  /** Hum's clock against the real one. */
  let humSkew = 0;
  /** The moment Hum's clock stands still at. */
  let humAt: number | null = null;
  let site = "";
  let bay = "";
  let programKey: Record<string, string>;
  const people = new Map<string, { id: string; token: string }>();
  const open: { leave: () => void }[] = [];

  const call = async (
    headers: Record<string, string>,
    method: string,
    path: string,
    body?: unknown,
  ) => {
    const res = await app.request(`http://hum.test${path}`, {
      method,
      headers: {
        "content-type": "application/json",
        "x-hum-request-id": randomUUID(),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const json = await res.json();
    assert.ok(res.status < 300, `${method} ${path}: ${JSON.stringify(json)}`);
    return json;
  };
  const token = (name: string) => people.get(name)?.token as string;
  const bearer = (name: string) => ({ authorization: `Bearer ${token(name)}` });

  before(async () => {
    const now = () => humAt ?? realNow() + humSkew;
    h = await startSyncHarness({ now });
    const { relay: _, ...rest } = services(
      h.appPool,
      undefined,
      undefined,
      now,
    );
    finalizeDue = rest.agentProposals.finalizeDue;
    app = createApp({
      checkDatabase: async () => ({ version: "test" }),
      services: {
        ...rest,
        agents: createAgentsService({
          pool: h.appPool,
          callsPerMinute: 10_000,
        }),
      },
    });
    listener = serve({ fetch: app.fetch, port: 0, hostname: "127.0.0.1" });
    if (!listener.listening)
      await new Promise((done) => listener.once("listening", done));
    site = (await h.createSite("North Works", [])).id;
    for (const [name, role] of [
      ["Tess", "Technician"],
      ["Marco", "Technician"],
      ["Priya", "Planner"],
      ["Vic", "Viewer"],
    ] as const) {
      const id = await h.person(`${name} Sample`);
      people.set(name, { id, token: (await h.signIn(id)).token });
      await withActor(h.pool, h.admin, (tx: unknown) =>
        createRecord(tx, "site_member", {
          site_id: site,
          person_id: id,
          roles: [role],
        }),
      );
    }
    bay = (
      await withActor(h.pool, h.admin, (tx: unknown) =>
        createRecord(tx, "location", { site_id: site, name: "Bay 2" }),
      )
    ).id;
    const admin = h.bearer((await h.signIn(h.admin)).token);
    const added = await call(admin, "POST", "/api/agents", {
      name: "Plant Copilot",
      kind: "agent",
      acts_for_id: null,
      sites: [{ site_id: site, roles: ["Technician"] }],
      company_role: null,
    });
    programKey = { authorization: `Bearer ${added.key.key}` };
  });
  beforeEach(() => {
    skew = 0;
    humSkew = 0;
    humAt = null;
  });
  afterEach(() => {
    for (const page of open.splice(0)) page.leave();
  });
  after(async () => {
    listener?.closeAllConnections();
    await new Promise((done) => listener?.close(done) ?? done(null));
    await h?.close();
  });

  /** Makes the comment old enough that an edit of it has `left` ms to go. */
  async function leaves(comment: string, left: number) {
    const client = await h.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SET LOCAL session_replication_role = replica");
      await client.query(
        `UPDATE comment SET created_at = clock_timestamp() - $2 * interval '1 millisecond' WHERE id = $1`,
        [comment, COMMENT_EDIT_MS - left],
      );
      await client.query("COMMIT");
    } finally {
      client.release();
    }
  }

  /** A work order whose program asks to edit its own comment, or to post one. */
  async function edit(left: number, kind = "comment_edit") {
    const { work_order } = await call(
      bearer("Priya"),
      "POST",
      `/api/sites/${site}/work-orders`,
      {
        asset_id: null,
        location_id: bay,
        title: `Seal weeps ${randomUUID().slice(0, 4)}`,
        work_type: "corrective",
        sub_type_id: null,
        description: null,
        estimated_hours: null,
        urgency: "normal",
      },
    );
    const said = (body: string) => ({
      body,
      mentions: [],
      reason: "The run log shows it",
    });
    const at = `/api/work-orders/${work_order.id}/comments`;
    const first = await call(programKey, "POST", at, said("Seal weeps"));
    const comment = first.proposal.id as string;
    const order = {
      comment,
      order: work_order.id as string,
      code: work_order.code as string,
    };
    if (kind === "comment") return { id: comment, ...order };
    await api("Tess").confirm(comment, { seen: {} });
    humSkew += 5 * MINUTE;
    await finalizeDue();
    humSkew -= 5 * MINUTE;
    const made = await call(
      programKey,
      "PATCH",
      `${at}/${comment}`,
      said("Seal weeps again"),
    );
    await leaves(comment, left);
    return { id: made.proposal.id as string, ...order };
  }
  type Made = Awaited<ReturnType<typeof edit>>;

  const stored = async (id: string) =>
    (
      await h.pool.query(
        `SELECT status, pending, closed_as, decided_by, confirm_reached_at
         FROM agent_proposal WHERE id = $1`,
        [id],
      )
    ).rows[0];
  const bodies = async (comment: string) =>
    (
      await h.pool.query(
        "SELECT body FROM comment_version WHERE comment_id = $1 ORDER BY sync_seq",
        [comment],
      )
    ).rows.map((r: { body: string }) => r.body);

  const send: Fetch = async (url, init) => {
    const { port } = listener.address() as AddressInfo;
    const { pathname, search } = new URL(url);
    const res = await fetch(`http://127.0.0.1:${port}${pathname}${search}`, {
      ...init,
      // The phone's own time limit runs on its clock, not on this wire.
      signal: null,
    });
    return new Response(await res.text(), {
      status: res.status,
      headers: res.headers,
    });
  };
  /** As a Hum from before a reject could name its card: it sends no version, and refuses one. */
  const olderHum: Fetch = async (url, init) => {
    if (
      url.endsWith("/reject") &&
      Object.keys(JSON.parse(String(init?.body))).some((k) => k !== "reason")
    )
      return Response.json({ error: "bad_request" }, { status: 400 });
    const res = await send(url, init);
    const text = await res.text();
    return new Response(text.replace(/,"decision_version":\d+/g, ""), res);
  };
  const api = (name: string, fetch: Fetch = send): AgentProposalsApi =>
    agentProposalsApi("https://hum.test", token(name), { fetch });

  /**
   * The work order's proposals on one person's phone. `shipped` also reads its
   * list with the page's own hook; otherwise the test holds the list.
   */
  async function phone(made: Made, name = "Tess", shipped = false) {
    /** What happens to each call the phone makes. */
    const line = {
      drop: null as null | "before" | "after",
      hold: null as null | Promise<void>,
      /** Keeps a decision on the wire: the phone gives up on it, and Hum gets it later. */
      delay: null as null | Promise<void>,
      /** A Hum from before a reject could name its card answers this phone. */
      older: false,
    };
    const paths: string[] = [];
    /** Each reject's body, as sent. */
    const bodies: Record<string, unknown>[] = [];
    /** Hum's answers to delayed decisions, which the phone never sees. */
    const late: Promise<Response>[] = [];
    let gone = false;
    const running = new Set<Promise<unknown>>();
    const track = (call: Promise<unknown>) => {
      const seen = call.catch(() => {}).finally(() => running.delete(seen));
      running.add(seen);
    };
    const fetch: Fetch = (url, init) => {
      const { drop, hold, delay } = line;
      paths.push(
        `${init?.method} ${new URL(url).pathname.replace(made.id, "ID").replace(made.order, "WO")}`,
      );
      if (url.endsWith("/reject")) bodies.push(JSON.parse(String(init?.body)));
      const reply = (async () => {
        // A check left for later finds the test's Hum gone.
        if (drop === "before" || gone)
          throw new TypeError("Network request failed");
        if (delay && init?.method === "POST") {
          late.push(delay.then(() => send(url, init)));
          throw new TypeError("Network request failed");
        }
        const sent = line.older ? olderHum(url, init) : send(url, init);
        track(sent);
        const res = await sent;
        if (hold) await hold;
        if (drop === "after") throw new TypeError("Network request failed");
        return res;
      })();
      // A held answer is on its way only once it is let go.
      if (hold) void hold.then(() => track(reply));
      else track(reply);
      return reply;
    };
    const calls = api(name, fetch);
    const spoken: string[] = [];
    let front: (state: string) => void = () => {};
    const told: { text: string; action?: { onPress: () => void } }[] = [];
    const mounted = mount(
      {
        platform: "ios",
        fontScale: 1,
        width: 390,
        sync: { kind: "synced", ago: "just-now" },
        mayBeEmpty: true,
      },
      shipped
        ? "../test/record-proposals-page.tsx"
        : "agent-proposals/WorkOrderProposals.tsx",
      shipped ? "RecordProposalsPage" : "RecordProposals",
      {
        ...stands,
        AccessibilityInfo: {
          announceForAccessibility: (words: string) => spoken.push(words),
          setAccessibilityFocus: () => {},
        },
        AppState: {
          currentState: "active",
          addEventListener: (_: string, on: typeof front) => {
            front = on;
            return { remove: () => {} };
          },
        },
      },
      files,
    );
    const first = await calls.onRecord("work_order", made.order);
    assert.ok(first.kind === "ok");
    const state = withLost({
      views: first.value.proposals as AgentProposalView[],
      failed: false,
      reload: () => {},
      setViews: (update: (was: AgentProposalView[]) => AgentProposalView[]) => {
        state.views = update(state.views);
      },
    });
    const proposals = {
      api: calls,
      online: true,
      offlineSince: 1 as number | null,
      sync: () => {},
      decided: () => {},
      undone: () => {},
    };
    paths.length = 0;
    const record = { target: "work_order", id: made.order, version: 1 };
    const page = {
      record,
      line,
      paths,
      bodies,
      late,
      spoken,
      told,
      state,
      /** Draws the page as it stands, and lets every answer arrive. */
      show: async (): Promise<string[]> => {
        const draw = () =>
          onPhone(() =>
            mounted
              .show(() => ({
                proposals: { ...proposals },
                ...(shipped ? record : { state: { ...state } }),
                code: made.code,
                timeZone: "UTC",
                lists,
                toast: (t: (typeof told)[number] | null) => {
                  if (t) told.push(t);
                },
              }))
              .at(-1),
          ) as Drawn;
        draw();
        await page.settle();
        page.drawn = draw();
        return page.drawn.parts.length ? screen(page.drawn) : [];
      },
      drawn: null as unknown as Drawn,
      settle: async () => {
        await new Promise((done) => setImmediate(done));
        while (running.size) {
          await Promise.all(running);
          await new Promise((done) => setImmediate(done));
        }
      },
      press: (label: string) => onPhone(() => tap(button(page.drawn, label))),
      wake: () => onPhone(() => front("active")),
      /** Someone signs in: another session, whose calls take the same line. */
      signIn: (person: string) => {
        proposals.api = api(person, fetch);
      },
      online: (on: boolean) => {
        proposals.online = on;
      },
      /** A sync finished: the page's list is read again. */
      synced: async () => {
        proposals.offlineSince = (proposals.offlineSince ?? 0) + 1;
        if (shipped) return;
        const read = await api(name, line.older ? olderHum : send).onRecord(
          "work_order",
          made.order,
        );
        assert.ok(read.kind === "ok");
        state.views = read.value.proposals;
      },
      asked: () => paths.filter((p) => p === "GET /api/agent-proposals/ID"),
      leave: () => {
        gone = true;
        mounted.unmount();
      },
    };
    open.push(page);
    return page;
  }
  const has = (shown: string[], line: string) =>
    assert.ok(shown.includes(line), shown.join(" | "));
  const never = (shown: string[], words: RegExp) =>
    assert.ok(!shown.some((line) => words.test(line)), shown.join(" | "));

  it("keeps Confirm on a fast phone while Hum still takes one, and saves it", async () => {
    const made = await edit(5 * MINUTE);
    skew = 10 * MINUTE;
    const page = await phone(made);
    let shown = await page.show();
    has(shown, "[Confirm]");
    has(shown, "[Reject]");
    never(shown, NOTHING);
    assert.deepEqual(page.spoken, []);
    assert.equal(page.asked().length, 1, "it asked Hum, once");
    // Drawn again, back and across the deadline again, and brought to the front.
    for (const ahead of [10, 0, 10, 0, 10]) {
      skew = ahead * MINUTE;
      page.wake();
      shown = await page.show();
      has(shown, "[Confirm]");
    }
    assert.equal(page.asked().length, 1);
    assert.deepEqual(page.spoken, []);

    page.press("Confirm");
    shown = await page.show();
    assert.ok(shown.some((line) => line.startsWith("Tess Sample confirmed")));
    const row = await stored(made.id);
    assert.deepEqual(
      [row.status, row.pending, row.decided_by],
      ["waiting", "confirm", people.get("Tess")?.id],
    );
    assert.ok(row.confirm_reached_at);
    // It was in time, so it is saved though its Undo closes past the deadline.
    assert.deepEqual(await bodies(made.comment), ["Seal weeps"]);
    humSkew = 6 * MINUTE;
    await finalizeDue();
    assert.equal((await stored(made.id)).status, "confirmed");
    assert.deepEqual(await bodies(made.comment), [
      "Seal weeps",
      "Seal weeps again",
    ]);
  });

  it("closes it on Hum's word, said once, whatever the clock does after", async () => {
    const made = await edit(5 * MINUTE);
    const page = await phone(made);
    has(await page.show(), "[Confirm]");
    assert.equal(page.asked().length, 0, "not before the deadline");
    await leaves(made.comment, -1000);
    skew = 6 * MINUTE;
    page.wake();
    let shown = await page.show();
    has(shown, RAN_OUT);
    never(shown, /^\[(Confirm|Reject)/);
    for (const ahead of [0, 6, 0, 6]) {
      skew = ahead * MINUTE;
      page.wake();
      shown = await page.show();
      has(shown, RAN_OUT);
    }
    assert.deepEqual(page.spoken, [RAN_OUT]);
    assert.equal(page.asked().length, 1);
    assert.equal((await stored(made.id)).closed_as, "comment_edit_window");
    assert.deepEqual(await bodies(made.comment), ["Seal weeps"]);
  });

  it("can't confirm late from a slow phone: Hum refuses, and nothing is saved", async () => {
    const made = await edit(5 * MINUTE);
    skew = -20 * MINUTE;
    const page = await phone(made);
    has(await page.show(), "[Confirm]");
    await leaves(made.comment, -1);
    page.press("Confirm");
    has(await page.show(), RAN_OUT);
    assert.equal(page.asked().length, 0);
    const row = await stored(made.id);
    assert.deepEqual([row.status, row.pending], ["closed", null]);
    assert.deepEqual(await bodies(made.comment), ["Seal weeps"]);
  });

  it("takes a confirm at the deadline itself, and none a moment after", async () => {
    for (const [past, state] of [
      [0, "confirmed"],
      [1, "comment_edit_window"],
    ] as const) {
      const made = await edit(5 * MINUTE);
      const page = await phone(made);
      await page.show();
      const until = Date.parse(
        page.state.views[0]?.comment?.confirm_until ?? "",
      );
      humAt = until + past;
      const answer = await api("Tess").confirm(made.id, {
        seen: page.state.views[0]?.seen ?? {},
      });
      humAt = null;
      assert.equal(
        answer.kind === "ok"
          ? answer.value.proposal.state
          : answer.kind === "refused" && answer.error.error,
        state,
      );
    }
  });

  it("says only that it can't tell when a confirm's answer is lost, then what Hum has", async () => {
    const made = await edit(5 * MINUTE);
    const page = await phone(made);
    await page.show();
    page.line.drop = "after";
    page.press("Confirm");
    let shown = await page.show();
    has(shown, UNSURE(made.code));
    never(shown, NOTHING);
    // The phone's deadline passes with no connection.
    skew = 6 * MINUTE;
    page.online(false);
    shown = await page.show();
    has(shown, UNSURE(made.code));
    never(shown, NOTHING);
    page.line.drop = null;
    page.online(true);
    await page.synced();
    shown = await page.show();
    assert.ok(
      shown.some((line) => line.startsWith("Tess Sample confirmed")),
      shown.join(" | "),
    );
    never(shown, NOTHING);
    never(shown, /can’t tell/);
    assert.equal(
      page.paths.filter((p) => p.endsWith("/confirm")).length,
      1,
      "nothing was sent twice",
    );
    const row = await stored(made.id);
    assert.deepEqual(
      [row.pending, row.decided_by],
      ["confirm", people.get("Tess")?.id],
    );
    humSkew = 6 * MINUTE;
    await finalizeDue();
    assert.equal((await bodies(made.comment)).length, 2);
  });

  it("says it ran out once Hum does, when the lost confirm never arrived", async () => {
    const made = await edit(5 * MINUTE);
    const page = await phone(made);
    await page.show();
    page.line.drop = "before";
    page.press("Confirm");
    has(await page.show(), UNSURE(made.code));
    await leaves(made.comment, -1000);
    page.line.drop = null;
    await page.synced();
    const shown = await page.show();
    has(shown, RAN_OUT);
    never(shown, /can’t tell/);
    assert.deepEqual(page.spoken, [RAN_OUT]);
  });

  it("asks once when a lost confirm and the deadline both want to know", async () => {
    const made = await edit(5 * MINUTE);
    const page = await phone(made, "Tess", true);
    has(await page.show(), "[Confirm]");
    page.line.drop = "before";
    page.press("Confirm");
    has(await page.show(), UNSURE(made.code));
    page.online(false);
    await page.show();
    skew = 6 * MINUTE;
    page.line.drop = null;
    page.online(true);
    await page.synced();
    const shown = await page.show();
    assert.equal(page.asked().length, 1, page.paths.join(" | "));
    has(shown, "[Confirm]");
    never(shown, /can’t tell/);
    never(shown, NOTHING);
    page.wake();
    has(await page.show(), "[Confirm]");
    assert.equal(page.asked().length, 1);
    assert.equal(page.paths.filter((p) => p.endsWith("/confirm")).length, 1);
  });

  it("finds out who confirmed when a sync took the block before the answer was lost", async () => {
    // A phone on Hum's time, a fast one, and a slow one.
    for (const ahead of [0, 10, -20]) {
      const made = await edit(5 * MINUTE);
      skew = ahead * MINUTE;
      humSkew = 0;
      const page = await phone(made, "Tess", true);
      await page.show();
      page.paths.length = 0;
      let arrive = () => {};
      page.line.hold = new Promise((done) => {
        arrive = done;
      });
      page.line.drop = "after";
      page.press("Confirm");
      await page.settle();
      page.line.hold = null;
      page.line.drop = null;
      humSkew = 6 * MINUTE;
      await finalizeDue();
      assert.equal((await stored(made.id)).status, "confirmed");
      await page.synced();
      never(await page.show(), /^\[Confirm/);
      arrive();
      await page.show();
      page.online(false);
      has(await page.show(), UNSURE(made.code));
      page.online(true);
      await page.synced();
      let shown = await page.show();
      assert.equal(page.asked().length, 1, page.paths.join(" | "));
      const by = (lines: string[]) =>
        assert.ok(
          lines.some((line) => line.startsWith("Tess Sample confirmed")),
          lines.join(" | "),
        );
      by(shown);
      never(shown, /can’t tell/);
      never(shown, /^\[(Undo|Confirm|Reject)/);
      // The next syncs' lists leave it out, and Hum is asked nothing more.
      page.record.version += 1;
      by(await page.show());
      await page.synced();
      shown = await page.show();
      by(shown);
      assert.equal(page.asked().length, 1);
      assert.equal(page.paths.filter((p) => p.endsWith("/confirm")).length, 1);
      assert.deepEqual(await bodies(made.comment), [
        "Seal weeps",
        "Seal weeps again",
      ]);
    }
  });

  for (const [retry, how] of [
    [false, "from the list that drops it"],
    [true, "from a second Confirm, answered after that list"],
  ] as const)
    it(`finds out who confirmed when the first Confirm lands after Hum said it waits, ${how}`, async () => {
      const made = await edit(5 * MINUTE);
      humSkew = 0;
      const page = await phone(made, "Tess", true);
      await page.show();
      page.paths.length = 0;
      let land = () => {};
      page.line.delay = new Promise((done) => {
        land = done;
      });
      page.press("Confirm");
      has(await page.show(), UNSURE(made.code));
      page.line.delay = null;
      await page.synced();
      let shown = await page.show();
      has(shown, "[Confirm]");
      never(shown, /can’t tell/);
      assert.equal(page.asked().length, 1);
      assert.equal((await stored(made.id)).pending, null);

      land();
      assert.equal((await page.late[0])?.status, 200);
      assert.equal((await stored(made.id)).pending, "confirm");
      let arrive = () => {};
      if (retry) {
        page.line.hold = new Promise((done) => {
          arrive = done;
        });
        page.press("Confirm");
        page.line.hold = null;
      }
      humSkew = 6 * MINUTE;
      await finalizeDue();
      await page.synced();
      await page.show();
      arrive();
      await page.show();
      assert.deepEqual(
        page.told.filter((t) => /didn’t save/.test(t.text)),
        [],
      );
      for (let k = 0; k < 2; k += 1) {
        shown = await page.show();
        assert.ok(
          shown.some((line) => line.startsWith("Tess Sample confirmed")),
          shown.join(" | "),
        );
        never(shown, /can’t tell|didn’t save/);
        never(shown, /^\[(Undo|Confirm|Reject)/);
        await page.synced();
      }
      assert.ok(page.asked().length <= 3, page.paths.join(" | "));
      assert.equal(
        page.paths.filter((p) => p.endsWith("/confirm")).length,
        retry ? 2 : 1,
      );
      assert.deepEqual(await bodies(made.comment), [
        "Seal weeps",
        "Seal weeps again",
      ]);
    });

  it("claims nothing offline, and asks once back online", async () => {
    const made = await edit(5 * MINUTE);
    const page = await phone(made);
    await page.show();
    page.online(false);
    skew = 6 * MINUTE;
    let shown = await page.show();
    never(shown, NOTHING);
    assert.ok(shown.some((line) => line.startsWith("No connection since")));
    assert.equal(page.asked().length, 0);
    await leaves(made.comment, -1000);
    page.online(true);
    has(await page.show(), RAN_OUT);
    page.wake();
    shown = await page.show();
    has(shown, RAN_OUT);
    assert.equal(page.asked().length, 1);
    assert.deepEqual(page.spoken, [RAN_OUT]);
  });

  it("shows who confirmed in time on another phone, and to a reader too", async () => {
    const made = await edit(5 * MINUTE);
    const [tess, vic] = [await phone(made), await phone(made, "Vic")];
    never(await vic.show(), /^\[(Confirm|Reject)/);
    await tess.show();
    const seen = tess.state.views[0]?.seen ?? {};
    assert.equal(
      (await api("Marco").confirm(made.id, { seen })).kind,
      "ok",
      "Marco was in time",
    );
    await leaves(made.comment, -1000);
    skew = 6 * MINUTE;
    for (const page of [tess, vic]) {
      page.wake();
      const shown = await page.show();
      assert.ok(
        shown.some((line) => line.startsWith("Marco Sample confirmed")),
        shown.join(" | "),
      );
      never(shown, NOTHING);
    }
    assert.equal(
      (await stored(made.id)).decided_by,
      people.get("Marco")?.id,
      "the decision keeps who made it",
    );
  });

  it("ignores a read that left before a decision", async () => {
    const made = await edit(5 * MINUTE);
    skew = 10 * MINUTE;
    const page = await phone(made);
    let arrive = () => {};
    page.line.hold = new Promise((done) => {
      arrive = done;
    });
    await page.show();
    assert.equal(page.asked().length, 1);
    page.line.hold = null;
    onPhone(() => tap(button(page.drawn, "Confirm")));
    arrive();
    await page.settle();
    const shown = await page.show();
    assert.ok(shown.some((line) => line.startsWith("Tess Sample confirmed")));
    assert.equal(page.told.length, 1);
  });

  it("undoes in time past the deadline, and Hum then closes it", async () => {
    const made = await edit(5 * MINUTE);
    const page = await phone(made);
    await page.show();
    page.press("Confirm");
    await page.show();
    await leaves(made.comment, -1000);
    skew = 6 * MINUTE;
    onPhone(() => page.told[0]?.action?.onPress());
    has(await page.show(), RAN_OUT);
    const row = await stored(made.id);
    assert.deepEqual(
      [row.status, row.closed_as, row.pending],
      ["closed", "comment_edit_window", null],
    );
    assert.deepEqual(await bodies(made.comment), ["Seal weeps"]);
  });

  it("keeps a reason being typed when time runs out, and lets Hum answer it", async () => {
    const made = await edit(5 * MINUTE);
    const page = await phone(made);
    await page.show();
    page.press("Reject");
    await page.show();
    const reason = "Reason, required, Plant Copilot gets this back";
    write(fieldNamed(page.drawn, reason), "Wrong words");
    await leaves(made.comment, -1000);
    skew = 6 * MINUTE;
    page.wake();
    await page.show();
    assert.equal(fieldNamed(page.drawn, reason).props.value, "Wrong words");
    page.press("Reject");
    has(await page.show(), RAN_OUT);
    const row = await stored(made.id);
    assert.deepEqual([row.status, row.decided_by !== null], ["closed", true]);
  });

  const REASON = "Reason, required, Plant Copilot gets this back";
  /** Marco confirms it on another phone, then takes that back. */
  const confirmedAndUndone = async (id: string) => {
    const marco = api("Marco");
    const read = await marco.detail(id);
    assert.ok(read.kind === "ok");
    const { seen } = read.value.proposal;
    assert.equal((await marco.confirm(id, { seen })).kind, "ok");
    assert.equal((await marco.undo(id)).kind, "ok");
  };
  const waits = async (id: string) => {
    const { status, pending } = await stored(id);
    assert.deepEqual([status, pending], ["waiting", null]);
  };
  /** The form's own Reject, above the card's. */
  const sendReject = (page: { drawn: Drawn }) => {
    const both = pressable(page.drawn).filter(
      (p) => p.props.label === "Reject",
    );
    assert.equal(both.length, 2);
    onPhone(() => tap(both[1] as (typeof both)[number]));
  };
  const rejects = (page: { paths: string[] }) =>
    page.paths.filter((p) => p.endsWith("/reject")).length;

  for (const kind of ["comment", "comment_edit"])
    for (const synced of [false, true])
      it(`keeps an Undo of a ${kind} made while Reject was open${synced ? ", though the card behind it is fresh" : ""}`, async () => {
        const made = await edit(5 * MINUTE, kind);
        const page = await phone(made);
        await page.show();
        page.press("Reject");
        await page.show();
        // Twice over: the reason stays, and each new form is a new choice.
        for (const words of ["Wrong words", "Still wrong"]) {
          write(fieldNamed(page.drawn, REASON), words);
          await confirmedAndUndone(made.id);
          if (synced) await page.synced();
          await page.show();
          const before = rejects(page);
          sendReject(page);
          has(await page.show(), "[Confirm]");
          await waits(made.id);
          assert.equal(rejects(page), before + 1, "nothing was sent again");
          assert.deepEqual(page.told, []);
          page.press("Reject");
          await page.show();
          assert.equal(fieldNamed(page.drawn, REASON).props.value, words);
        }
        sendReject(page);
        await page.show();
        assert.equal((await stored(made.id)).pending, "reject");
        humSkew = 6 * MINUTE;
        await finalizeDue();
        assert.equal((await stored(made.id)).status, "rejected");
      });

  it("starts Reject empty after its own Undo, and takes the next one", async () => {
    const made = await edit(5 * MINUTE);
    const page = await phone(made);
    for (const round of [0, 1]) {
      await page.show();
      page.press("Reject");
      await page.show();
      assert.equal(fieldNamed(page.drawn, REASON).props.value, "");
      write(fieldNamed(page.drawn, REASON), "Wrong words");
      await page.show();
      sendReject(page);
      await page.show();
      assert.equal((await stored(made.id)).pending, "reject");
      onPhone(() => page.told[round]?.action?.onPress());
      has(await page.show(), "[Confirm]");
      await waits(made.id);
    }
  });

  it("sends a Hum from before the check only the reason", async () => {
    const made = await edit(5 * MINUTE);
    const page = await phone(made);
    page.line.older = true;
    await page.synced();
    await page.show();
    page.press("Reject");
    await page.show();
    write(fieldNamed(page.drawn, REASON), "Wrong words");
    await page.show();
    sendReject(page);
    await page.show();
    assert.deepEqual(page.bodies, [{ reason: "Wrong words" }]);
    assert.equal((await stored(made.id)).pending, "reject");
  });

  it("rejects nothing on a card a newer Hum sent, once an older one answers", async () => {
    const made = await edit(5 * MINUTE);
    const page = await phone(made);
    await page.show();
    page.press("Reject");
    await page.show();
    write(fieldNamed(page.drawn, REASON), "Wrong words");
    await page.show();
    page.line.older = true;
    sendReject(page);
    await page.show();
    await waits(made.id);
    assert.deepEqual(page.bodies, [
      { reason: "Wrong words", seen_decision: 0 },
    ]);
    // Its own card carries no version, so a new choice there sends none.
    await page.synced();
    await page.show();
    page.press("Reject");
    await page.show();
    assert.equal(fieldNamed(page.drawn, REASON).props.value, "Wrong words");
    sendReject(page);
    await page.show();
    assert.deepEqual(page.bodies.at(-1), { reason: "Wrong words" });
    assert.equal((await stored(made.id)).pending, "reject");
  });

  it("ties a reject to the card it was opened on, though the connection dropped since", async () => {
    const made = await edit(5 * MINUTE);
    const page = await phone(made, "Tess", true);
    await page.show();
    page.press("Reject");
    await page.show();
    page.online(false);
    await page.show();
    await confirmedAndUndone(made.id);
    page.online(true);
    await page.synced();
    await page.show();
    write(fieldNamed(page.drawn, REASON), "Wrong words");
    await page.show();
    sendReject(page);
    has(await page.show(), "[Confirm]");
    assert.deepEqual(page.bodies, [
      { reason: "Wrong words", seen_decision: 0 },
    ]);
    await waits(made.id);
  });

  it("carries no form, reason or version into another session", async () => {
    const made = await edit(5 * MINUTE);
    const page = await phone(made, "Tess", true);
    await page.show();
    page.press("Reject");
    await page.show();
    write(fieldNamed(page.drawn, REASON), "Wrong words");
    page.line.older = true;
    page.signIn("Marco");
    await page.show();
    has(await page.show(), "[Confirm]");
    assert.throws(() => fieldNamed(page.drawn, REASON));
    page.press("Reject");
    await page.show();
    assert.equal(fieldNamed(page.drawn, REASON).props.value, "");
    write(fieldNamed(page.drawn, REASON), "Not this belt");
    await page.show();
    sendReject(page);
    await page.show();
    assert.deepEqual(page.bodies, [{ reason: "Not this belt" }]);
    assert.equal((await stored(made.id)).decided_by, people.get("Marco")?.id);
  });

  it("asks no more, and keeps no Confirm, once the person can't read it", async () => {
    const made = await edit(5 * MINUTE);
    const person = people.get("Marco")?.id;
    const page = await phone(made, "Marco");
    await page.show();
    const { rows } = await h.pool.query(
      "SELECT id FROM site_member WHERE person_id = $1",
      [person],
    );
    const roles = (list: string[]) =>
      withActor(h.pool, h.admin, (tx: unknown) =>
        updateRecord(tx, "site_member", rows[0].id, { roles: list }),
      );
    await roles(["Viewer"]);
    try {
      page.press("Confirm");
      never(await page.show(), NOTHING);
      assert.equal((await stored(made.id)).pending, null);
      const read = await api("Marco").onRecord("work_order", made.order);
      assert.ok(read.kind === "ok");
      page.state.views = read.value.proposals;
      never(await page.show(), /^\[(Confirm|Reject)/);
    } finally {
      await roles(["Technician"]);
    }
  });
});
