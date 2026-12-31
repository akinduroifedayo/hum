import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { writeSignal } from "../src/api-call.ts";
import {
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
  deep,
  elements,
  mount,
  nameOf,
  type Props,
  unmountAll,
} from "./drive-component.ts";
import { settle } from "./drive-form.ts";

// Once Hum has said a record isn't available, only answers it gives after
// that bring its Activity back (#1701), whichever read said it first and
// whatever happens in between. Words someone typed stay. Invented data.

const { CommentComposer, useCommentControls } = await import(
  "../src/comments/Thread.tsx"
);
const { RecordActivity } = await import("../src/audit/RecordActivity.tsx");

type Activity = ReturnType<typeof open>;
const reads = ["comments", "audit"] as const;
const other = { comments: "audit", audit: "comments" } as const;
const LOADS = { comments: LOADED_COMMENTS, audit: LOADED_PAGE };

/** Loaded, then refused by one read while the other got no answer. */
async function refusedBy(first: (typeof reads)[number], props = {}) {
  hum.audit = LOADED_PAGE;
  hum.comments = LOADED_COMMENTS;
  const a = open(props);
  await a.turn();
  assert.equal(a.sees().entries.length, 2);
  hum[first] = GONE;
  hum[other[first]] = "no answer";
  writeSignal.announce();
  await a.turn();
  assert.deepEqual(a.sees(), CLEARED, `${first} said it`);
  a.since();
  return a;
}
const allFail = (reply: Reply) => {
  hum.audit = reply;
  hum.comments = reply;
};
/** Not one render since the refusal showed anything of the record. */
const neverShowed = (a: Activity, why: string) => {
  const renders = a.since();
  assert.ok(renders.length > 0, why);
  for (const [i, shown] of renders.entries())
    assert.deepEqual(shown, CLEARED, `${why}, render ${i + 1}`);
};

describe("a refusal holds until Hum confirms the record again", () => {
  const down: [string, Reply][] = [
    ["no answer", "no answer"],
    ["500", [500, { error: "server_error" }]],
    ["503", [503, "down"]],
  ];
  for (const first of reads) {
    for (const [name, reply] of down)
      it(`through Try again that gets ${name}, after the ${first} said it`, async () => {
        const a = await refusedBy(first);
        allFail(reply);
        for (let i = 0; i < 2; i++) {
          a.now().retry();
          await a.turn();
        }
        neverShowed(a, name);
      });

    it(`offline and back, while the reads are out, after the ${first} said it`, async () => {
      const a = await refusedBy(first);
      await a.turn({ online: false });
      const waiting = [held("audit"), held("comments")];
      await a.turn({ online: true });
      neverShowed(a, "reads out");
      for (const reply of waiting.flat()) reply("no answer");
      await a.turn();
      neverShowed(a, "reads failed");
    });

    it(`for every Kind, after the ${first} said it`, async () => {
      const a = await refusedBy(first);
      allFail("no answer");
      for (const kind of ["Status", "Comments", null]) {
        a.now().setKind(kind);
        await a.turn();
        neverShowed(a, String(kind));
      }
    });

    it(`through every later save, after the ${first} said it`, async () => {
      const a = await refusedBy(first);
      allFail("no answer");
      writeSignal.announce();
      await a.turn();
      neverShowed(a, "a save");
    });

    it(`until both reads confirm it, after the ${first} said it`, async () => {
      for (const back of reads) {
        const a = await refusedBy(first);
        hum[back] = LOADS[back];
        hum[other[back]] = "no answer";
        a.now().retry();
        await a.turn();
        neverShowed(a, `only the ${back} back`);
        hum[other[back]] = LOADS[other[back]];
        a.now().retry();
        await a.turn();
        assert.deepEqual(a.sees(), LOADED, `both back, ${back} first`);
        unmountAll();
      }
    });
  }

  it("drops what came back when the other read refuses again", async () => {
    const a = await refusedBy("audit");
    hum.audit = LOADED_PAGE;
    hum.comments = GONE;
    a.now().retry();
    await a.turn();
    allFail("no answer");
    a.now().retry();
    await a.turn();
    hum.comments = LOADED_COMMENTS;
    a.now().retry();
    await a.turn();
    neverShowed(a, "history not confirmed since");
  });
});

describe("answers asked for before the refusal", () => {
  it("restore nothing, whichever read they belong to", async () => {
    for (const late of reads) {
      const a = open();
      await a.turn();
      const waiting = held(late);
      hum[other[late]] = GONE;
      writeSignal.announce();
      await a.turn();
      assert.deepEqual(a.sees(), CLEARED, late);
      a.since();
      waiting[0]?.(LOADS[late]);
      await a.turn();
      // The other read coming back doesn't make the late answer count either.
      hum[other[late]] = LOADS[other[late]];
      hum[late] = "no answer";
      a.now().retry();
      await a.turn();
      neverShowed(a, late);
      unmountAll();
      hum.audit = LOADED_PAGE;
      hum.comments = LOADED_COMMENTS;
    }
  });

  it("restore nothing from an older page", async () => {
    hum.audit = [200, { ...(LOADED_PAGE[1] as object), nextCursor: "older" }];
    const a = open();
    await a.turn();
    const waiting = held("audit");
    a.now().loadMore();
    await a.turn();
    hum.comments = GONE;
    a.now().thread?.reload();
    await a.turn();
    assert.deepEqual(a.sees(), CLEARED);
    a.since();
    waiting[0]?.(LOADED_PAGE);
    await a.turn();
    neverShowed(a, "older page");
  });

  it("restore nothing from a comment that was on its way", async () => {
    const a = open();
    await a.turn();
    const waiting = held("post");
    const sending = a.now().thread?.write({ id: "sent", body: "On my way" });
    allFail(GONE);
    a.now().retry();
    a.now().readAgain();
    a.now().thread?.reload();
    await a.turn();
    assert.deepEqual(a.sees(), CLEARED);
    a.since();
    allFail("no answer");
    waiting[0]?.([200, comments("On my way")]);
    assert.equal((await sending)?.ok, true);
    await a.turn();
    neverShowed(a, "the comment's answer");
  });

  it("don't undo a newer confirmed recovery", async () => {
    for (const late of reads) {
      const a = open();
      await a.turn();
      const waiting = held(late);
      a.now().readAgain();
      a.now().thread?.reload();
      await a.turn();
      hum[late] = GONE;
      hum[other[late]] = GONE;
      a.now().readAgain();
      a.now().thread?.reload();
      await a.turn();
      assert.deepEqual(a.sees(), CLEARED);
      hum.audit = LOADED_PAGE;
      hum.comments = LOADED_COMMENTS;
      a.now().retry();
      await a.turn();
      assert.deepEqual(a.sees(), LOADED);
      waiting[0]?.(GONE);
      await a.turn();
      assert.deepEqual(a.sees(), LOADED, late);
      unmountAll();
    }
  });

  it("don't count once the record was left and opened again", async () => {
    const a = open();
    await a.turn();
    const waiting = held("audit");
    a.now().readAgain();
    await a.turn();
    hum.comments = GONE;
    a.now().thread?.reload();
    await a.turn();
    await a.turn({ id: W2 });
    allFail("no answer");
    await a.turn({ id: W1 });
    waiting[0]?.(LOADED_PAGE);
    await a.turn();
    assert.deepEqual(a.sees().entries, []);
  });
});

describe("a record whose history can outlive its comments", () => {
  for (const table of ["asset", "request"]) {
    it(`holds a comments refusal for the comments only: ${table}`, async () => {
      const a = open({ table });
      await a.turn();
      hum.comments = GONE;
      writeSignal.announce();
      await a.turn();
      a.since();
      hum.comments = "no answer";
      a.now().thread?.reload();
      await a.turn();
      for (const shown of a.since())
        assert.deepEqual(shown, {
          entries: ["e1", "e2"],
          comments: [],
          total: 2,
          gone: false,
        });
      hum.comments = LOADED_COMMENTS;
      a.now().thread?.reload();
      await a.turn();
      assert.deepEqual(a.sees(), LOADED);
    });

    it(`gives the history back on its own after it was refused: ${table}`, async () => {
      const a = await refusedBy("audit", { table });
      hum.audit = LOADED_PAGE;
      hum.comments = GONE;
      a.now().retry();
      await a.turn();
      assert.deepEqual(a.sees(), {
        entries: ["e1", "e2"],
        comments: [],
        total: 2,
        gone: false,
      });
    });
  }

  it("asks nothing of comments where there are none", async () => {
    const a = open({ table: "location" });
    await a.turn();
    hum.audit = GONE;
    a.now().retry();
    await a.turn();
    assert.equal(a.sees().gone, true);
    hum.audit = LOADED_PAGE;
    a.now().retry();
    await a.turn();
    assert.deepEqual(a.sees().entries, ["e1", "e2"]);
  });
});

describe("the page that says so itself", () => {
  it("is told once for each refusal, not for each failed try", async () => {
    const a = await refusedBy("comments");
    const first = a.now().goneRead;
    assert.notEqual(first, null);
    allFail("no answer");
    for (let i = 0; i < 3; i++) {
      a.now().retry();
      await a.turn();
      assert.equal(a.now().goneRead, first);
    }
    allFail(GONE);
    a.now().retry();
    await a.turn();
    assert.notEqual(a.now().goneRead, first);
  });
});

// ---- The unsent comment.

const event = { preventDefault() {} };
const attr = (box: Drawn[], name: string, value: unknown) =>
  box.find((e) => e.props[name] === value);
const textOf = (tree: unknown): string =>
  Array.isArray(tree)
    ? tree.map(textOf).join("")
    : typeof tree === "string" || typeof tree === "number"
      ? String(tree)
      : tree && typeof tree === "object" && "props" in tree
        ? textOf((tree as Drawn).props.children)
        : "";
const LOST = "The change didn’t reach Hum. Your draft is kept.";
const NOT_HERE = "This work order isn’t at this site any more.";
const OFFLINE = "Connect to Hum to post your comment.";

/** The comment box on a record's thread, which follows it like the page does. */
function box(a: Activity, edit: Props | null = null) {
  let closed = 0;
  const props = () => ({
    thread: a.now().thread,
    label: "WO-0101",
    edit,
    closeEdit: () => {
      closed++;
    },
  });
  const drawn = mount(CommentComposer as Drawn["type"], props());
  const now = () => {
    drawn.update(props());
    return elements(drawn.tree());
  };
  const field = () => now().find((e) => nameOf(e) === "MentionField");
  const submit = () => attr(now(), "type", "submit");
  return {
    now,
    field,
    submit,
    closed: () => closed,
    type: (body: string) => {
      field()?.props.onChange(body, []);
      now();
    },
    focus: () =>
      now()
        .find((e) => e.type === "form")
        ?.props.onFocus?.(event),
    blur: () =>
      now()
        .find((e) => e.type === "form")
        ?.props.onBlur?.({
          currentTarget: { contains: () => false },
          relatedTarget: null,
        }),
    /** Every way to send what is in the box. */
    sendAll: async () => {
      const at = now();
      at.find((e) => e.type === "form")?.props.onSubmit(event);
      field()?.props.onKeyDown({ ...event, ctrlKey: true, key: "Enter" });
      field()?.props.onKeyDown({ ...event, metaKey: true, key: "Enter" });
      attr(at, "children", "Post as new comment")?.props.onClick();
      await settle();
      now();
    },
    says: () => textOf(now()[0]),
  };
}
const draft = (over: Props = {}) => ({
  id: "00000000-0000-4000-8000-0000000000d1",
  body: "Not sent yet",
  mentions: [],
  toRequester: false,
  photos: [],
  saved: false,
  ...over,
});
const photo = (n: number) => ({
  id: `00000000-0000-4000-8000-0000000000f${n}`,
  name: `photo-${n}.jpg`,
  byte_size: 4,
  part_size: 4,
  digest: "0",
  file: new Blob(["test"]),
});
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
/** Reading and hashing a photo takes the machine's own time. */
const until = async (done: () => boolean) => {
  for (let i = 0; i < 400 && !done(); i++) await pause(5);
};
const parts = () => sent.filter((s) => s.startsWith("PUT"));
const posts = () => sent.filter((s) => s.startsWith("POST"));

const realDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
afterEach(() => {
  if (realDocument) Object.defineProperty(globalThis, "document", realDocument);
});

describe("an unsent comment while its record isn't available", () => {
  it("can't be sent any way, and can once the record is back, unchanged", async () => {
    for (const first of reads) {
      const a = open();
      await a.turn();
      const b = box(a);
      b.type("Not sent yet");
      assert.equal(b.submit()?.props.disabled, false);
      hum[first] = GONE;
      hum[other[first]] = "no answer";
      writeSignal.announce();
      await a.turn();
      assert.equal(b.field()?.props.body, "Not sent yet");
      assert.equal(b.submit()?.props.disabled, true, first);
      await b.sendAll();
      assert.deepEqual(sent, [], first);
      hum.audit = LOADED_PAGE;
      hum.comments = LOADED_COMMENTS;
      a.now().retry();
      await a.turn();
      assert.equal(b.field()?.props.body, "Not sent yet");
      assert.equal(b.submit()?.props.disabled, false);
      b.now()
        .find((e) => e.type === "form")
        ?.props.onSubmit(event);
      await settle();
      assert.equal(posts().length, 1);
      sent.length = 0;
      unmountAll();
    }
  });

  it("can't be retried once saved, nor posted as new after a late edit", async () => {
    const a = open();
    await a.turn();
    a.now().thread?.drafts.set(
      "new",
      draft({ saved: true, photos: [photo(1)] }) as never,
    );
    const saved = box(a);
    const shown = a.now().thread?.comments[0] as unknown as Props;
    const edit = box(a, shown);
    edit.type("Bearing is quiet");
    hum.post = [409, { error: "comment_edit_window" }];
    edit
      .now()
      .find((e) => e.type === "form")
      ?.props.onSubmit(event);
    await settle();
    await a.turn();
    assert.ok(attr(edit.now(), "children", "Post as new comment"));
    sent.length = 0;
    allFail(GONE);
    writeSignal.announce();
    await a.turn();
    await saved.sendAll();
    await edit.sendAll();
    assert.deepEqual(sent, []);
    assert.equal(edit.field()?.props.body, "Bearing is quiet");
    assert.equal(
      attr(edit.now(), "children", "Post as new comment")?.props.disabled,
      true,
    );
  });

  it("stops between photos when the refusal lands, and picks up after", async () => {
    const a = open();
    await a.turn();
    a.now().thread?.drafts.set(
      "new",
      draft({ photos: [photo(1), photo(2)] }) as never,
    );
    const b = box(a);
    const waiting = held("part");
    b.now()
      .find((e) => e.type === "form")
      ?.props.onSubmit(event);
    await until(() => waiting.length > 0);
    assert.equal(parts().length, 1);
    allFail(GONE);
    writeSignal.announce();
    await a.turn();
    hum.part = [200, {}];
    waiting[0]?.([200, {}]);
    await pause(60);
    assert.equal(parts().length, 1, "the second photo waits");
    assert.equal(b.closed(), 0);
    assert.equal(b.field()?.props.body, "Not sent yet");
    hum.audit = LOADED_PAGE;
    const back = comments("Not sent yet");
    hum.comments = [
      200,
      { ...back, comments: [{ ...back.comments[0], id: draft().id }] },
    ];
    a.now().retry();
    await a.turn();
    b.now()
      .find((e) => e.type === "form")
      ?.props.onSubmit(event);
    await until(() => b.closed() > 0);
    assert.equal(parts().length, 3);
    assert.equal(posts().length, 1, "its words were already in");
    assert.equal(b.closed(), 1);
  });

  it("starts nothing new, and keeps its words and photos editable", async () => {
    hum.comments = [
      200,
      {
        ...comments("Bearing is noisy"),
        mentionable: [
          { kind: "person", id: "p-3", name: "Someone", detail: "" },
        ],
      },
    ];
    const a = open();
    await a.turn();
    a.now().thread?.drafts.set("new", draft({ photos: [photo(1)] }) as never);
    const b = box(a);
    allFail(GONE);
    writeSignal.announce();
    await a.turn();
    for (const label of ["Attach a photo", "Mention someone"])
      assert.equal(attr(b.now(), "aria-label", label)?.props.disabled, true);
    assert.deepEqual(b.field()?.props.mentionable, []);
    assert.equal(b.field()?.props.readOnly, false);
    assert.equal(b.field()?.props.disabled, undefined);
    assert.ok(b.says().includes("photo-1.jpg"));
    b.type("Still mine to change");
    assert.equal(b.field()?.props.body, "Still mine to change");
    const remove = attr(b.now(), "children", "Remove photo");
    assert.equal(remove?.props.disabled, false);
    remove?.props.onClick({ currentTarget: null });
    assert.ok(!b.says().includes("photo-1.jpg"));
  });

  it("keeps its box while the caret is in it, and lets it go after", async () => {
    const a = open();
    await a.turn();
    const b = box(a);
    b.focus();
    b.type("x");
    allFail(GONE);
    writeSignal.announce();
    await a.turn();
    b.type("");
    await a.turn();
    assert.ok(b.field(), "emptied, with the caret in it");
    assert.equal(a.now().thread?.writing, true, "the page waits");
    b.blur();
    await a.turn();
    assert.equal(b.field(), undefined);
    await a.turn();
    assert.equal(a.now().thread?.writing, false);
  });

  it("hides an edit nobody changed, and keeps one somebody did", async () => {
    const a = open();
    await a.turn();
    const shown = a.now().thread?.comments[0] as unknown as Props;
    const untouched = box(a, shown);
    untouched.focus();
    const changed = box(a, { ...shown, id: "c2" });
    changed.type("Bearing is quiet");
    allFail(GONE);
    writeSignal.announce();
    await a.turn();
    assert.equal(untouched.field(), undefined);
    assert.equal(changed.field()?.props.body, "Bearing is quiet");
    assert.ok(!changed.says().includes("Bearing is noisy"));
  });

  it("finds a changed edit again when its box moves to another column", async () => {
    const a = open();
    await a.turn();
    const shown = a.now().thread?.comments[0] as unknown as Props;
    box(a, shown).type("Bearing is quiet");
    allFail(GONE);
    writeSignal.announce();
    await a.turn();
    let editing: unknown;
    mount(() => {
      editing = useCommentControls(a.now().thread).editing;
      return null;
    }, {}).tree();
    assert.equal((editing as Props | null)?.id, shown.id);
  });
});

describe("what the page says about it", () => {
  it("never calls Hum's own not found a change that didn't reach it", async () => {
    const a = open();
    await a.turn();
    const b = box(a);
    b.type("Not sent yet");
    hum.post = GONE;
    b.now()
      .find((e) => e.type === "form")
      ?.props.onSubmit(event);
    await settle();
    await a.turn();
    // The reads still have the record: it was about something in it.
    assert.deepEqual(a.sees(), LOADED);
    assert.ok(!b.says().includes(LOST), b.says());
    assert.ok(
      b.says().includes("Hum didn’t apply this change. Your draft is kept."),
      "never kept without saying why",
    );
    assert.equal(b.submit()?.props.disabled, false);
  });

  it("drops that line when the refusal comes, for good", async () => {
    const a = open();
    await a.turn();
    const b = box(a);
    b.type("Not sent yet");
    hum.post = "no answer";
    b.now()
      .find((e) => e.type === "form")
      ?.props.onSubmit(event);
    await settle();
    assert.ok(b.says().includes(LOST), "a lost connection says so, as before");
    allFail(GONE);
    writeSignal.announce();
    await a.turn();
    assert.ok(!b.says().includes(LOST));
    await a.turn({ online: false });
    assert.ok(!b.says().includes(OFFLINE));
    hum.audit = LOADED_PAGE;
    hum.comments = LOADED_COMMENTS;
    await a.turn({ online: true });
    assert.deepEqual(a.sees(), LOADED);
    assert.ok(!b.says().includes(LOST));
  });

  it("says only that the record isn't here, whatever fails beside it", async () => {
    const text = (a: Activity) =>
      deep(RecordActivity as (props: never) => unknown, {
        activity: a.now(),
      })
        .flatMap((e) => [e.props.children].flat(9))
        .filter((c) => typeof c === "string");
    const failed = [
      LOST,
      OFFLINE,
      "Couldn’t load comments",
      "Connect to Hum to load comments.",
      "Couldn’t load activity.",
    ];
    for (const [table, words] of [
      ["work_order", NOT_HERE],
      ["asset", "This record is no longer available at this site."],
    ] as const) {
      hum.comments = GONE;
      hum.audit = "no answer";
      const a = open({ table });
      await a.turn();
      for (const online of [true, false]) {
        await a.turn({ online });
        const said = text(a);
        assert.equal(said.filter((s) => s === words).length, 1, `${said}`);
        for (const line of failed) assert.ok(!said.includes(line), line);
      }
      unmountAll();
    }
  });
});
