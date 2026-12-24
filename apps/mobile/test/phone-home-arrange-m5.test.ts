import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type HomeLayout,
  type HomeLayoutDraft,
  plainHomeDesign,
  type SaveHomeLayout,
} from "@hum/session";
import { arrangePlace, createHomeArrange } from "../src/home/arrange.ts";

const A = "30000000-0000-4000-8000-00000000000a";
const B = "30000000-0000-4000-8000-00000000000b";
const C = "30000000-0000-4000-8000-00000000000c";
const ids = (layout: Pick<HomeLayoutDraft, "placements"> | null | undefined) =>
  layout?.placements.map(({ pin_id }) => pin_id);

/** Hum's side: one revision, moved by every write. */
function hum() {
  let revision = 1;
  let saved: Omit<SaveHomeLayout, "revision"> = {
    placements: [
      { pin_id: A, size: "medium" },
      { pin_id: B, size: "medium" },
    ],
    design: plainHomeDesign,
  };
  let draft: typeof saved | null = null;
  let refuse: string | null = null;
  const shape = (content: typeof saved): HomeLayoutDraft => ({
    surface: "phone",
    layout_id: null,
    revision,
    placements: content.placements,
    design: content.design ?? plainHomeDesign,
    to_add: content.placements.some(({ pin_id }) => pin_id === C)
      ? []
      : [{ pin_id: C, size: "medium", title: null, color: "iris" }],
  });
  const whole = (): HomeLayout => ({
    ...shape(saved),
    inherited: false,
    has_draft: draft !== null,
  });
  const ok = <T>(value: T) => ({ kind: "ok" as const, value });
  const no = (error: string) => ({
    kind: "refused" as const,
    error: { error } as never,
  });
  const write = <T>(at: number, change: () => T) => {
    if (refuse) return no(refuse);
    if (at !== revision) return no("home_layout_changed");
    revision += 1;
    return ok(change());
  };
  return {
    saved: () => whole(),
    drafted: () => draft,
    refuseWith: (error: string | null) => {
      refuse = error;
    },
    elsewhere: () => {
      revision += 1;
    },
    api: {
      names: async () =>
        ok({ layouts: [], starting: null, phone_starting: null }),
      read: async () => (refuse ? no(refuse) : ok(whole())),
      draft: async () => ok(shape(draft ?? saved)),
      saveDraft: async ({ revision: at, ...content }: SaveHomeLayout) =>
        write(at, () => {
          draft = content;
          return { ...shape(content), revision };
        }),
      save: async ({ revision: at, ...content }: SaveHomeLayout) =>
        write(at, () => {
          saved = content;
          draft = null;
          return whole();
        }),
      discardDraft: async (at: number) =>
        write(at, () => {
          draft = null;
          return whole();
        }),
    },
  };
}

async function open(server = hum()) {
  const lost: string[] = [];
  const arrange = createHomeArrange({
    api: server.api,
    onLost: (error) => lost.push(error),
  });
  await arrange.load();
  return { server, arrange, lost };
}

describe("arranging Home", () => {
  it("leaves the saved Home alone until Save", async () => {
    const { server, arrange } = await open();
    arrange.start();
    assert.equal(arrange.move(B, "earlier"), true);
    assert.equal(arrange.resize(A, "small"), true);
    assert.deepEqual(ids(arrange.state().editing?.draft), [B, A]);
    assert.deepEqual(ids(arrange.state().saved), [A, B]);
    assert.deepEqual(ids(server.saved()), [A, B]);
    assert.equal(await arrange.save(), true);
    assert.deepEqual(ids(server.saved()), [B, A]);
    assert.equal(server.saved().placements[1]?.size, "small");
    assert.equal(server.drafted(), null);
    assert.equal(arrange.state().editing, null);
  });

  it("tells Home how an edit ended until the next one starts", async () => {
    const { server, arrange } = await open();
    arrange.start();
    arrange.move(B, "earlier");
    server.refuseWith("database_unavailable");
    assert.equal(await arrange.save(), false);
    assert.equal(arrange.state().ended, null);
    server.refuseWith(null);
    assert.equal(await arrange.save(), true);
    assert.equal(arrange.state().ended, "saved");
    arrange.start();
    assert.equal(arrange.state().ended, null);
    assert.equal(await arrange.discard(), true);
    assert.equal(arrange.state().ended, "discarded");
  });

  it("sends nothing for a move past the end or a size it already has", async () => {
    const { server, arrange } = await open();
    arrange.start();
    assert.equal(arrange.move(A, "earlier"), false);
    assert.equal(arrange.resize(A, "medium"), false);
    assert.equal(arrange.state().editing?.dirty, false);
    assert.equal(server.drafted(), null);
  });

  it("offers an unfinished draft on return, to resume", async () => {
    const { server, arrange } = await open();
    arrange.start();
    arrange.move(B, "earlier");
    await new Promise((resolve) => setImmediate(resolve));
    assert.ok(server.drafted());
    arrange.close();

    const again = await open(server);
    assert.deepEqual(ids(again.arrange.state().saved), [A, B]);
    again.arrange.start();
    assert.equal(again.arrange.state().editing?.phase, "asking");
    assert.equal(again.arrange.move(A, "later"), false);
    await again.arrange.resume();
    assert.partialDeepStrictEqual(again.arrange.state().editing, {
      phase: "editing",
      dirty: true,
    });
    assert.deepEqual(ids(again.arrange.state().editing?.draft), [B, A]);
  });

  it("discards a draft and keeps the saved Home", async () => {
    const { server, arrange } = await open();
    arrange.start();
    arrange.move(B, "earlier");
    assert.equal(await arrange.discard(), true);
    assert.equal(server.drafted(), null);
    assert.deepEqual(ids(arrange.state().saved), [A, B]);
    assert.equal(arrange.state().editing, null);
  });

  it("keeps the changes on screen when another device moved Home on", async () => {
    const { server, arrange } = await open();
    arrange.start();
    server.elsewhere();
    arrange.move(B, "earlier");
    assert.equal(await arrange.save(), false);
    assert.partialDeepStrictEqual(arrange.state().editing, {
      problem: "changed",
      busy: false,
    });
    assert.deepEqual(ids(arrange.state().editing?.draft), [B, A]);
    await arrange.reload();
    assert.equal(arrange.state().editing, null);
    arrange.start();
    arrange.move(B, "earlier");
    assert.equal(await arrange.save(), true);
  });

  it("restores the usual order as a change to save", async () => {
    const { server, arrange } = await open();
    arrange.start();
    arrange.move(B, "earlier");
    await arrange.save();
    arrange.start();
    assert.equal(arrange.reset([A, B]), true);
    assert.deepEqual(ids(arrange.state().editing?.draft), [A, B]);
    assert.deepEqual(ids(server.saved()), [B, A]);
  });

  it("adds a desktop widget at the end of the phone's Home", async () => {
    const { arrange } = await open();
    arrange.start();
    assert.equal(arrange.add(C), true);
    const draft = arrange.state().editing?.draft;
    assert.deepEqual(ids(draft), [A, B, C]);
    assert.deepEqual(draft?.to_add, []);
  });

  it("drops everything shown when access or the session ends", async () => {
    for (const [error, told] of [
      ["session_ended", ["session_ended"]],
      ["not_found", []],
    ] as const) {
      const { server, arrange, lost } = await open();
      arrange.start();
      server.refuseWith(error);
      assert.equal(await arrange.save(), false);
      assert.deepEqual(arrange.state(), {
        status: "lost",
        saved: null,
        editing: null,
        ended: null,
      });
      assert.deepEqual(lost, told);
    }
  });
});

it("says where a widget sits and which moves it has", () => {
  const { saved } = hum();
  assert.deepEqual(arrangePlace(saved(), A), {
    position: 1,
    count: 2,
    earlier: false,
    later: true,
  });
  assert.equal(arrangePlace(saved(), C), null);
});
