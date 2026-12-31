import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { writeSignal } from "../src/api-call.ts";
import { withWrites } from "../src/comment-writes.ts";
import {
  audit,
  CLEARED,
  comments,
  GONE,
  held,
  hum,
  LOADED,
  LOADED_COMMENTS,
  LOADED_PAGE,
  open,
  type Reply,
  sent,
  W1,
  W2,
} from "./activity-unavailable-rig.ts";
import {
  type Drawn,
  elements,
  mount,
  nameOf,
  type Props,
  unmountAll,
} from "./drive-component.ts";
import { settle } from "./drive-form.ts";

// In what order Hum was asked decides what may show (#1701): nothing asked for
// before a refusal ever does again, while an ordinary overlap of answers loses
// no comment. Through the shipped hooks and box. Invented data.

const { CommentComposer, useCommentControls } = await import(
  "../src/comments/Thread.tsx"
);

type Activity = ReturnType<typeof open>;
const base = comments("");
const DRAFT = "00000000-0000-4000-8000-0000000000d1";
const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const C0 = uuid(10);
const C1 = uuid(20);
const N1 = uuid(30);
const N2 = uuid(40);
/** The nth version of a comment: its first has the comment's own id. */
const version = (id: string, n: number) =>
  n === 1 ? id : id.replace("0000-4000", `000${n}-4000`);
/** A thread of these comments, each with the versions Hum has of it. */
const thread = (
  ...rows: [id: string, ...bodies: (string | null)[]][]
): Reply => [
  200,
  {
    ...base,
    comments: rows.map(([id]) => ({
      ...base.comments[0],
      id,
      body: null,
      created_by: "p-1",
      created_at: new Date().toISOString(),
    })),
    versions: rows.flatMap(([id, ...bodies]) =>
      bodies.map((body, i) => ({
        id: version(id, i + 1),
        site_id: "s1",
        comment_id: id,
        number: i + 1,
        kind: i === 0 ? "post" : body === null ? "withdraw" : "edit",
        body,
        mentions: [],
        created_by: "p-1",
        author_name: "Example Person",
        made_at: new Date().toISOString(),
        created_at: new Date().toISOString(),
      })),
    ),
  },
];
const FIRST = [C0, "Bearing is noisy"] as const;
const BEFORE = thread([...FIRST]);
const SENT = thread([...FIRST], [DRAFT, "On my way"]);
const bodies = (a: Activity) =>
  a
    .now()
    .thread?.comments.map((c) => (c.withdrawn ? "withdrawn" : c.body))
    .sort();

const event = { preventDefault() {} };
const photo = {
  id: "00000000-0000-4000-8000-0000000000f1",
  name: "photo-1.jpg",
  byte_size: 4,
  part_size: 4,
  digest: "0",
  file: new Blob(["test"]),
};
const parts = () => sent.filter((s) => s.startsWith("PUT"));
const posts = () => sent.filter((s) => s.startsWith("POST"));
const textOf = (tree: unknown): string =>
  Array.isArray(tree)
    ? tree.map(textOf).join("")
    : typeof tree === "string"
      ? tree
      : tree && typeof tree === "object" && "props" in tree
        ? textOf((tree as Drawn).props.children)
        : "";
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** The comment box over this Activity's thread, with a draft waiting in it. */
function box(a: Activity, draft: Props = {}) {
  let closed = 0;
  a.now().thread?.drafts.set("new", {
    id: DRAFT,
    body: "On my way",
    mentions: [],
    toRequester: false,
    photos: [],
    saved: false,
    edit: null,
    ...draft,
  } as never);
  const props = () => ({
    thread: a.now().thread,
    label: "WO-0101",
    edit: null,
    closeEdit: () => {
      closed++;
    },
  });
  const drawn = mount(CommentComposer as Drawn["type"], props());
  const now = () => {
    // The page draws a new box once this one closes.
    if (closed > 0) return [];
    drawn.update(props());
    return elements(drawn.tree());
  };
  const field = () => now().find((e) => nameOf(e) === "MentionField");
  return {
    now,
    field,
    closed: () => closed,
    says: () => textOf(now()[0]),
    submit: () => now().find((e) => e.props.type === "submit"),
    send: async () => {
      now()
        .find((e) => e.type === "form")
        ?.props.onSubmit(event);
      await settle();
      now();
    },
  };
}
const turns = async (a: Activity, b: ReturnType<typeof box>) => {
  for (let i = 0; i < 4; i++) {
    b.now();
    await a.turn();
  }
};
const back = (rows: Reply = BEFORE) => {
  hum.audit = LOADED_PAGE;
  hum.comments = rows;
};
const down = (reply: Reply) => {
  hum.audit = reply;
  hum.comments = reply;
};
afterEach(() => unmountAll());

/** A comment sent and still unanswered while its record went and came back. */
async function heldPost(draft: Props = {}) {
  back();
  const a = open();
  await a.turn();
  const b = box(a, draft);
  const waiting = held("post");
  await b.send();
  assert.equal(waiting.length, 1);
  down(GONE);
  writeSignal.announce();
  await a.turn();
  assert.deepEqual(a.sees(), CLEARED);
  return { a, b, answer: (reply: Reply) => waiting[0]?.(reply) };
}

describe("a comment Hum took before it refused the record", () => {
  it("never puts its own old answer back, once the record is", async () => {
    const { a, b, answer } = await heldPost();
    back(thread([N1, "Fresh words"]));
    a.now().retry();
    await a.turn();
    assert.deepEqual(bodies(a), ["Fresh words"]);
    hum.comments = "no answer";
    a.since();
    answer(SENT);
    await turns(a, b);
    for (const shown of a.since())
      assert.deepEqual(shown.comments, ["Fresh words"]);
    assert.equal(b.closed(), 0, "the read that would say got no answer");
    assert.equal(b.field()?.props.body, "On my way");
  });

  it("counts as sent once a fresh read holds it, and only then", async () => {
    const { a, b, answer } = await heldPost({ photos: [photo] });
    back();
    a.now().retry();
    await a.turn();
    const reads = held("comments");
    answer(SENT);
    await turns(a, b);
    await pause(20);
    assert.deepEqual(parts(), [], "no photo on the old answer");
    assert.equal(b.closed(), 0);
    assert.ok(b.says().includes("photo-1.jpg"));
    assert.equal(b.field()?.props.readOnly, true, "the words may be in");
    hum.comments = SENT;
    for (const reply of reads) reply(SENT);
    await turns(a, b);
    await pause(30);
    await turns(a, b);
    assert.equal(parts().length, 1);
    assert.equal(b.closed(), 1);
    assert.equal(posts().length, 1);
    assert.deepEqual(bodies(a), ["Bearing is noisy", "On my way"]);
  });

  it("stays a draft with the same id when the fresh read lacks it", async () => {
    const { a, b, answer } = await heldPost({ photos: [photo] });
    answer(SENT);
    await turns(a, b);
    assert.deepEqual(a.sees(), CLEARED);
    assert.equal(b.submit()?.props.disabled, true);
    back();
    a.now().retry();
    await turns(a, b);
    assert.equal(b.closed(), 0);
    assert.deepEqual(parts(), []);
    assert.equal(b.field()?.props.body, "On my way");
    assert.equal(b.field()?.props.readOnly, false);
    assert.equal(b.submit()?.props.disabled, false);
    let id = "";
    const real = globalThis.fetch;
    globalThis.fetch = (async (path: string, init?: RequestInit) => {
      if (init?.method === "POST") id = JSON.parse(String(init.body)).id;
      return real(path, init);
    }) as typeof fetch;
    hum.post = SENT;
    hum.comments = SENT;
    await b.send();
    await pause(30);
    await turns(a, b);
    assert.equal(id, DRAFT);
    assert.equal(b.closed(), 1);
  });

  it("restores nothing when the answer comes at any other moment, or never", async () => {
    for (const when of ["gone", "half back", "back"] as const)
      for (const reply of [SENT, "no answer", GONE] as const) {
        const { a, b, answer } = await heldPost();
        if (when !== "gone") {
          hum.audit = LOADED_PAGE;
          hum.comments = when === "back" ? BEFORE : "no answer";
          a.now().retry();
          await a.turn();
        }
        answer(reply);
        await turns(a, b);
        const shown = when === "back" ? ["Bearing is noisy"] : [];
        assert.deepEqual(bodies(a), shown, `${when}, ${reply}`);
        assert.equal(b.closed(), 0);
        back();
        a.now().retry();
        await turns(a, b);
        assert.deepEqual(bodies(a), ["Bearing is noisy"]);
        assert.equal(b.field()?.props.body, "On my way");
        assert.equal(b.submit()?.props.disabled, false);
        unmountAll();
        sent.length = 0;
      }
  });
});

describe("what was asked for before the refusal", () => {
  it("stays out after full recovery: a page, an older page and a read", async () => {
    for (const which of ["page", "older", "read"] as const) {
      hum.audit = [200, audit(["e1", "e2"], "older")];
      hum.comments = LOADED_COMMENTS;
      const a = open();
      await a.turn();
      const old = held(which === "read" ? "comments" : "audit");
      if (which === "older") a.now().loadMore();
      else if (which === "page") a.now().readAgain();
      else a.now().thread?.reload();
      await a.turn();
      assert.equal(old.length, 1);
      if (which === "read") hum.audit = GONE;
      else hum.comments = GONE;
      if (which === "read") a.now().readAgain();
      else a.now().thread?.reload();
      await a.turn();
      assert.equal(a.sees().gone, true);
      hum.audit = LOADED_PAGE;
      hum.comments = LOADED_COMMENTS;
      a.now().retry();
      await a.turn();
      assert.deepEqual(a.sees(), LOADED);
      hum.audit = "no answer";
      hum.comments = "no answer";
      old[0]?.(which === "read" ? BEFORE : [200, audit(["old1", "old2"])]);
      await a.turn();
      assert.deepEqual(a.sees(), LOADED, which);
      unmountAll();
    }
  });

  it("leaves no old count behind when another Kind brings the record back", async () => {
    hum.audit = [200, audit(["e1", "e2", "e3"])];
    const a = open();
    await a.turn();
    assert.equal(a.sees().total, 4);
    const old = held("audit");
    a.now().readAgain();
    await a.turn();
    hum.comments = GONE;
    a.now().thread?.reload();
    await a.turn();
    a.since();
    a.now().setKind("Status");
    hum.audit = LOADED_PAGE;
    hum.comments = LOADED_COMMENTS;
    a.now().thread?.reload();
    await a.turn();
    old[0]?.([200, audit(["e1", "e2", "e3"])]);
    await a.turn();
    assert.ok(!a.since().some(({ total }) => total === 4));
  });
});

describe("a refusal and where someone goes", () => {
  it("holds for a record left and opened again, by the page or a new one", async () => {
    const a = open();
    await a.turn();
    down(GONE);
    writeSignal.announce();
    await a.turn();
    back(LOADED_COMMENTS);
    await a.turn({ id: W2 });
    assert.deepEqual(a.sees(), LOADED, "another record is untouched");
    down("no answer");
    a.since();
    await a.turn({ id: W1 });
    assert.deepEqual(a.sees(), CLEARED);
    for (const shown of a.since()) assert.deepEqual(shown.entries, []);
    unmountAll();
    const again = open({}, a.who);
    await again.turn();
    assert.deepEqual(again.sees(), CLEARED, "a new page");
    for (const other of ["org/p-2/s1", "org/p-1/other", "org2/p-1/s1"]) {
      const b = open({}, other);
      await b.turn();
      assert.equal(b.sees().gone, false, other);
    }
    back(LOADED_COMMENTS);
    again.now().retry();
    await again.turn();
    assert.deepEqual(again.sees(), LOADED);
  });

  it("holds through a change of role, and of site and back", async () => {
    const a = open({ scope: "org/p-1/role/admin" });
    await a.turn();
    down(GONE);
    writeSignal.announce();
    await a.turn();
    down("no answer");
    await a.turn({ scope: "org/p-1/role/regular" });
    assert.deepEqual(a.sees(), CLEARED);
    await a.turn({ scope: "org/p-1/elsewhere/regular" });
    assert.equal(a.sees().gone, false);
    await a.turn({ scope: "org/p-1/role/admin" });
    assert.deepEqual(a.sees(), CLEARED);
  });

  it("counts a refusal that lands after leaving, for that record alone", async () => {
    const a = open();
    await a.turn();
    const waiting = held("audit");
    a.now().readAgain();
    await a.turn();
    back(LOADED_COMMENTS);
    await a.turn({ id: W2 });
    assert.deepEqual(a.sees(), LOADED);
    waiting[0]?.(GONE);
    await a.turn();
    assert.deepEqual(a.sees(), LOADED);
    down("no answer");
    await a.turn({ id: W1 });
    assert.deepEqual(a.sees(), CLEARED);
  });

  it("doesn't let that refusal undo a page asked for later", async () => {
    const a = open();
    await a.turn();
    const waiting = held("audit");
    a.now().readAgain();
    await a.turn();
    back(LOADED_COMMENTS);
    a.now().setKind("Status");
    await a.turn();
    waiting[0]?.(GONE);
    await a.turn();
    assert.equal(a.sees().gone, false);
    assert.deepEqual(a.sees().entries, ["e1", "e2"]);
  });

  it("goes and comes back in every view of the record at once", async () => {
    const a = open();
    await a.turn();
    const b = open({}, a.who);
    await b.turn();
    down(GONE);
    b.now().retry();
    b.now().thread?.reload();
    await b.turn();
    await a.turn();
    assert.deepEqual(a.sees(), CLEARED);
    back(LOADED_COMMENTS);
    b.now().retry();
    await b.turn();
    for (const view of [a, b]) {
      await view.turn();
      assert.deepEqual(view.sees(), LOADED);
    }
  });

  it("does nothing to a role or site change with no refusal", async () => {
    const a = open({ scope: "org/p-1/calm/admin" });
    await a.turn();
    for (const scope of ["org/p-1/calm/regular", "org/p-1/calm2/regular"]) {
      await a.turn({ scope });
      assert.deepEqual(a.sees(), LOADED);
    }
  });
});

describe("ordinary answers that overlap", () => {
  const starts = async () => {
    back();
    const a = open();
    await a.turn();
    return a;
  };
  const write = (a: Activity, id: string, body: object = {}, of?: string) =>
    a.now().thread?.write({ id, ...body }, of);

  it("keeps a new comment when a read asked for first answers last", async () => {
    const a = await starts();
    const reads = held("comments");
    a.now().thread?.reload();
    await a.turn();
    hum.post = SENT;
    await write(a, DRAFT);
    await a.turn();
    hum.comments = "no answer";
    reads[0]?.(BEFORE);
    await a.turn();
    assert.deepEqual(bodies(a), ["Bearing is noisy", "On my way"]);
  });

  it("shows a comment once when a read asked for later answers first without it", async () => {
    for (const next of [SENT, "no answer", [500, {}]] as Reply[]) {
      const a = await starts();
      const b = box(a);
      const waiting = held("post");
      await b.send();
      a.now().thread?.reload();
      await a.turn();
      assert.deepEqual(bodies(a), ["Bearing is noisy"]);
      hum.comments = next;
      waiting[0]?.(SENT);
      await turns(a, b);
      assert.deepEqual(bodies(a), ["Bearing is noisy", "On my way"]);
      assert.equal(b.closed(), 1, "it was sent");
      assert.equal(posts().length, 1);
      assert.equal(a.now().thread?.drafts.size, 0);
      back(SENT);
      a.now().thread?.reload();
      await a.turn();
      assert.deepEqual(bodies(a), ["Bearing is noisy", "On my way"], "once");
      sent.length = 0;
      unmountAll();
    }
  });

  it("keeps both of two comments, edits or withdrawals, answered in either order", async () => {
    const start = thread([...FIRST], [C1, "Belt slips"]);
    const each: [string, [string, string | undefined, Reply][], string[]][] = [
      [
        "comments",
        [
          [N1, undefined, thread([...FIRST], [C1, "Belt slips"], [N1, "One"])],
          [N2, undefined, thread([...FIRST], [C1, "Belt slips"], [N2, "Two"])],
        ],
        ["Bearing is noisy", "Belt slips", "One", "Two"],
      ],
      [
        "an edit and a withdrawal",
        [
          [
            version(C0, 2),
            C0,
            thread([C0, "Bearing is noisy", "Quiet"], [C1, "Belt slips"]),
          ],
          [version(C1, 2), C1, thread([...FIRST], [C1, "Belt slips", null])],
        ],
        ["Quiet", "withdrawn"],
      ],
      [
        "two edits of one comment",
        [
          [
            version(C0, 2),
            C0,
            thread([C0, "Bearing is noisy", "Second"], [C1, "Belt slips"]),
          ],
          [
            version(C0, 3),
            C0,
            thread(
              [C0, "Bearing is noisy", "Second", "Third"],
              [C1, "Belt slips"],
            ),
          ],
        ],
        ["Third", "Belt slips"],
      ],
    ];
    for (const [name, writes, expected] of each)
      for (const order of [
        [0, 1],
        [1, 0],
      ]) {
        back(start);
        const a = open();
        await a.turn();
        const waiting = held("post");
        for (const [id, of] of writes) void write(a, id, {}, of);
        await settle();
        down("no answer");
        for (const i of order) {
          waiting[i]?.(writes[i]?.[2] as Reply);
          await a.turn();
        }
        assert.deepEqual(
          bodies(a)?.toSorted(),
          expected.toSorted(),
          `${name}, ${order}`,
        );
        unmountAll();
      }
  });

  it("lets a read asked for afterwards have the last word", async () => {
    const a = await starts();
    hum.post = SENT;
    await write(a, DRAFT);
    await a.turn();
    a.now().thread?.reload();
    await a.turn();
    assert.deepEqual(bodies(a), ["Bearing is noisy"]);
  });

  it("drops an accepted comment with the rest when the record is refused", async () => {
    const a = await starts();
    const waiting = held("post");
    void write(a, DRAFT);
    a.now().thread?.reload();
    await a.turn();
    hum.comments = "no answer";
    waiting[0]?.(SENT);
    await a.turn();
    assert.deepEqual(bodies(a), ["Bearing is noisy", "On my way"]);
    hum.audit = GONE;
    a.now().readAgain();
    await a.turn();
    assert.deepEqual(a.sees(), CLEARED);
    back();
    a.now().retry();
    await a.turn();
    assert.deepEqual(bodies(a), ["Bearing is noisy"]);
  });

  it("keeps an edit someone began when its comment's withdrawal proves nothing", async () => {
    const a = await starts();
    const comment = a.now().thread?.comments[0];
    assert.ok(comment);
    a.now().thread?.drafts.set(C0, { edit: comment } as never);
    const page = globalThis as unknown as { window: { confirm?: unknown } };
    const was = page.window.confirm;
    page.window.confirm = () => true;
    let controls: ReturnType<typeof useCommentControls> | undefined;
    mount(() => {
      controls = useCommentControls(a.now().thread);
      return null;
    }, {}).tree();
    const waiting = held("post");
    const done = controls?.withdraw({ ...comment, mayWithdraw: true })?.();
    await settle();
    down(GONE);
    writeSignal.announce();
    await a.turn();
    waiting[0]?.(thread([C0, "Bearing is noisy", null]));
    await done;
    page.window.confirm = was;
    assert.equal(a.now().thread?.drafts.has(C0), true);
  });

  it("adds nothing a read already holds", () => {
    const rows = SENT[1] as Parameters<typeof withWrites>[0];
    assert.deepEqual(
      withWrites(rows, 1, [{ id: DRAFT, rows, landed: 1 }]),
      rows,
    );
  });
});
