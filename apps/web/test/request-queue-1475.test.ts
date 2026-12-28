import assert from "node:assert/strict";
import { after, afterEach, before, describe, it } from "node:test";
import type { AgentProposalView } from "@hum/session";
import {
  button,
  type Drawn,
  elements,
  mount,
  nameOf,
  one,
  unmountAll,
} from "./drive-component.ts";
import { pressed } from "./drive-form.ts";

// One queue holds every kind (#1475): deciding a request, a comment edit or a
// status move leaves the other previews, what is typed in them and their Undo
// alone. Invented sample data only.
const { AgentProposalsInbox } = await import(
  "../src/conflicts/AgentProposalsInbox.tsx"
);
const { proposalsCopy } = await import("../src/agent-proposals-copy.ts");

const noop = () => {};
const page = globalThis as {
  CSS?: unknown;
  document?: unknown;
  requestAnimationFrame?: unknown;
};
before(() => {
  page.requestAnimationFrame = (run: () => void) => setImmediate(run);
  page.document = {
    visibilityState: "visible",
    addEventListener: noop,
    removeEventListener: noop,
    querySelector: () => null,
  };
  page.CSS = { escape: (text: string) => text };
});
afterEach(unmountAll);
after(() => {
  delete page.CSS;
  delete page.document;
  delete page.requestAnimationFrame;
});

const SITE = "6f1c2a52-0d0e-4b65-9a57-1f0d7c3b9a01";
const words = (value: string) => ({ value, names: [] });
const row = (
  field: "comment" | "description" | "status",
  proposed: string,
): AgentProposalView["rows"][number] => ({
  field,
  base: words(""),
  now: words(""),
  proposed: words(proposed),
  changed_since: null,
  saved: null,
  outcome: null,
});
const base: Omit<AgentProposalView, "id" | "kind" | "created_at"> = {
  site_id: SITE,
  agent: {
    id: "a1",
    name: "Line Watch",
    acting_role: "Technician",
    acting_company: false,
    site_code: "D02",
    key_ending: "7Q2m",
    key_revoked_at: null,
  },
  record: {
    id: "w1",
    code: "WO-1042",
    title: "Replace seal",
    status: "planned",
  },
  place: null,
  rows: [],
  reason: "Bearing at 92 °C",
  sources: [],
  cited: false,
  may_decide: true,
  needs: { roles: ["Technician"], site_code: "D02" },
  waits_for: { names: [], more: 0 },
  state: "waiting",
  final: false,
  decided: null,
  undo_until: null,
  reject_reason: null,
  closed_as: null,
  seen: {},
  urgency: null,
};
const edit: AgentProposalView = {
  ...base,
  id: "edit",
  kind: "comment_edit",
  created_at: "2026-12-09T08:00:00.000Z",
  rows: [row("comment", "Belt is worn at the drive end")],
  comment: {
    mentions: [],
    now_mentions: [],
    tells: [],
    confirm_until: "2099-12-09T08:15:00.000Z",
  },
};
const request: AgentProposalView = {
  ...base,
  id: "request",
  kind: "request_create",
  created_at: "2026-12-09T08:01:00.000Z",
  record: null,
  place: {
    location: { id: "l1", code: "LOC-1", name: "Bay 2" },
    asset: { id: "m1", code: "M-304", name: "Filler" },
    path: ["Bay 2"],
  },
  rows: [row("description", "Outfeed bearing is running hot")],
};
const comment: AgentProposalView = {
  ...edit,
  id: "comment",
  kind: "comment",
  created_at: "2026-12-09T08:03:00.000Z",
};
const move: AgentProposalView = {
  ...base,
  id: "move",
  kind: "status_move",
  created_at: "2026-12-09T08:02:00.000Z",
  rows: [row("status", "in_progress")],
};

/** The inbox on those three, and the block of the one open, as a person uses it. */
async function open(first: string, moving = move) {
  const all = new Map([edit, request, moving, comment].map((v) => [v.id, v]));
  const listed = new Set([
    "edit",
    "request",
    "move",
    ...(first === "comment" ? [first] : []),
  ]);
  const toasts: { text: string; action?: { label: string } }[] = [];
  const undone: string[] = [];
  const opened: string[] = [];
  const waiting = new Map<string, (answer: unknown) => void>();
  const later = (id: string) =>
    new Promise((done) => {
      waiting.set(id, done);
    });
  const props = {
    api: {
      queue: async () => ({
        ok: true,
        value: {
          proposals: [...all.values()]
            .filter((v) => listed.has(v.id))
            .map((v) => ({
              ...v,
              place_name: v.place?.asset?.code ?? null,
              fields: v.rows.map((r) => r.field),
            })),
        },
      }),
      detail: async (id: string) => ({
        ok: true,
        value: { proposal: all.get(id), earlier: [] },
      }),
      confirm: later,
      reject: later,
      undo: async (id: string) => {
        undone.push(id);
        return { ok: true, value: { proposal: all.get(id) } };
      },
      holdUndo: async () => ({ left_ms: 10_000, held: false }),
    },
    siteId: SITE,
    siteName: "North plant",
    timeZone: "America/Chicago",
    layout: "wide",
    online: true,
    segments: null,
    waiting: null as number | null,
    notify: (text: string, _done?: boolean, action?: { label: string }) =>
      toasts.push({ text, ...(action && { action }) }),
    onOpenRecord: (_table: string, id: string) => opened.push(id),
    onCountsChanged: noop,
  };
  const inbox = mount(AgentProposalsInbox as Drawn["type"], props);
  const drain = async () => {
    for (let i = 0; i < 6; i++) {
      inbox.tree();
      await new Promise((done) => setImmediate(done));
    }
  };
  const block = () => one(inbox.tree(), "ProposalBlock").props;
  const shown = () => block().view.id as string;
  const pick = async (id: string) => {
    elements(inbox.tree())
      .find((e) => e.props["data-row-id"] === id)
      ?.props.onClick(pressed());
    await drain();
  };
  await drain();
  await pick(first);
  return {
    toasts,
    undone,
    opened,
    shown,
    /** Every program named beside a title: in the list, then in the header. */
    programs: () => {
      const tree = inbox.tree();
      const header = one(tree, "RecordHeader");
      return [
        ...elements(tree),
        ...elements(mount(header.type, header.props).tree()),
      ]
        .filter((e) => nameOf(e) === "WordsBy")
        .flatMap((e) => e.props.by ?? []);
    },
    pick,
    drain,
    rows: () =>
      elements(inbox.tree()).flatMap((e) => e.props["data-row-id"] ?? []),
    count: () =>
      elements(inbox.tree()).find((e) => nameOf(e) === "SheetHead")?.props
        .position,
    undoToast: () =>
      elements(inbox.tree()).find((e) => nameOf(e) === "UndoToast")?.props,
    /** Confirms or rejects the open one. Its answer waits for `land`. */
    decide: async (kind: "confirm" | "reject") => {
      if (kind === "confirm")
        void block().onConfirm({ choices: {}, urgency: null });
      else void block().onReject("Seen already");
      await drain();
    },
    land: async (id: string, answer: unknown) => {
      waiting.get(id)?.(answer);
      await drain();
    },
    /** What the server lists from now on, seen at the next count. */
    list: async (...ids: string[]) => {
      listed.clear();
      for (const id of ids) listed.add(id);
      inbox.update({ ...props, waiting: ids.length });
      await drain();
    },
    /** The open block with its own state, which lives while its key does. */
    form: () => {
      const key = shown();
      const mounted = mount(one(inbox.tree(), "ProposalBlock").type, block());
      return {
        type: (text: string) => {
          button(mounted.tree(), proposalsCopy.edit).props.onClick(pressed());
          field(mounted.tree()).props.onChange(text);
        },
        typed: () => {
          assert.equal(shown(), key, "the same proposal is open");
          mounted.update(block());
          const { typed, body } = field(mounted.tree()).props;
          return typed ?? body;
        },
      };
    },
  };
}
const field = (tree: unknown) => {
  const found = elements(tree).find((e) =>
    ["FieldControl", "CommentControl"].includes(nameOf(e)),
  );
  assert.ok(found, "a field to type in");
  return found;
};
const saved = (view: AgentProposalView) => ({
  ok: true,
  value: {
    proposal: view,
    ...(view.kind === "request_create" && {
      record: { target: "request", id: "request", code: "M-304" },
    }),
  },
});

describe("a queue of every kind (#1475)", () => {
  it("names the program under a status move's quoted title, in its row and header", async () => {
    const by = { agent_name: "Gate Watch", kind: "integration" } as const;
    const names = async (view: AgentProposalView) => {
      const q = await open("move", view);
      const said = q.programs();
      unmountAll();
      return said;
    };
    assert.deepEqual(await names(move), []);
    const record = move.record && { ...move.record, title_by: by };
    assert.deepEqual(await names({ ...move, record }), [by, by]);
  });

  it("opens the next one after each decision, and counts what is left", async () => {
    const q = await open("edit");
    assert.deepEqual(q.rows(), ["edit", "request", "move"]);
    assert.deepEqual(q.count(), { at: 1, total: 3 });
    await q.decide("confirm");
    await q.land("edit", saved(edit));
    assert.equal(q.shown(), "request");
    assert.deepEqual(q.count(), { at: 1, total: 2 });
    await q.decide("confirm");
    await q.land("request", saved(request));
    assert.equal(q.shown(), "move");
    assert.deepEqual(q.rows(), ["move"]);
    assert.deepEqual(q.count(), { at: 1, total: 1 });
  });

  it("gives a confirmed request no Undo, and leaves a comment edit's Undo its own", async () => {
    const q = await open("edit");
    await q.decide("confirm");
    await q.land("edit", saved(edit));
    const first = q.undoToast()?.text;
    assert.ok(first);
    await q.decide("confirm");
    await q.land("request", saved(request));
    assert.deepEqual(
      q.toasts.map((t) => [t.text, t.action?.label]),
      [[proposalsCopy.requestSent, proposalsCopy.openRequest]],
    );
    assert.equal(q.undoToast()?.text, first, "still the comment edit's");
    q.undoToast()?.onUndo();
    await q.drain();
    assert.deepEqual(q.undone, ["edit"]);
    assert.equal(q.shown(), "edit", "back, open again");
    assert.ok(!q.rows().includes("request"));
  });

  it("lets a rejected request be undone, and nothing else with it", async () => {
    const q = await open("request");
    await q.decide("reject");
    await q.land("request", saved(request));
    assert.equal(q.shown(), "move");
    q.undoToast()?.onUndo();
    await q.drain();
    assert.deepEqual(q.undone, ["request"]);
    assert.equal(q.shown(), "request");
    assert.deepEqual(q.rows(), ["edit", "request", "move"]);
  });

  const typedIn = async (q: Awaited<ReturnType<typeof open>>, id: string) => {
    if (q.shown() !== id) await q.pick(id);
    const form = q.form();
    form.type("Belt and bearing both run hot");
    return () =>
      assert.equal(form.typed(), "Belt and bearing both run hot", id);
  };

  it("keeps what is typed in a request while a comment edit is saved or runs out of time", async () => {
    const q = await open("edit");
    await q.decide("confirm");
    await q.land("edit", saved(edit));
    const kept = await typedIn(q, "request");
    kept();
    await q.list("request", "move");
    kept();
    assert.deepEqual(q.rows(), ["request", "move"]);
    assert.deepEqual(q.count(), { at: 1, total: 2 });
    unmountAll();

    const late = await open("edit");
    await late.decide("confirm");
    await late.land("edit", {
      ok: false,
      error: {
        error: "comment_edit_window",
        proposal: {
          ...edit,
          state: "closed",
          closed_as: "comment_edit_window",
        },
      },
    });
    assert.equal(late.shown(), "edit", "it says why it closed");
    assert.equal(late.undoToast(), undefined);
    const stays = await typedIn(late, "request");
    await late.list("request", "move");
    stays();
    assert.deepEqual(late.rows(), ["request", "move"]);
  });

  it("keeps it while a status move is saved, refused or goes stale", async () => {
    const stale = {
      ...move,
      rows: [
        {
          ...row("status", "in_progress"),
          changed_since: { by_name: "Ann Sample", at: move.created_at },
        },
      ],
    };
    for (const answer of [
      saved(move),
      { ok: false, error: { error: "role_refused" } },
      { ok: false, error: { error: "proposal_changed", proposal: stale } },
    ]) {
      const q = await open("move");
      await q.decide("confirm");
      await q.land("move", answer);
      const kept = await typedIn(q, "request");
      await q.list("edit", "request");
      kept();
      assert.deepEqual(q.rows(), ["edit", "request"]);
      assert.deepEqual(q.count(), { at: 2, total: 2 });
      unmountAll();
    }
  });

  it("leaves an open comment edit and status move alone when a request is sent", async () => {
    for (const other of ["edit", "move"]) {
      const q = await open("request");
      await q.decide("confirm");
      await q.pick(other);
      await q.land("request", saved(request));
      assert.equal(q.shown(), other);
      assert.deepEqual(q.rows(), ["edit", "move"]);
      assert.equal(q.undoToast(), undefined);
      unmountAll();
    }
    // Sent by someone else while words are typed here.
    const q = await open("comment");
    const kept = await typedIn(q, "comment");
    await q.list("edit", "move", "comment");
    kept();
    assert.deepEqual(q.rows(), ["edit", "move", "comment"]);
  });
});
