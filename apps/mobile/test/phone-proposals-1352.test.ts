import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import type { AgentProposalView } from "@hum/session";
import { humTheme } from "@hum/tokens";
import { lateLine, undoLine } from "../src/agent-proposals/model.ts";
import { type Look, platforms, schemes, stage, styleOf } from "./draw-part.ts";
import { NOW } from "./inbox-1352.ts";
import {
  all,
  around,
  button,
  fieldNamed,
  has,
  inside,
  isTarget,
  looks,
  paint,
  press,
  pressable,
  readable,
  said,
  screen,
  set,
  tap,
  texts,
  typeName,
  words,
  write,
} from "./inbox-screen.ts";
import {
  block,
  change,
  create,
  files,
  proposalPage,
  queue,
  queueRow,
  stale,
  stands,
  withLost,
} from "./proposals-1352.ts";
import type { Drawn } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// An outside agent's proposal on the phone (#1352), drawn from its shipped
// source: the words and buttons it had, in the order they were in, now as
// cards and three outlined buttons.

mock.timers.enable({ apis: ["Date", "setTimeout"], now: new Date(NOW) });

const proposal = (
  view: AgentProposalView,
  over: Record<string, unknown> = {},
  look: Look = {},
) => {
  const drawn = stage("agent-proposals/ProposalBlock.tsx", "ProposalBlock", {
    ...look,
    extra: stands,
    more: files,
  });
  return (more: Record<string, unknown> = {}) =>
    drawn({ ...block, view, ...over, ...more });
};

const head = [
  "Agent",
  "Plant Copilot",
  "proposed 11:30 · acting as Planner at D02",
];
const fields = [
  "Scheduled",
  "Wed 9 Dec",
  "Thu 10 Dec",
  "Estimate",
  "2 h",
  "2.5 h",
];
const why = "Why: The seal kit arrives Thursday morning.";
const sources = "3 sources · WO-1031, Line 3 PLC, …";
const support = [why, `[${sources}]`];
const marker = "Nothing saved until you confirm";
const buttons = ["[Confirm]", "[Edit]", "[Reject]", marker];

describe("a proposal says what it said, in the same order", () => {
  const cases: [string, AgentProposalView, object, string[], string[]][] = [
    [
      "a change",
      change(),
      {},
      [],
      [...head, ...fields, ...support, ...buttons],
    ],
    [
      "its sources open",
      change(),
      {},
      [sources],
      [
        ...head,
        ...fields,
        ...support,
        "WO-1031",
        "Seal swap",
        "Line 3 PLC",
        "Seal manual",
        ...buttons,
      ],
    ],
    [
      "being edited",
      change(),
      {},
      ["Edit"],
      [
        ...head,
        "Scheduled",
        "Wed 9 Dec",
        "Scheduled",
        "[Scheduled: Thu 10 Dec]",
        "Estimate",
        "2 h",
        "<Estimate: 2.5>",
        ...support,
        "[Save and confirm]",
        "[Cancel]",
        marker,
      ],
    ],
    [
      "changed since",
      stale(),
      {},
      [],
      [
        ...head,
        "Changed since the proposal. Lena Okafor moved the scheduled date at 14:00, after Plant Copilot proposed at 11:30.",
        "Scheduled",
        "Proposal was based on",
        "Wed 9 Dec",
        "Now",
        "Fri 11 Dec",
        "Proposed",
        "Thu 10 Dec",
        "Changed",
        "For Scheduled keep:",
        "[Fri 11 Dec (now)]",
        "[Thu 10 Dec (proposed)]",
        "Estimate",
        "Proposal was based on",
        "2 h",
        "Now",
        "2 h",
        "Proposed",
        "2.5 h",
        "Not changed since the proposal",
        ...support,
        "[Confirm with my choices, off]",
        ...buttons.slice(1),
      ],
    ],
    [
      "a new work order",
      create(),
      {},
      [],
      [
        ...head,
        "Urgency",
        "[Emergency, Someone could be hurt, or production is stopped]",
        "[High, Will stop production or cause harm soon]",
        "[Normal, Needs doing, nothing is at risk yet]",
        "[Low, Can wait]",
        "Plant Copilot suggests High. A person always sets urgency.",
        "Title",
        "Capper 3 torque drift",
        "Priority",
        "Set from urgency and criticality",
        ...support,
        "[Confirm with my choices, off]",
        ...buttons.slice(1),
      ],
    ],
    [
      "for a person who can't decide",
      change({ may_decide: false }),
      {},
      [],
      [
        ...head,
        ...fields,
        ...support,
        "Only a Planner at D02 can confirm this. It waits for Priya Nair.",
      ],
    ],
    [
      "with no signal",
      change(),
      { online: false, offlineSince: NOW },
      [],
      [
        ...head,
        ...fields,
        ...support,
        "No connection since 14:30. You can read proposals. Confirm, Edit and Reject come back when you reconnect, so a decision is never made on old data.",
      ],
    ],
    [
      "without a source, after Hum said no",
      change({ sources: [], cited: false }),
      { problem: "Pick a day first." },
      [],
      [
        ...head,
        ...fields,
        why,
        "No sources given",
        "No support given. Check the change yourself before you confirm.",
        "Pick a day first.",
        ...buttons,
      ],
    ],
  ];
  for (const [name, view, over, steps, lines] of cases)
    it(name, () => {
      for (const platform of platforms) {
        const show = proposal(view, { ...over }, { platform });
        for (const step of steps) tap(button(show(), step));
        assert.deepEqual(screen(show()), lines, platform);
      }
    });
});

describe("a proposal's look", () => {
  it("gives the three choices one outline each at full width, and red words to Reject", () => {
    for (const look of looks) {
      const drawn = proposal(change(), {}, look)();
      const wide = (label: string) => frame(button(drawn, label).node);
      assert.deepEqual(
        ["Confirm", "Edit", "Reject"].map((b) => paint(drawn, b, look.scheme)),
        ["outlined", "outlined", "outlined, red words"],
      );
      for (const label of ["Confirm", "Edit", "Reject"]) {
        isTarget(button(drawn, label), look.platform);
        assert.equal(wide(label).width, 390);
        if (look.fontScale === 1)
          assert.equal(Math.round(wide(label).height), 48);
      }
      assert.ok(wide("Confirm").y < wide("Edit").y);
      assert.ok(wide("Edit").y < wide("Reject").y);
    }
  });

  it("puts what changes in one card and the sources in another, with nothing round them", () => {
    for (const look of looks) {
      const colors = humTheme[look.scheme];
      const drawn = proposal(change(), {}, look)();
      const cards = all(drawn, "Panel");
      assert.equal(cards.length, 2);
      const [what, from] = cards;
      assert.ok(what && from);
      for (const text of ["Scheduled", "Thu 10 Dec", "Estimate", "2.5 h"])
        assert.ok(has(what, words(drawn, text)), text);
      assert.ok(has(from, button(drawn, sources)));
      for (const text of [why, "Plant Copilot"])
        assert.ok(!cards.some((c) => has(c, words(drawn, text))), text);
      for (const part of texts(drawn))
        readable(part.props.color, [colors.surface, colors.canvas]);
      for (const part of pressable(drawn)) isTarget(part, look.platform);
      inside(drawn);
    }
  });

  it("strikes the value that goes, and sets the new one in bold on a line of its own", () => {
    for (const platform of platforms) {
      const drawn = proposal(change(), {}, { platform })();
      const old = words(drawn, "Wed 9 Dec");
      const next = words(drawn, "Thu 10 Dec");
      assert.equal(styleOf(old).textDecorationLine, "line-through");
      assert.equal(styleOf(next).textDecorationLine, undefined);
      set(old, "16/22", "400");
      set(next, "16/22", "600");
      assert.ok(frame(next.node).y >= frame(old.node).y + 22);
    }
  });

  it("marks a value that moved with a sign and a word", () => {
    for (const scheme of schemes) {
      const drawn = proposal(stale(), {}, { scheme })();
      const line = all(drawn, "StatusLine");
      assert.deepEqual(
        line.map((p) => [p.props.icon, p.props.label, p.props.color]),
        [["alert", "Changed", humTheme[scheme].amberText]],
      );
    }
  });

  it("opens a source that is a work order, and only that", () => {
    const opened: string[] = [];
    const show = proposal(change(), {
      onOpenWorkOrder: (id: string) => opened.push(id),
    });
    tap(button(show(), sources));
    const drawn = show();
    assert.deepEqual(
      pressable(drawn).map((p) => p.props.label),
      [sources, "WO-1031, Seal swap", "Confirm", "Edit", "Reject"],
    );
    tap(button(drawn, "WO-1031, Seal swap"));
    assert.deepEqual(opened, ["wo-9"]);
    assert.deepEqual(button(drawn, sources).props.state, { expanded: true });
  });
});

describe("a title that is a program's words (#1475)", () => {
  const LINE = { agent_name: "Line Watch", kind: "integration" } as const;
  const SAID = "by Integration Line Watch";
  const WORDS = "Outfeed bearing is hot";
  const request = { kind: "request", id: "r-1", code: null, title: WORDS };
  const order = {
    kind: "work_order",
    id: "wo-9",
    code: "WO-1031",
    title: WORDS,
  };
  const cited = (...sources: object[]) =>
    change({ sources: sources as AgentProposalView["sources"] });
  const spoken = (drawn: Drawn) =>
    drawn.parts
      .map((p) => p.props.accessibilityLabel)
      .filter((label) => label === SAID);

  it("names it in the collapsed line, beside the source and in what the row says", () => {
    for (const look of looks) {
      const show = proposal(
        cited({ ...request, title_by: LINE }, { ...order, title_by: LINE }),
        { onOpenWorkOrder: press },
        look,
      );
      const line = `2 sources · ${WORDS} · ${SAID}, WO-1031`;
      tap(button(show(), line));
      const drawn = show();
      assert.equal(spoken(drawn).length, 2);
      button(drawn, `WO-1031, ${WORDS} · ${SAID}`);
      const names = texts(drawn).filter((p) => said(p) === "Line Watch");
      assert.equal(names.length, 2);
      for (const name of names) assert.equal(name.props.lines, undefined);
      inside(drawn);
    }
  });

  it("leaves a person's source, and a work order given a new title, as they were", () => {
    const show = proposal(
      cited(request, { ...order, title: "Swap the bearing" }),
      { onOpenWorkOrder: press },
    );
    tap(button(show(), `2 sources · ${WORDS}, WO-1031`));
    const drawn = show();
    button(drawn, "WO-1031, Swap the bearing");
    assert.deepEqual(spoken(drawn), []);
  });

  it("names it under the record a triage proposal or a status move opens on", async () => {
    const opened = async (
      kind: "triage" | "status_move",
      title_by?: typeof LINE,
    ) => {
      const record = { id: "r-1", code: "REQ-7", title: WORDS, title_by };
      const view = change({
        kind,
        record: record as NonNullable<AgentProposalView["record"]>,
        sources: [],
      });
      const page = proposalPage(
        "agent-proposals/CreatePreview.tsx",
        "CreatePreview",
        { detail: async () => ({ kind: "ok", value: { proposal: view } }) },
        {
          proposalId: "p-1",
          priorityOf: () => null,
          onOpenWorkOrder: press,
          onOpenRecord: press,
          onDone: press,
        },
      );
      page.show();
      await page.settle();
      return page.show();
    };
    for (const kind of ["triage", "status_move"] as const) {
      assert.equal(spoken(await opened(kind, LINE)).length, 1);
      assert.deepEqual(spoken(await opened(kind)), []);
    }
  });
});

describe("deciding", () => {
  it("sends the proposal as it stands, or with what the person wrote", () => {
    const sent: unknown[] = [];
    const show = proposal(change(), {
      onConfirm: (pick: unknown) => sent.push(pick),
    });
    tap(button(show(), "Confirm"));
    tap(button(show(), "Edit"));
    write(fieldNamed(show(), "Estimate"), "3");
    tap(button(show(), "Save and confirm"));
    assert.deepEqual(sent, [
      { choices: {}, edits: {}, urgency: null },
      {
        choices: {},
        edits: { scheduled_day: "2026-12-10", estimated_hours: 3 },
        urgency: null,
      },
    ]);
  });

  it("waits for both sides of a clash to be chosen from, and none is chosen first", () => {
    const sent: unknown[] = [];
    const show = proposal(stale(), {
      onConfirm: (pick: unknown) => sent.push(pick),
    });
    tap(button(show(), "Thu 10 Dec (proposed)"));
    assert.ok(screen(show()).includes("[Thu 10 Dec (proposed), on]"));
    tap(button(show(), "Confirm with my choices"));
    assert.deepEqual(sent, [
      { choices: { scheduled_day: "proposed" }, edits: {}, urgency: null },
    ]);
  });

  it("keeps the values still while the choice is on its way", () => {
    for (const platform of platforms) {
      const show = proposal(change(), {}, { platform });
      tap(button(show(), "Edit"));
      const lines = screen(show({ busy: true }));
      for (const line of [
        "[Scheduled: Thu 10 Dec, off]",
        "<Estimate: 2.5, locked>",
        "[Save and confirm, off]",
        "[Cancel, off]",
      ])
        assert.ok(lines.includes(line), `${line} in ${lines.join(" | ")}`);
    }
  });
});

describe("rejecting", () => {
  const open = (look: Look, over: Record<string, unknown> = {}) => {
    const show = proposal(change(), over, look);
    tap(button(show(), "Reject"));
    return show;
  };
  const reason = "Reason, required, Plant Copilot gets this back";

  it("asks for a reason first, and sends it without its spaces", () => {
    for (const platform of platforms) {
      const sent: string[] = [];
      const show = open(
        { platform },
        {
          onReject: async (text: string) => {
            sent.push(text);
            return false;
          },
        },
      );
      const yes = platform === "ios" ? "Reject" : "Reject proposal";
      const no = platform === "ios" ? "Cancel" : "Keep proposal";
      const sheet = () => {
        const drawn = show();
        const [part] = all(drawn, "FormSheet");
        assert.ok(part);
        const within = (label: string) => {
          const found = pressable(drawn).find(
            (p) => has(part, p) && p.props.label === label,
          );
          assert.ok(found, `no ${label} in the sheet`);
          return found;
        };
        return { drawn, within };
      };
      assert.ok(screen(show()).includes("Reject Plant Copilot’s proposal?"));
      sheet().within(no);
      const off = sheet().within(yes);
      assert.equal((off.props.state as { disabled: boolean }).disabled, true);
      write(fieldNamed(show(), reason), "  Wrong pump ");
      tap(sheet().within(yes));
      assert.deepEqual(sent, ["Wrong pump"]);
      assert.equal(all(show(), "FormSheet").length, 0);
    }
  });

  it("shows the full reject question in the iOS sheet body", () => {
    const agent = "North Room Maintenance Planning Assistant";
    const view = change();
    const show = proposal(
      { ...view, agent: { ...view.agent, name: agent } },
      {},
      { platform: "ios" },
    );
    tap(button(show(), "Reject"));
    const question = texts(show()).find(
      (text) => said(text) === `Reject ${agent}’s proposal?`,
    );
    assert.ok(question);
    assert.equal(question.props.accessibilityRole, "header");
    assert.equal(question.props.lines, undefined);
  });

  it("counts only near the end, and stops at it", () => {
    for (const platform of platforms) {
      const show = open({ platform });
      const counts = () =>
        texts(show())
          .map(said)
          .filter((text) => /\d+ ?(\/|of) ?500/.test(text));
      write(fieldNamed(show(), reason), "a".repeat(449));
      assert.deepEqual(counts(), []);
      write(fieldNamed(show(), reason), "a".repeat(450));
      assert.equal(counts().length, 1);
      write(fieldNamed(show(), reason), "a".repeat(600));
      assert.equal(String(fieldNamed(show(), reason).props.value).length, 500);
    }
  });

  it("fills one button with red, on Android's sheet, and nothing on the page", () => {
    for (const scheme of schemes) {
      const colors = humTheme[scheme];
      for (const platform of platforms) {
        const show = open({ platform, scheme });
        write(fieldNamed(show(), reason), "Wrong pump");
        const drawn = show();
        const red = pressable(drawn).filter(
          (p) => styleOf(p).backgroundColor === colors.redline,
        );
        assert.deepEqual(
          red.map((p) => p.props.label),
          platform === "ios" ? [] : ["Reject proposal"],
        );
      }
    }
  });
});

describe("the list of proposals", () => {
  const made = queueRow({
    id: "p-2",
    kind: "create",
    record: null,
    place_name: "Capper 3",
    fields: ["title"],
  });
  const list = (
    proposals: object,
    look: Look = {},
    onOpen: (target: unknown) => void = press,
  ) =>
    stage("agent-proposals/ProposalsList.tsx", "ProposalsList", {
      ...look,
      extra: stands,
      more: files,
    })({ proposals, siteName: "Riverside Plant", onOpen });
  const sub =
    "What agents and integrations want to change at Riverside Plant. Nothing is saved until a person confirms.";

  it("reads as it did, in one card on both phones, and opens each", () => {
    for (const look of looks) {
      const opened: unknown[] = [];
      const drawn = list(queue([queueRow(), made]), look, (target) =>
        opened.push(target),
      );
      const rows = [
        "WO-1042, Filler 2 seal leak, Estimate and scheduled, Plant Copilot · 3 h",
        "New, New work order · Capper 3, Title, Plant Copilot · 3 h",
      ];
      assert.deepEqual(screen(drawn), [
        ...(look.platform === "ios" ? ["Agent proposals"] : []),
        sub,
        ...rows.map((row) => `[${row}]`),
      ]);
      const cards = rows.map((row) =>
        around(
          drawn,
          button(drawn, row),
          (p) =>
            typeName(p) === "View" &&
            styleOf(p).backgroundColor === humTheme[look.scheme].surface &&
            Boolean(styleOf(p).borderRadius),
        ),
      );
      assert.equal(cards[0]?.path, cards[1]?.path);
      for (const row of rows) {
        isTarget(button(drawn, row), look.platform);
        tap(button(drawn, row));
      }
      assert.equal(opened.length, 2);
      inside(drawn);
    }
  });

  it("keeps its loading, empty and failed states", () => {
    for (const platform of platforms) {
      const show = (proposals: object) => screen(list(proposals, { platform }));
      const top = [...(platform === "ios" ? ["Agent proposals"] : []), sub];
      const after = (lines: string[]) => {
        assert.deepEqual(lines.slice(0, top.length), top);
        return lines.slice(top.length);
      };
      assert.equal(
        all(list(queue(null, { loading: true }), { platform }), "SkeletonBars")
          .length,
        1,
      );
      const empty = after(show(queue([])));
      assert.equal(empty[0], "Nothing to review");
      const failed = after(show(queue(null, { failed: true })));
      assert.ok(failed.includes("[Try again]"), failed.join(" | "));
    }
  });
});

describe("a choice that comes back late", () => {
  const no = { kind: "refused", error: { error: "locked" } } as never;
  const gone = { kind: "refused", error: { error: "not_found" } } as never;
  const lost = { kind: "unreachable" } as never;
  const tooLate = {
    kind: "refused",
    error: { error: "undo_too_late" },
  } as never;

  it("is named by its record and its agent, without a guess", () => {
    assert.equal(
      lateLine(change(), no),
      "WO-1042: Hum didn’t save your choice on Plant Copilot’s proposal. If it’s still waiting, try again.",
    );
    assert.equal(
      lateLine(change(), gone),
      "WO-1042: Plant Copilot’s proposal isn’t here any more, so nothing was saved.",
    );
    assert.equal(
      lateLine(create(), lost),
      "New work order: The connection dropped, so Hum can’t tell if your choice on Plant Copilot’s proposal was saved. Check the proposal.",
    );
    assert.equal(
      lateLine(change(), {
        kind: "refused",
        error: { error: "role_refused" },
      } as never),
      "Your roles here changed, so nothing was saved.",
    );
    assert.equal(
      undoLine(change(), tooLate),
      "WO-1042: It was too late to undo your choice on Plant Copilot’s proposal.",
    );
    assert.equal(
      undoLine(change(), gone),
      "WO-1042: Hum couldn’t undo your choice on Plant Copilot’s proposal. It has changed since, or isn’t here any more.",
    );
    assert.equal(
      undoLine(change(), lost),
      "WO-1042: Hum can’t tell if your choice on Plant Copilot’s proposal was undone. Check the proposal.",
    );
  });

  const later = () => {
    let answer: (value: unknown) => void = press;
    const waits = new Promise((done) => {
      answer = done;
    });
    return { waits, answer };
  };
  const decided = {
    kind: "ok",
    value: {
      proposal: change({
        state: "rejected",
        may_decide: false,
        undo_until: new Date(NOW + 7000).toISOString(),
      }),
    },
  };

  const preview = (api: Record<string, unknown>, onDone = press) =>
    proposalPage(
      "agent-proposals/CreatePreview.tsx",
      "CreatePreview",
      {
        detail: async () => ({ kind: "ok", value: { proposal: change() } }),
        ...api,
      },
      {
        proposalId: "p-1",
        priorityOf: () => null,
        onOpenWorkOrder: press,
        onOpenRecord: press,
        onDone,
      },
    );

  it("is said after the person has left the proposal's own page", async () => {
    const { waits, answer } = later();
    let left = 0;
    const page = preview({ confirm: () => waits }, () => {
      left += 1;
    });
    page.show();
    await page.settle();
    page.press("Confirm");
    page.leave();
    answer(no);
    await page.settle();
    assert.deepEqual(
      page.told.map((toast) => toast.text),
      [lateLine(change(), no)],
    );
    assert.deepEqual(page.calls, ["sync"]);
    assert.equal(left, 0, "the page they are on now stays");
  });

  it("says that an Undo didn't go through, and lets the list say where the proposal stands", async () => {
    const page = preview({
      reject: async () => decided,
      undo: async () => tooLate,
    });
    page.show();
    await page.settle();
    page.press("Reject");
    write(
      fieldNamed(page.show(), "Reason, required, Plant Copilot gets this back"),
      "Wrong pump",
    );
    const [sheet] = all(page.show(), "FormSheet");
    const send = pressable(page.show()).find(
      (p) => sheet && has(sheet, p) && p.props.label === "Reject",
    );
    assert.ok(send);
    tap(send);
    await page.settle();
    const [toast] = page.told;
    assert.ok(toast?.action);
    toast.action.onPress();
    await page.settle();
    assert.equal(page.told.at(-1)?.text, undoLine(change(), tooLate));
    assert.ok(page.calls.includes("undone"));
  });

  const record = (
    api: Record<string, unknown>,
    props: Record<string, unknown> = {},
  ) => {
    const state = withLost({
      views: [change()],
      failed: false,
      reload: press,
      setViews: (
        update: (views: AgentProposalView[]) => AgentProposalView[],
      ) => {
        state.views = update(state.views);
      },
    });
    const page = proposalPage(
      "agent-proposals/WorkOrderProposals.tsx",
      "RecordProposals",
      api,
      { state, code: "WO-1042", toast: undefined, ...props },
    );
    return { state, page };
  };

  it("reveals the tapped proposal at its offset inside the stack", () => {
    const offsets: number[] = [];
    const { state, page } = record(
      {},
      {
        revealProposalId: "p-2",
        onReveal: (y: number) => offsets.push(y),
      },
    );
    const first = change();
    state.views = [first, { ...first, id: "p-2" }];
    const layouts = all(page.show(), "View").filter(
      (view) => typeof view.props.onLayout === "function",
    );
    const stack = layouts.find((outer) =>
      layouts.some((inner) => has(outer, inner)),
    );
    const target = layouts.find((view) => view !== stack);
    assert.ok(stack && target);
    assert.ok(frame(target.node).y > frame(stack.node).y);
    assert.deepEqual(offsets, [frame(target.node).y]);
    page.show();
    assert.deepEqual(offsets, [frame(target.node).y]);
  });

  it("shows Undo beside the proposal it takes back", async () => {
    const { state, page } = record({ confirm: async () => decided });
    state.views = [{ ...change(), id: "p-0" }, change()];
    const second = pressable(page.show())
      .filter((p) => p.props.label === "Confirm")
      .at(-1);
    assert.ok(second);
    tap(second);
    await page.settle();
    const lines = screen(page.show());
    assert.ok(lines.indexOf("[Undo]") > lines.indexOf("[Confirm]"));
  });

  it("is said on a work order whose proposal has gone, in the page", async () => {
    const { waits, answer } = later();
    const { state, page } = record({ confirm: () => waits });
    page.press("Confirm");
    state.views = [];
    page.show();
    answer(no);
    await page.settle();
    assert.deepEqual(screen(page.show()), [lateLine(change(), no)]);
  });

  it("is said once the work order is closed", async () => {
    const { waits, answer } = later();
    const messages: string[] = [];
    const { page } = record(
      { confirm: () => waits },
      { onMessage: (text: string) => messages.push(text) },
    );
    page.press("Confirm");
    page.leave();
    answer(lost);
    await page.settle();
    assert.deepEqual(messages, [lateLine(change(), lost)]);
  });

  it("says in the work order that an Undo came too late", async () => {
    const { page } = record({
      confirm: async () => decided,
      undo: async () => tooLate,
    });
    page.press("Confirm");
    await page.settle();
    page.press("Undo");
    await page.settle();
    assert.ok(screen(page.show()).includes(undoLine(change(), tooLate)));
    // The list was told it was decided, so it hears of the Undo as well.
    assert.ok(page.calls.includes("undone"));
  });
});
