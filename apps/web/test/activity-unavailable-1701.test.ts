import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import { sampleSession, withRole } from "@hum/session";
import { type Fetch, writeSignal } from "../src/api-call.ts";
import {
  type AuditEntryView,
  auditKinds,
  createAuditApi,
} from "../src/audit-api.ts";
import {
  EMPTY_TRAIL,
  pageRead,
  type TrailState,
  trailReducer,
} from "../src/audit-model.ts";
import { mount, type Props, unmountAll } from "./drive-component.ts";
import { settle } from "./drive-form.ts";

// A record that is no longer available takes its Activity with it (#1701): the
// entries, the count and the comments go, and stay gone until Hum gives them
// again. A read that only failed keeps them. Invented data.

const { AuditContext, useRecordActivity } = await import(
  "../src/audit/RecordActivity.tsx"
);

const page = globalThis as { document?: unknown; window?: unknown };
before(() => {
  page.document = {
    visibilityState: "visible",
    querySelectorAll: () => [],
    addEventListener() {},
    removeEventListener() {},
  };
  page.window ??= globalThis;
});
const realFetch = globalThis.fetch;
afterEach(() => {
  unmountAll();
  globalThis.fetch = realFetch;
  (AuditContext as unknown as { _currentValue: unknown })._currentValue = null;
});
after(() => {
  delete page.document;
});

const W1 = "00000000-0000-4000-8000-000000000001";
const W2 = "00000000-0000-4000-8000-000000000002";
const COMMENT = "00000000-0000-4000-8000-0000000000c1";

const entry = (id: string) =>
  ({
    id,
    table: "work_order",
    recordId: W1,
    code: "WO-0101",
    name: "Example job",
    kind: auditKinds[0],
    action: "Status changed",
    activityKind: "Status",
    source: "Person",
    actorId: "p-1",
    actorName: "Example Person",
    actorRole: null,
    actorEmail: null,
    madeAt: "2026-12-01T10:00:00.000Z",
    receivedAt: "2026-12-01T10:00:00.000Z",
    clockAhead: false,
    created: false,
    fields: [],
  }) as unknown as AuditEntryView;
const audit = (ids: string[], nextCursor: string | null = null) => ({
  entries: ids.map(entry),
  total: ids.length,
  nextCursor,
  timeZone: "UTC",
  people: [],
  activityCounts: { Status: ids.length },
});
const comments = (body: string) => ({
  comments: [
    {
      id: COMMENT,
      site_id: "s1",
      work_order_id: W1,
      asset_id: null,
      request_id: null,
      purchase_order_id: null,
      body,
      mentions: [],
      to_requester: false,
      created_by: "p-2",
      author_name: "Other Person",
      author_role: "Planner",
      made_at: "2026-12-01T11:00:00.000Z",
      reached_at: "2026-12-01T11:00:00.000Z",
    },
  ],
  versions: [],
  media: [],
  carried: [],
  viewer: {
    may_comment: true,
    may_message_requester: false,
    sees_history: true,
  },
  mentionable: [],
});
const GONE = [404, { error: "not_found" }] as const;
type Reply = readonly [number, unknown] | "no answer";

let auditSays: Reply | (() => Promise<Reply>);
let commentsSay: Reply;
beforeEach(() => {
  auditSays = [200, audit(["e1", "e2"])];
  commentsSay = [200, comments("Bearing is noisy")];
});
const answering = (say: () => Reply | Promise<Reply>): Fetch =>
  (async () => {
    const reply = await say();
    if (reply === "no answer") throw new TypeError("no connection");
    return Response.json(reply[1], { status: reply[0] });
  }) as Fetch;

function open(first: Props = {}) {
  globalThis.fetch = answering(() => commentsSay) as typeof fetch;
  const context = AuditContext as unknown as { _currentValue: unknown };
  const shell = {
    api: createAuditApi(
      answering(() =>
        typeof auditSays === "function" ? auditSays() : auditSays,
      ),
    ),
    session: withRole(sampleSession, "Manager"),
    scope: "org/p-1/s1",
    siteId: "s1",
    timeZone: "UTC",
    onSignedOut() {},
  };
  let shown: ReturnType<typeof useRecordActivity> = null;
  let props: Props = { table: "work_order", id: W1, online: true, ...first };
  const drawn = mount(({ table, id, online }) => {
    context._currentValue = { ...shell, online };
    shown = useRecordActivity(table, id, "Example job");
    return null;
  }, props);
  const turn = async (next: Props = {}) => {
    props = { ...props, ...next };
    drawn.update(props);
    for (let i = 0; i < 4; i++) {
      drawn.tree();
      await settle();
    }
    drawn.tree();
  };
  const now = () => shown ?? assert.fail("no Activity");
  return {
    turn,
    now,
    sees: () => ({
      entries: now().state.entries.map((e) => e.id),
      comments: now().thread?.comments.map((c) => c.body) ?? null,
      total: now().total,
      gone: Boolean((now() as { gone?: unknown }).gone),
    }),
  };
}
const LOADED = {
  entries: ["e1", "e2"],
  comments: ["Bearing is noisy"],
  total: 3,
  gone: false,
};
const CLEARED = { entries: [], comments: [], total: null, gone: true };

describe("a record's Activity once Hum says the record isn't available", () => {
  const cases: [string, (a: ReturnType<typeof open>) => Promise<void>][] = [
    [
      "a comment or any other save",
      async (a) => {
        writeSignal.announce();
        await a.turn();
      },
    ],
    [
      "a connection that comes back",
      async (a) => {
        await a.turn({ online: false });
        await a.turn({ online: true });
      },
    ],
    [
      "another Kind",
      async (a) => {
        a.now().setKind("Status");
        await a.turn();
      },
    ],
    [
      "Try again",
      async (a) => {
        a.now().retry();
        await a.turn();
      },
    ],
  ];
  for (const [name, ask] of cases)
    it(`clears the entries, the count and the comments after ${name}`, async () => {
      const a = open();
      await a.turn();
      assert.deepEqual(a.sees(), LOADED);
      auditSays = GONE;
      commentsSay = GONE;
      await ask(a);
      assert.deepEqual(a.sees(), CLEARED);
    });

  it("says so on the first load, and never as a failed connection", async () => {
    auditSays = GONE;
    commentsSay = GONE;
    const a = open();
    await a.turn();
    assert.deepEqual(a.sees(), CLEARED);
  });

  it("clears everything when an older page finds it out", async () => {
    auditSays = [200, audit(["e1", "e2"], "older")];
    const a = open();
    await a.turn();
    auditSays = GONE;
    a.now().loadMore();
    await a.turn();
    assert.deepEqual(a.sees(), CLEARED);
  });

  it("clears loaded comments with Comments chosen, whichever read says it", async () => {
    for (const says of ["comments", "entries"]) {
      auditSays = [200, audit(["e1", "e2"])];
      commentsSay = [200, comments("Bearing is noisy")];
      const a = open();
      await a.turn();
      a.now().setKind("Comments");
      await a.turn();
      assert.deepEqual(a.sees().comments, ["Bearing is noisy"]);
      if (says === "comments") commentsSay = GONE;
      else auditSays = GONE;
      writeSignal.announce();
      await a.turn();
      assert.deepEqual(a.sees(), CLEARED, says);
      unmountAll();
    }
  });

  it("keeps an asset's or a request's history when only its comments are gone", async () => {
    for (const table of ["asset", "request"]) {
      auditSays = [200, audit(["e1", "e2"])];
      commentsSay = [200, comments("Bearing is noisy")];
      const a = open({ table });
      await a.turn();
      commentsSay = GONE;
      writeSignal.announce();
      await a.turn();
      assert.deepEqual(
        a.sees(),
        { entries: ["e1", "e2"], comments: [], total: 2, gone: false },
        table,
      );
      unmountAll();
    }
  });

  it("keeps every record type's Activity on the same rule", async () => {
    for (const table of ["asset", "location", "pm", "part", "person"]) {
      auditSays = [200, audit(["e1", "e2"])];
      const a = open({ table });
      await a.turn();
      assert.deepEqual(a.sees().entries, ["e1", "e2"], table);
      auditSays = GONE;
      a.now().readAgain();
      await a.turn();
      assert.deepEqual(a.sees().entries, [], table);
      assert.equal(a.sees().total, null, table);
      unmountAll();
    }
  });

  it("keeps what loaded when a read only fails", async () => {
    for (const reply of [
      "no answer",
      [500, { error: "server_error" }],
      [503, "down"],
      [200, { nonsense: true }],
      [404, "<html>"],
    ] as Reply[]) {
      auditSays = [200, audit(["e1", "e2"])];
      commentsSay = [200, comments("Bearing is noisy")];
      const a = open();
      await a.turn();
      auditSays = reply;
      commentsSay = reply;
      writeSignal.announce();
      await a.turn();
      assert.deepEqual(a.sees(), LOADED, JSON.stringify(reply));
      unmountAll();
    }
  });

  it("keeps loaded rows when an older page only fails", async () => {
    auditSays = [200, audit(["e1", "e2"], "older")];
    const a = open();
    await a.turn();
    auditSays = [500, { error: "server_error" }];
    a.now().loadMore();
    await a.turn();
    assert.deepEqual(a.sees().entries, ["e1", "e2"]);
    assert.equal(a.now().state.more, "failed");
  });

  it("keeps an unsent comment for the record", async () => {
    const a = open();
    await a.turn();
    const draft = { id: "d1", body: "Not sent yet" };
    a.now().thread?.drafts.set("new", draft as never);
    auditSays = GONE;
    commentsSay = GONE;
    writeSignal.announce();
    await a.turn();
    assert.equal(a.now().thread?.drafts.get("new")?.body, "Not sent yet");
  });

  it("loads again when the record is back, on Try again or on opening it again", async () => {
    for (const reopen of [false, true]) {
      auditSays = GONE;
      commentsSay = GONE;
      const a = open();
      await a.turn();
      assert.equal(a.sees().gone, true);
      auditSays = [200, audit(["e1", "e2"])];
      commentsSay = [200, comments("Bearing is noisy")];
      if (reopen) {
        await a.turn({ id: W2 });
        await a.turn({ id: W1 });
      } else a.now().retry();
      await a.turn();
      assert.deepEqual(a.sees(), LOADED);
      unmountAll();
    }
  });
});

describe("answers that arrive late", () => {
  /** Reads that answer when the test lets them. */
  const held = () => {
    const waiting: ((reply: Reply) => void)[] = [];
    auditSays = () => new Promise((resolve) => waiting.push(resolve));
    return waiting;
  };
  const later = async () => {
    const a = open();
    await a.turn();
    const waiting = held();
    a.now().readAgain();
    await a.turn();
    a.now().readAgain();
    await a.turn();
    assert.equal(waiting.length, 2);
    const [older, newer] = waiting;
    assert.ok(older && newer);
    return { a, older, newer };
  };

  it("doesn't bring cleared entries back with an older success", async () => {
    const { a, older, newer } = await later();
    newer(GONE);
    await a.turn();
    assert.deepEqual(a.sees().entries, []);
    older([200, audit(["e1", "e2"])]);
    await a.turn();
    assert.deepEqual(a.sees().entries, []);
    assert.equal(a.sees().gone, true);
  });

  it("doesn't clear a newer success with an older refusal", async () => {
    const { a, older, newer } = await later();
    newer([200, audit(["e1", "e2", "e3"])]);
    await a.turn();
    older(GONE);
    await a.turn();
    assert.deepEqual(a.sees().entries, ["e1", "e2", "e3"]);
    assert.equal(a.sees().gone, false);
  });

  it("doesn't clear another record", async () => {
    const { a, older, newer } = await later();
    auditSays = [200, audit(["other"])];
    await a.turn({ id: W2 });
    older(GONE);
    newer(GONE);
    await a.turn();
    assert.deepEqual(a.sees().entries, ["other"]);
  });
});

describe("the site's audit trail, which shares the reducer", () => {
  it("keeps its saved copy and its rows whatever fails", () => {
    const loaded: TrailState = {
      ...EMPTY_TRAIL,
      key: "site",
      status: "loaded",
      entries: [entry("e1")],
      total: 1,
      savedAt: "2026-12-01T10:00:00.000Z",
    };
    assert.equal(
      trailReducer(loaded, { type: "failed", key: "site", append: false }),
      loaded,
    );
  });
});

describe("a page that says itself that its record is gone", () => {
  const gone = { gone: 3, loaded: false, typing: false };
  it("reads the record once for each time its Activity finds it gone", () => {
    assert.deepEqual(pageRead(null, gone), { asked: 3, read: true });
    assert.deepEqual(pageRead(3, gone), { asked: 3, read: false });
    assert.deepEqual(pageRead(3, { ...gone, gone: 4 }), {
      asked: 4,
      read: true,
    });
  });
  it("waits while someone is typing on it", () => {
    assert.deepEqual(pageRead(null, { ...gone, typing: true }), {
      asked: null,
      read: false,
    });
  });
  it("reads it again once its Activity is back, and otherwise never", () => {
    const back = { gone: null, loaded: true, typing: false };
    assert.deepEqual(pageRead(3, back), { asked: null, read: true });
    assert.deepEqual(pageRead(null, back), { asked: null, read: false });
    assert.deepEqual(pageRead(3, { ...back, loaded: false }), {
      asked: 3,
      read: false,
    });
  });
});
