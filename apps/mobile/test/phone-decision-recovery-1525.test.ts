import assert from "node:assert/strict";
import { beforeEach, describe, it, mock } from "node:test";
import {
  type AgentProposalView,
  type ProposalTarget,
  parseAgentProposalView,
  UNDO_MS,
} from "@hum/session";
import { prepareUndoReveal } from "../src/work-orders/undo-visibility.ts";
import { NOW } from "./inbox-1352.ts";
import {
  button,
  fieldNamed,
  pressable,
  screen,
  tap,
  write,
} from "./inbox-screen.ts";
import { change, proposalPage } from "./proposals-1352.ts";
import { frame } from "./yoga-style.ts";

// A choice whose answer was lost (#1525), on the shipped page with its shipped
// reads. Hum's list leaves out a proposal once it is decided, so the page must
// find out what became of it without the list.

const at = (ms: number) => new Date(NOW + ms).toISOString();
const row = (
  field: AgentProposalView["rows"][number]["field"],
  now: string | number | null,
  proposed: string | number,
): AgentProposalView["rows"][number] => ({
  field,
  base: now === null ? null : { value: now, names: [] },
  now: now === null ? null : { value: now, names: [] },
  proposed: { value: proposed, names: [] },
  changed_since: null,
  saved: null,
  outcome: null,
});
const on = (target: ProposalTarget, code: string) => ({
  id: `${target}-1`,
  code,
  title: "Capper 3",
  status: "in_service" as const,
  target,
});
const comment = {
  mentions: [],
  now_mentions: null,
  tells: [],
  confirm_until: null,
};

/** One of each kind that waits on a record's own page. */
const kinds: Record<string, [ProposalTarget, Partial<AgentProposalView>]> = {
  change: ["work_order", {}],
  priority: ["work_order", { rows: [row("priority", 4, 2)] }],
  asset_change: [
    "asset",
    {
      record: on("asset", "AST-0304"),
      rows: [row("make", "Old", "New")],
    },
  ],
  location_change: [
    "location",
    { record: on("location", "L-3"), rows: [row("name", "Line 3", "Line 4")] },
  ],
  triage: [
    "request",
    {
      record: { ...on("request", "REQ-7"), status: "sent" },
      rows: [row("decision", null, "decline")],
    },
  ],
  meter_reading: [
    "asset",
    {
      record: on("asset", "AST-0304"),
      rows: [
        row("meter_id", null, "m-1"),
        row("value", null, 1020),
        row("recorded_at", null, at(-60_000)),
      ],
      reading: {
        meter: {
          id: "m-1",
          name: "Run hours",
          kind: "hours",
          unit: "hr",
          flag_multiple: 10,
          recent_confirmed: [],
        },
        last: null,
        changed: false,
      },
    },
  ],
  comment: [
    "work_order",
    { rows: [row("comment", null, "It weeps")], comment },
  ],
  comment_edit: [
    "work_order",
    {
      rows: [row("comment", "It weeps", "It weeps again")],
      comment: { ...comment, now_mentions: [], confirm_until: at(12 * 60_000) },
    },
  ],
  status_move: [
    "work_order",
    {
      rows: [row("status", "scheduled", "in_progress")],
      move: {
        targets: ["in_progress"],
        reasons: [],
        blocked: null,
        returned: null,
      },
    },
  ],
};
const made = (kind: string, over: Partial<AgentProposalView> = {}) =>
  change({
    ...kinds[kind]?.[1],
    kind: kind as AgentProposalView["kind"],
    sources: [],
    ...over,
  });
const ended = (
  view: AgentProposalView,
  over: Partial<AgentProposalView> = {},
): AgentProposalView => ({
  ...view,
  state: "confirmed",
  final: true,
  may_decide: false,
  decided: { by_name: "Priya Nair", at: at(0) },
  ...over,
});
const undoing = (view: AgentProposalView) =>
  ended(view, {
    final: false,
    undo_until: new Date(Date.now() + UNDO_MS).toISOString(),
  });

const granted = (view: AgentProposalView) => ({
  ...undoing(view),
  undo_until: at(11_000),
  undo_remaining_ms: 11_000,
});

type Answer = { kind: string; value?: unknown; error?: unknown };
const lost: Answer = { kind: "unreachable" };
const ok = (proposal: AgentProposalView): Answer => ({
  kind: "ok",
  value: { proposal },
});
const refused = (error: string, more: object = {}): Answer => ({
  kind: "refused",
  error: { error, ...more },
});
const CONFIRMED = "Priya Nair confirmed this at 14:30.";
const UNSURE = /can’t tell if your choice/;

/** A signed-in person's calls to Hum: each waits until it is answered, but the lists. */
function session(lists: Record<string, AgentProposalView[] | "refused">) {
  const waits: { call: string; id: string; give: (a: Answer) => void }[] = [];
  const ask = (call: string) => (id: string) =>
    new Promise<Answer>((give) => {
      waits.push({ call, id, give });
    });
  const calls: string[] = [];
  const later = (call: string) => {
    const wait = ask(call);
    return (id: string) => {
      calls.push(call);
      return wait(id);
    };
  };
  const marks = async () => ({
    kind: "ok",
    value: { confirmed: [], granted: [] },
  });
  return {
    lists,
    calls,
    asked: () => calls.filter((c) => c === "detail").length,
    api: {
      onRecord: async (target: ProposalTarget, id: string) => {
        const list = lists[`${target}:${id}`] ?? [];
        return list === "refused"
          ? refused("not_found")
          : { kind: "ok", value: { proposals: list } };
      },
      agentFields: marks,
      recordMarks: marks,
      detail: later("detail"),
      confirm: later("confirm"),
      reject: later("reject"),
      undo: later("undo"),
    },
    waiting: (call: string) => waits.some((w) => w.call === call),
    /** Answers the oldest such call still waiting. */
    answer: (call: string, answer: Answer) => {
      const k = waits.findIndex((w) => w.call === call);
      assert.ok(k >= 0, `nothing waits for ${call}`);
      waits.splice(k, 1)[0]?.give(answer);
    },
  };
}

function open(
  hum: ReturnType<typeof session>,
  target: ProposalTarget = "work_order",
  id = "wo-1",
  sheet?: { platform: "ios" | "android"; props: object },
) {
  let synced = 1;
  const proposals = {
    api: hum.api,
    online: true,
    offlineSince: synced as number | null,
    sync: () => syncs.push("sync"),
    decided: () => {},
    undone: () => {},
  };
  const syncs: string[] = [];
  const props = {
    target,
    id,
    version: 1,
    code: "WO-1042",
    covered: false,
    proposals,
    ...sheet?.props,
  };
  const page = proposalPage(
    "../test/record-proposals-page.tsx",
    "RecordProposalsPage",
    {},
    props,
    sheet?.platform,
    sheet ? 402 : 390,
  );
  const show = async () => {
    page.show();
    await page.settle();
    page.show();
    await page.settle();
    const drawn = page.show();
    return drawn.parts.length ? screen(drawn) : [];
  };
  return {
    ...page,
    drawn: page.show,
    syncs,
    props,
    show,
    online: (now: boolean) => {
      proposals.online = now;
    },
    synced: () => {
      synced += 1;
      proposals.offlineSince = synced;
    },
  };
}
const has = (shown: string[], line: string) =>
  assert.ok(shown.includes(line), shown.join(" | "));
const never = (shown: string[], words: RegExp) =>
  assert.ok(!shown.some((line) => words.test(line)), shown.join(" | "));
const unsure = (shown: string[]) =>
  assert.equal(shown.filter((line) => UNSURE.test(line)).length, 1);

const HERE = "work_order:wo-1";
describe("a choice whose answer was lost", () => {
  beforeEach(() => {
    mock.timers.reset();
    mock.timers.enable({ apis: ["Date", "setTimeout"], now: new Date(NOW) });
  });
  /** A 402 × 874 sheet with 144 points outside the scroll view and a pinned bar. */
  const sheet = async (
    kind = "comment",
    platform: "ios" | "android" = "ios",
  ) => {
    const view = made(kind);
    const hum = session({ [HERE]: [made("change", { id: "first" }), view] });
    const content = { current: null };
    const viewport = {
      offset: 0,
      height: 874 - 144,
      clear: 88,
      interaction: 0,
    };
    const scrolls: number[] = [];
    const frames: (() => void)[] = [];
    const scroll = {
      current: {
        getInnerViewRef: () => content.current,
        scrollTo: ({ y, animated }: { y: number; animated: boolean }) => {
          assert.equal(animated, false);
          viewport.offset = y;
          scrolls.push(y);
        },
      },
    };
    const page = open(hum, "work_order", "wo-1", {
      platform,
      props: {
        toast: undefined,
        content,
        prepareUndo: () =>
          prepareUndoReveal(scroll, viewport, true, (run) => frames.push(run)),
      },
    });
    await page.show();
    const confirm = pressable(page.drawn())
      .filter((p) => p.props.label === "Confirm")
      .at(-1);
    assert.ok(confirm);
    viewport.offset = frame(confirm.node).y - 12;
    tap(confirm);
    const layout = () => {
      for (const run of frames.splice(0)) run();
    };
    return { view, hum, page, viewport, scrolls, layout };
  };

  for (const platform of ["ios", "android"] as const)
    for (const kind of ["comment", "comment_edit"])
      it(`reveals the second ${kind}'s Undo after layout on ${platform}`, async () => {
        const { view, hum, page, viewport, scrolls, layout } = await sheet(
          kind,
          platform,
        );
        hum.answer("confirm", ok(undoing(view)));
        await page.show();
        const undo = frame(button(page.drawn(), "Undo").node);
        assert.ok(undo.y + undo.height < viewport.offset);
        layout();
        assert.ok(undo.y >= viewport.offset);
        assert.ok(
          undo.y + undo.height <=
            viewport.offset + viewport.height - viewport.clear,
        );
        assert.equal(scrolls.length, 1);
        const before = viewport.offset;
        await page.show();
        layout();
        assert.equal(viewport.offset, before);
        assert.equal(scrolls.length, 1);
        page.press("Undo");
        assert.deepEqual(hum.calls, ["confirm", "undo"]);
        hum.answer("undo", ok(view));
        never(await page.show(), /^\[Undo/);
      });

  for (const platform of ["ios", "android"] as const) {
    for (const when of ["ahead", "jump", "sync"]) {
      it(`keeps the server grant through ${when} on ${platform}`, async () => {
        if (when === "ahead") mock.timers.setTime(NOW + 60_000);
        const { view, hum, page, layout, scrolls } = await sheet(
          "comment",
          platform,
        );
        const grant = granted(view);
        if (when === "sync") {
          hum.lists[HERE] = [grant];
          page.synced();
          await page.show();
        }
        hum.answer("confirm", ok(grant));
        has(await page.show(), "[Undo]");
        if (when === "jump") mock.timers.setTime(NOW + 60_000);
        has(await page.show(), "[Undo]");
        layout();
        assert.equal(scrolls.length, 1);
        page.press("Undo");
        assert.deepEqual(hum.calls, ["confirm", "undo"]);
      });
    }

    for (const delayed of [false, true]) {
      it(`reveals another same-size grant with delayed Undo=${delayed} on ${platform}`, async () => {
        const { view, hum, page, viewport, layout, scrolls } = await sheet(
          "comment",
          platform,
        );
        hum.answer("confirm", ok(granted(view)));
        has(await page.show(), "[Undo]");
        layout();
        page.press("Undo");
        if (!delayed) hum.answer("undo", ok(view));
        page.synced();
        await page.show();
        const confirm = pressable(page.drawn())
          .filter((p) => p.props.label === "Confirm")
          .at(-1);
        assert.ok(confirm);
        viewport.offset = frame(confirm.node).y - 12;
        tap(confirm);
        hum.answer("confirm", ok(granted(view)));
        has(await page.show(), "[Undo]");
        if (delayed) hum.answer("undo", ok(view));
        has(await page.show(), "[Undo]");
        layout();
        assert.equal(scrolls.length, 2);
      });
    }
  }

  for (const platform of ["ios", "android"] as const)
    for (const outbound of [12_000, 0, 2_000]) {
      it(`checks the 11s grant after 12s with ${outbound}ms outbound on ${platform}`, async (t) => {
        let elapsed = 0;
        t.mock.method(performance, "now", () => elapsed);
        const { view, hum, page, layout, scrolls } = await sheet(
          "comment",
          platform,
        );
        const grant = granted(view);
        const serverNow = () => elapsed - outbound;
        elapsed = 12_000;
        mock.timers.setTime(NOW + elapsed);
        hum.answer("confirm", ok(grant));
        await page.show();
        // Detail finalizes due proposals before reading. Its snapshot can
        // itself spend two seconds in transit before the phone sees it.
        const snapshot =
          serverNow() >= 11_000
            ? ended(view)
            : { ...grant, undo_remaining_ms: 11_000 - serverNow() };
        elapsed += 2_000;
        mock.timers.setTime(NOW + elapsed);
        never(await page.show(), /^\[Undo/);
        hum.answer("detail", ok(snapshot));
        const shown = await page.show();
        layout();
        assert.equal(hum.calls.filter((call) => call === "confirm").length, 1);
        if (serverNow() < 11_000) {
          has(shown, "[Undo]");
          assert.equal(scrolls.length, 1);
          page.press("Undo");
          assert.equal(hum.calls.at(-1), "undo");
        } else {
          never(shown, /^\[Undo/);
          assert.deepEqual(scrolls, []);
        }
      });
    }

  for (const why of [
    "lost",
    "timeout",
    "legacy",
    "later",
    "record",
    "session",
    "refused",
    "due",
  ]) {
    it(`does not reveal a grant after a ${why} detail check`, async (t) => {
      let elapsed = 0;
      t.mock.method(performance, "now", () => elapsed);
      const { view, hum, page, layout, scrolls } = await sheet();
      const grant = granted(view);
      elapsed = 12_000;
      hum.answer("confirm", ok(grant));
      never(await page.show(), /^\[Undo/);
      if (why === "record") page.props.id = "wo-2";
      if (why === "session")
        page.props.proposals.api = session({ [HERE]: [] }).api;
      if (why === "timeout") mock.timers.tick(11_000);
      if (why === "refused") {
        hum.lists[HERE] = "refused";
        page.synced();
      }
      await page.show();
      const fresh = { ...grant };
      if (why === "later") fresh.decided = { by_name: "Priya Nair", at: at(1) };
      if (why === "due") fresh.undo_remaining_ms = 0;
      hum.answer(
        "detail",
        why === "lost"
          ? lost
          : ok(
              why === "legacy"
                ? { ...undoing(view), undo_until: at(11_000) }
                : fresh,
            ),
      );
      never(await page.show(), /^\[Undo/);
      layout();
      assert.deepEqual(scrolls, []);
      assert.deepEqual(hum.calls, ["confirm", "detail"]);
    });
  }

  it("never renews a checked grant from a matching sync", async (t) => {
    let elapsed = 0;
    t.mock.method(performance, "now", () => elapsed);
    const { view, hum, page } = await sheet();
    const grant = granted(view);
    elapsed = 12_000;
    hum.answer("confirm", ok(grant));
    await page.show();
    elapsed += 500;
    hum.answer("detail", ok({ ...grant, undo_remaining_ms: 1500 }));
    has(await page.show(), "[Undo]");
    elapsed += 999;
    hum.lists[HERE] = [grant];
    page.synced();
    has(await page.show(), "[Undo]");
    elapsed++;
    never(await page.show(), /^\[Undo/);
    assert.deepEqual(hum.calls, ["confirm", "detail"]);
  });

  it("charges response delay against the server grant even with a slow phone clock", async (t) => {
    let elapsed = 0;
    t.mock.method(performance, "now", () => elapsed);
    mock.timers.setTime(NOW - 60_000);
    const { view, hum, page, layout, scrolls } = await sheet();
    elapsed = UNDO_MS;
    hum.answer("confirm", ok({ ...undoing(view), undo_until: at(UNDO_MS) }));
    never(await page.show(), /^\[Undo/);
    layout();
    assert.deepEqual(scrolls, []);
  });

  it("ignores a press queued past the grant even before the timer runs", async (t) => {
    let elapsed = 0;
    t.mock.method(performance, "now", () => elapsed);
    const { view, hum, page } = await sheet();
    hum.answer("confirm", ok(undoing(view)));
    has(await page.show(), "[Undo]");
    const undo = button(page.drawn(), "Undo");
    elapsed = UNDO_MS;
    tap(undo);
    assert.deepEqual(hum.calls, ["confirm"]);
    never(await page.show(), /^\[Undo/);
  });

  it("leaves visible Undo alone and respects a touch before the frame", async () => {
    for (const touched of [false, true]) {
      const { view, hum, page, viewport, scrolls, layout } = await sheet();
      hum.answer("confirm", ok(undoing(view)));
      await page.show();
      if (touched) viewport.interaction++;
      else viewport.offset = frame(button(page.drawn(), "Undo").node).y - 100;
      layout();
      assert.deepEqual(scrolls, []);
    }
  });

  it("never scrolls for a lost, stale, wrong or expired answer or a later read", async () => {
    for (const why of ["lost", "stale", "wrong", "expired", "left"]) {
      const { view, hum, page, scrolls, layout } = await sheet();
      if (why === "left") page.props.id = "wo-2";
      await page.show();
      hum.answer(
        "confirm",
        why === "lost"
          ? lost
          : why === "stale"
            ? refused("proposal_changed", { proposal: view })
            : ok({
                ...undoing(view),
                ...(why === "wrong" ? { id: "first" } : {}),
                ...(why === "expired" ? { undo_until: at(-1) } : {}),
              }),
      );
      never(await page.show(), /^\[Undo/);
      if (why === "lost") {
        page.synced();
        await page.show();
        hum.answer("detail", ok(undoing(view)));
        never(await page.show(), /^\[Undo/);
      }
      layout();
      assert.deepEqual(scrolls, [], why);
    }
  });

  it("leaves a newer card in place when an old success arrives after Undo", async () => {
    const { view, hum, page, scrolls, layout } = await sheet();
    hum.lists[HERE] = [
      { ...view, comment: { ...comment, decision_version: 2 } },
    ];
    page.synced();
    await page.show();
    hum.answer(
      "confirm",
      ok({ ...undoing(view), comment: { ...comment, decision_version: 1 } }),
    );
    const shown = await page.show();
    has(shown, "[Confirm]");
    never(shown, /^\[Undo/);
    layout();
    assert.deepEqual(scrolls, []);
  });

  it("doesn't follow a dismissed bar, a different session or a covered page", async () => {
    for (const why of ["dismiss", "session", "cover"]) {
      const { view, hum, page, scrolls, layout } = await sheet();
      hum.answer("confirm", ok(undoing(view)));
      has(await page.show(), "[Undo]");
      if (why === "dismiss") page.press("Dismiss");
      if (why === "session")
        page.props.proposals.api = session({ [HERE]: [] }).api;
      if (why === "cover") page.props.covered = true;
      never(await page.show(), /^\[Undo/);
      layout();
      assert.deepEqual(scrolls, []);
    }
  });

  it("uses only the remaining Undo time even if layout comes late", async (t) => {
    t.mock.method(performance, "now", () => Date.now() - NOW);
    for (const ms of [1500, UNDO_MS + 1000]) {
      const { view, hum, page, scrolls, layout } = await sheet();
      hum.answer(
        "confirm",
        ok({
          ...undoing(view),
          undo_until: new Date(Date.now() + ms).toISOString(),
        }),
      );
      await page.show();
      mock.timers.tick(Math.min(ms, UNDO_MS) - 1);
      has(await page.show(), "[Undo]");
      mock.timers.tick(1);
      layout();
      never(await page.show(), /^\[Undo/);
      assert.deepEqual(scrolls, []);
    }
  });

  /** Confirm, whose answer is lost once a sync's list has left the proposal out. */
  const loses = async (view = made("change")) => {
    const hum = session({ [HERE]: [view] });
    const page = open(hum);
    await page.show();
    page.press("Confirm");
    hum.lists[HERE] = [];
    page.synced();
    never(await page.show(), /^\[Confirm/);
    hum.answer("confirm", lost);
    unsure(await page.show());
    return { hum, page, view };
  };

  for (const [kind, [target]] of Object.entries(kinds))
    it(`shows who confirmed a ${kind} after its list dropped it`, async () => {
      const view = made(kind);
      assert.equal(
        parseAgentProposalView(JSON.parse(JSON.stringify(view))).kind,
        kind,
      );
      const where = `${target}:r-1`;
      const hum = session({ [where]: [view] });
      const page = open(hum, target, "r-1");
      await page.show();
      page.press("Confirm");
      hum.lists[where] = [];
      page.synced();
      await page.show();
      hum.answer("confirm", lost);
      unsure(await page.show());
      page.online(false);
      unsure(await page.show());
      page.online(true);
      page.synced();
      await page.show();
      assert.equal(hum.asked(), 1);
      hum.answer("detail", ok(ended(view)));
      const shown = await page.show();
      has(shown, CONFIRMED);
      never(shown, UNSURE);
      never(shown, /^\[(Undo|Confirm|Reject)/);
      // The record and the sync land in either order, and neither takes it away.
      for (const move of [() => (page.props.version += 1), page.synced]) {
        move();
        has(await page.show(), CONFIRMED);
      }
      assert.equal(hum.asked(), 1);
      assert.deepEqual(
        hum.calls.filter((c) => c !== "detail"),
        ["confirm"],
      );
    });

  it("says so for a lost Reject too, sent once for a double press", async () => {
    const view = made("change");
    const hum = session({ [HERE]: [view] });
    const page = open(hum);
    await page.show();
    page.press("Reject");
    write(
      fieldNamed(
        page.drawn(),
        "Reason, required, Plant Copilot gets this back",
      ),
      "Wrong pump",
    );
    const send = pressable(page.drawn())
      .filter((p) => p.props.label === "Reject")
      .at(-1);
    assert.ok(send);
    tap(send);
    tap(send);
    hum.lists[HERE] = [];
    page.synced();
    await page.show();
    hum.answer("reject", lost);
    unsure(await page.show());
    page.synced();
    await page.show();
    hum.answer("detail", ok(ended(view, { state: "rejected" })));
    has(await page.show(), "Priya Nair rejected this at 14:30.");
    assert.deepEqual(hum.calls, ["reject", "detail"]);
  });

  it("keeps saying it can't tell while reads fail, and asks again at the next sync", async () => {
    const { hum, page, view } = await loses();
    page.synced();
    await page.show();
    hum.answer("detail", lost);
    unsure(await page.show());
    assert.equal(hum.asked(), 1, "no loop while Hum is out of reach");
    page.synced();
    await page.show();
    assert.equal(hum.asked(), 2);
    // Two more syncs ask nothing while that read is out; once it fails, it is asked again.
    page.synced();
    await page.show();
    page.synced();
    await page.show();
    assert.equal(hum.asked(), 2);
    hum.answer("detail", lost);
    unsure(await page.show());
    assert.equal(hum.asked(), 3);
    hum.answer("detail", ok(ended(view)));
    has(await page.show(), CONFIRMED);
  });

  it("asks again after a reconnect, and ignores the read left on the dropped line", async () => {
    const { hum, page, view } = await loses();
    page.synced();
    await page.show();
    page.online(false);
    await page.show();
    page.online(true);
    await page.show();
    assert.equal(hum.asked(), 2);
    // The old line's answer, from before the decision, comes in first.
    hum.answer("detail", ok(view));
    unsure(await page.show());
    hum.answer("detail", ok(ended(view)));
    has(await page.show(), CONFIRMED);
    assert.equal(hum.asked(), 2);
  });

  it("offers no old Undo, and follows Hum until the decision is final", async () => {
    for (const [last, line] of [
      [(v: AgentProposalView) => ended(v), CONFIRMED],
      [
        (v: AgentProposalView) => ({ ...v, returned_as: "not_saved" as const }),
        "[Confirm]",
      ],
    ] as const) {
      const { hum, page, view } = await loses(made("status_move"));
      page.synced();
      await page.show();
      hum.answer("detail", ok(undoing(view)));
      let shown = await page.show();
      has(shown, CONFIRMED);
      never(shown, /^\[Undo/);
      const before = page.syncs.length;
      mock.timers.tick(UNDO_MS + 1000);
      assert.equal(page.syncs.length, before + 1, "it asks once Undo closed");
      const now = last(view);
      if (now.state === "waiting") hum.lists[HERE] = [now];
      page.synced();
      await page.show();
      assert.equal(hum.asked(), 2);
      hum.answer("detail", ok(now));
      shown = await page.show();
      has(shown, line);
      page.synced();
      await page.show();
      assert.equal(hum.asked(), 2);
      mock.timers.reset();
      mock.timers.enable({ apis: ["Date", "setTimeout"], now: new Date(NOW) });
    }
  });

  it("brings the block back when Hum still waits on it", async () => {
    const { hum, page, view } = await loses();
    hum.lists[HERE] = [];
    page.synced();
    await page.show();
    hum.lists[HERE] = [view];
    hum.answer("detail", ok(view));
    const shown = await page.show();
    has(shown, "[Confirm]");
    never(shown, UNSURE);
  });

  it("keeps who decided when a second Confirm finds the first was saved", async () => {
    const view = made("change");
    const hum = session({ [HERE]: [view] });
    const page = open(hum);
    await page.show();
    page.press("Confirm");
    hum.answer("confirm", lost);
    unsure(await page.show());
    page.press("Confirm");
    hum.lists[HERE] = [];
    const { state, decided } = ended(view);
    hum.answer("confirm", refused("already_decided", { state, decided }));
    const shown = await page.show();
    has(shown, CONFIRMED);
    never(shown, UNSURE);
  });

  it("keeps a record's lost choice and its late answers off another record", async () => {
    const view = made("change");
    const other = { ...made("change"), id: "p-2" };
    const hum = session({ [HERE]: [view], "work_order:wo-2": [other] });
    const page = open(hum);
    await page.show();
    page.press("Confirm");
    // The same name on both, as two places can have.
    page.props.id = "wo-2";
    await page.show();
    hum.lists[HERE] = [];
    hum.answer("confirm", lost);
    let shown = await page.show();
    never(shown, UNSURE);
    has(shown, "[Confirm]");
    assert.equal(page.told.length, 1, "said once, by its record's name");
    page.synced();
    await page.show();
    assert.equal(hum.asked(), 0);
    page.props.id = "wo-1";
    unsure(await page.show());
    assert.equal(hum.asked(), 1);
    // Its answer comes once the person is on the other record again.
    page.props.id = "wo-2";
    await page.show();
    hum.answer("detail", ok(ended(view)));
    shown = await page.show();
    never(shown, /Priya Nair/);
    has(shown, "[Confirm]");
    page.props.id = "wo-1";
    unsure(await page.show());
    hum.answer("detail", ok(ended(view)));
    has(await page.show(), CONFIRMED);
  });

  it("finds out once the blocks are back, when another tab covered them", async () => {
    const view = made("change");
    const hum = session({ [HERE]: [view] });
    const page = open(hum);
    await page.show();
    page.press("Confirm");
    page.props.covered = true;
    await page.show();
    hum.lists[HERE] = [];
    hum.answer("confirm", lost);
    page.synced();
    await page.show();
    assert.equal(page.told.length, 1);
    page.props.covered = false;
    unsure(await page.show());
    assert.equal(hum.asked(), 1);
    hum.answer("detail", ok(ended(view)));
    has(await page.show(), CONFIRMED);
  });

  it("tells the next session nothing of the last one's choice", async () => {
    for (const late of ["confirm", "detail"] as const) {
      const view = made("change");
      const hum = session({ [HERE]: [view] });
      const page = open(hum);
      await page.show();
      page.press("Confirm");
      if (late === "detail") {
        hum.answer("confirm", lost);
        await page.show();
        page.synced();
        await page.show();
      }
      const next = session({ [HERE]: [] });
      page.props.proposals.api = next.api;
      assert.deepEqual(await page.show(), []);
      const { state, decided } = ended(view, {
        decided: { by_name: "Marco Sample", at: at(0) },
      });
      hum.answer(
        late,
        late === "detail"
          ? ok(ended(view))
          : refused("already_decided", { state, decided }),
      );
      page.synced();
      assert.deepEqual(await page.show(), []);
      assert.deepEqual(page.told, []);
      assert.equal(next.asked(), 0);
    }
  });

  it("shows no name once this person can't read the record's proposals", async () => {
    // Before the answer, and after it.
    for (const early of [true, false]) {
      const { hum, page, view } = await loses();
      page.synced();
      await page.show();
      if (early) {
        hum.answer("detail", ok(ended(view, { final: true })));
        has(await page.show(), CONFIRMED);
      }
      hum.lists[HERE] = "refused";
      page.synced();
      never(await page.show(), /Priya Nair/);
      if (!early) {
        hum.answer("detail", ok(ended(view)));
        never(await page.show(), /Priya Nair/);
      }
    }
  });

  it("keeps an acknowledged Undo through the next sync", async () => {
    const view = made("change");
    const hum = session({ [HERE]: [view] });
    const page = open(hum);
    await page.show();
    page.press("Confirm");
    hum.answer("confirm", ok(undoing(view)));
    has(await page.show(), CONFIRMED);
    page.told[0]?.action?.onPress();
    hum.answer("undo", ok(view));
    page.synced();
    const shown = await page.show();
    assert.ok(button(page.drawn(), "Confirm"));
    never(shown, /Priya Nair/);
    assert.deepEqual(hum.calls, ["confirm", "undo"]);
  });

  // "Still waiting" says only that Hum hadn't got the first choice yet: it can land after.
  /** Confirm, whose answer is lost, then a read that says it still waits. */
  const waits = async (view = made("change")) => {
    const hum = session({ [HERE]: [view] });
    const page = open(hum);
    await page.show();
    page.press("Confirm");
    hum.answer("confirm", lost);
    unsure(await page.show());
    page.synced();
    await page.show();
    hum.answer("detail", ok(view));
    const shown = await page.show();
    has(shown, "[Confirm]");
    never(shown, UNSURE);
    return { hum, page, view };
  };

  for (const [kind, [target]] of Object.entries(kinds))
    it(`shows who confirmed a ${kind} that landed after Hum said it waits`, async () => {
      const view = made(kind);
      const where = `${target}:r-1`;
      const hum = session({ [where]: [view] });
      const page = open(hum, target, "r-1");
      await page.show();
      page.press("Confirm");
      hum.answer("confirm", lost);
      unsure(await page.show());
      page.synced();
      await page.show();
      hum.answer("detail", ok(view));
      // It can be decided still, and costs no more reads while Hum lists it.
      for (let k = 0; k < 3; k += 1) {
        page.synced();
        const shown = await page.show();
        has(shown, "[Confirm]");
        never(shown, UNSURE);
      }
      assert.equal(hum.asked(), 1);
      hum.lists[where] = [];
      page.synced();
      unsure(await page.show());
      assert.equal(hum.asked(), 2);
      hum.answer("detail", ok(ended(view)));
      for (let k = 0; k < 2; k += 1) {
        const shown = await page.show();
        has(shown, CONFIRMED);
        never(shown, UNSURE);
        never(shown, /^\[(Undo|Confirm|Reject)/);
        page.synced();
      }
      assert.deepEqual(hum.calls, ["confirm", "detail", "detail"]);
    });

  it("asks at most twice a sync when Hum's list and its answer disagree", async () => {
    const { hum, page, view } = await waits();
    hum.lists[HERE] = [];
    for (const asked of [2, 4, 6]) {
      page.synced();
      await page.show();
      for (let k = 0; k < 4 && hum.waiting("detail"); k += 1) {
        hum.answer("detail", ok(view));
        await page.show();
      }
      unsure(await page.show());
      assert.ok(hum.asked() <= asked, `${hum.asked()} reads`);
    }
  });

  it("shows who decided when a retry's answer finds its block gone", async () => {
    const view = made("change");
    const { state, decided } = ended(view);
    for (const [answer, line] of [
      [refused("already_decided", { state, decided }), CONFIRMED],
      [
        refused("work_order_locked", {
          proposal: {
            ...view,
            state: "closed",
            closed_as: "closed",
            final: true,
          },
        }),
        null,
      ],
    ] as const) {
      const { hum, page } = await waits();
      page.press("Confirm");
      await page.show();
      hum.lists[HERE] = [];
      page.synced();
      await page.show();
      hum.answer("confirm", answer);
      for (let k = 0; k < 2; k += 1) {
        const shown = await page.show();
        if (line) has(shown, line);
        assert.ok(shown.some((words) => words.includes("Plant Copilot")));
        never(shown, UNSURE);
        never(shown, /^\[(Undo|Confirm|Reject)/);
      }
      assert.ok(!page.told.some((t) => /didn’t save/.test(t.text)));
      assert.equal(hum.calls.filter((c) => c === "confirm").length, 2);
    }
  });

  it("still follows the first choice when Hum refuses the retry for another reason", async () => {
    // With its block gone before the refusal, and after it.
    for (const early of [true, false]) {
      const { hum, page, view } = await waits();
      page.press("Confirm");
      await page.show();
      const drop = async () => {
        hum.lists[HERE] = [];
        page.synced();
        await page.show();
      };
      if (early) await drop();
      hum.answer("confirm", refused("mention_refused"));
      await page.show();
      if (!early) await drop();
      unsure(await page.show());
      assert.equal(hum.asked(), 2);
      assert.deepEqual(page.told, []);
      hum.answer("detail", ok(ended(view)));
      has(await page.show(), CONFIRMED);
    }
  });

  it("claims no result of a retry answered on another record, and finds out on return", async () => {
    const { hum, page, view } = await waits();
    page.press("Confirm");
    hum.lists[HERE] = [];
    page.props.id = "wo-2";
    await page.show();
    const { state, decided } = ended(view);
    hum.answer("confirm", refused("already_decided", { state, decided }));
    never(await page.show(), /Priya Nair/);
    assert.equal(page.told.length, 1);
    assert.match(page.told[0]?.text ?? "", UNSURE);
    assert.equal(hum.asked(), 1);
    page.props.id = "wo-1";
    unsure(await page.show());
    assert.equal(hum.asked(), 2);
    hum.answer("detail", ok(ended(view)));
    has(await page.show(), CONFIRMED);
  });

  it("follows no waiting choice for another record, session or a person who lost access", async () => {
    const { hum, page } = await waits();
    page.props.id = "wo-2";
    page.synced();
    never(await page.show(), UNSURE);
    assert.equal(hum.asked(), 1);
    page.props.id = "wo-1";
    hum.lists[HERE] = "refused";
    page.synced();
    never(await page.show(), /Priya Nair|can’t tell/);
    assert.equal(hum.asked(), 1);
    const next = session({ [HERE]: [] });
    page.props.proposals.api = next.api;
    assert.deepEqual(await page.show(), []);
    page.synced();
    assert.deepEqual(await page.show(), []);
    assert.equal(next.asked(), 0);
  });

  it("offers no old Undo for a choice that landed late, and lets a retry be undone", async () => {
    const late = await waits(made("status_move"));
    late.hum.lists[HERE] = [];
    late.page.synced();
    await late.page.show();
    late.hum.answer("detail", ok(undoing(late.view)));
    const shown = await late.page.show();
    has(shown, CONFIRMED);
    never(shown, /^\[Undo/);
    assert.deepEqual(late.page.told, []);

    const { hum, page, view } = await waits();
    page.press("Confirm");
    hum.answer("confirm", ok(undoing(view)));
    has(await page.show(), CONFIRMED);
    page.told[0]?.action?.onPress();
    hum.answer("undo", ok(view));
    page.synced();
    has(await page.show(), "[Confirm]");
    assert.deepEqual(hum.calls, ["confirm", "detail", "confirm", "undo"]);
  });
});
