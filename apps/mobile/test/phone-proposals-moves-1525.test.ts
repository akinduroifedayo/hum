import assert from "node:assert/strict";
import { beforeEach, describe, it, mock } from "node:test";
import {
  type AgentProposalError,
  type AgentProposalView,
  type CommentMention,
  parseAgentProposalView,
  UNDO_MS,
} from "@hum/session";
import {
  confirmBody,
  type ProposalPick,
  queueRowView,
} from "../src/agent-proposals/model.ts";
import { type Look, platforms, stage } from "./draw-part.ts";
import { NOW } from "./inbox-1352.ts";
import {
  all,
  button,
  fieldNamed,
  inside,
  looks,
  press,
  pressable,
  said,
  screen,
  tap,
  texts,
  write,
} from "./inbox-screen.ts";
import {
  agent,
  block,
  change,
  files,
  proposalPage,
  queueRow,
  stands,
} from "./proposals-1352.ts";
import { frame } from "./yoga-style.ts";

// A program's comment, its edit of one (#1473) and its status move (#1474) in
// the phone's proposals (#1525), drawn from their shipped source.

mock.timers.enable({ apis: ["Date", "setTimeout"], now: new Date(NOW) });

const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();
const lineWatch = {
  ...agent,
  id: "ag-2",
  name: "Line Watch",
  kind: "integration" as const,
};
type Row = AgentProposalView["rows"][number];
type Move = NonNullable<AgentProposalView["move"]>;
const row = (
  field: Row["field"],
  now: string | null,
  proposed: string,
  over: Partial<Row> = {},
): Row => ({
  field,
  base: { value: now, names: [] },
  now: { value: now, names: [] },
  proposed: { value: proposed, names: [] },
  changed_since: null,
  saved: null,
  outcome: null,
  ...over,
});
const reasons = [
  { key: "waiting_parts", name: "Waiting for parts", active: true },
  { key: "waiting_vendor", name: "Waiting for a vendor", active: true },
  { key: "old", name: "No longer used", active: false },
];
const APPROVAL =
  "This work order needs approval before it can start. Nobody has approved it yet.";

/** Asks to start a scheduled work order. */
const start = (
  over: Partial<AgentProposalView> = {},
  move: Partial<Move> = {},
): AgentProposalView =>
  change({
    id: "p-5",
    kind: "status_move",
    agent: lineWatch,
    rows: [row("status", "scheduled", "in_progress")],
    reason: "The line controller shows the job running.",
    sources: [],
    cited: false,
    seen: { status: 3 },
    move: {
      targets: ["in_progress", "on_hold", "cancelled", "planned"],
      reasons,
      blocked: null,
      returned: null,
      ...move,
    },
    ...over,
  });
const waiting = (over: Partial<AgentProposalView> = {}) =>
  start(over, {
    blocked: APPROVAL,
    blocked_code: "work_order_waiting_approval",
  });
/** Asks to put running work on hold for parts. */
const hold = (over: Partial<AgentProposalView> = {}): AgentProposalView =>
  start(
    {
      record: {
        id: "wo-1",
        code: "WO-1042",
        title: "Filler 2 seal leak",
        status: "in_progress",
      },
      rows: [
        row("status", "in_progress", "on_hold"),
        row("reason_key", null, "waiting_parts"),
        row("note", null, "Seal kit is two days out"),
      ],
      ...over,
    },
    { targets: ["on_hold", "complete", "scheduled"] },
  );

const dana: CommentMention = {
  kind: "person",
  id: "11111111-1111-4111-8111-111111111111",
  label: "Dana Reyes",
  at: 0,
};
const luis: CommentMention = {
  kind: "person",
  id: "22222222-2222-4222-8222-222222222222",
  label: "Luis Ortega",
  at: 0,
};
const SAID = "@Dana Reyes the seal is weeping again";
const comment = (over: Partial<AgentProposalView> = {}): AgentProposalView =>
  change({
    id: "p-6",
    kind: "comment",
    agent: { ...agent, kind: "agent" },
    rows: [{ ...row("comment", null, SAID), base: null, now: null }],
    reason: "Dana asked to hear about this seal.",
    sources: [],
    cited: false,
    seen: {},
    comment: {
      mentions: [dana],
      now_mentions: null,
      tells: ["Dana Reyes"],
      confirm_until: null,
    },
    ...over,
  });
const commentEdit = (
  over: Partial<AgentProposalView> = {},
): AgentProposalView =>
  comment({
    id: "p-9",
    kind: "comment_edit",
    rows: [row("comment", "The seal is weeping", SAID)],
    seen: { number: 1 },
    comment: {
      mentions: [dana],
      now_mentions: [],
      tells: ["Dana Reyes"],
      confirm_until: ago(-12),
    },
    ...over,
  });

const revealField = {};
const fields = {
  ...stands,
  RevealField: revealField,
  useContext: (context: unknown) =>
    context === revealField ? press : undefined,
  // Who can be mentioned on the work order, from the phone's own records.
  usePhoneComments: () => ({
    people: [dana, luis].map(({ kind, id, label }) => ({
      kind,
      id,
      name: label,
      detail: "Technician",
    })),
  }),
};
const proposal = (
  view: AgentProposalView,
  over: Record<string, unknown> = {},
  look: Look = {},
) => {
  const drawn = stage("agent-proposals/ProposalBlock.tsx", "ProposalBlock", {
    ...look,
    extra: { ...fields, ...(look.extra ?? {}) },
    more: files,
  });
  return (more: Record<string, unknown> = {}) =>
    drawn({ ...block, view, ...over, ...more });
};
const refused = (error: AgentProposalError) => ({ kind: "refused", error });
const ok = (proposal: AgentProposalView) => ({
  kind: "ok",
  value: { proposal },
});
const drop = [
  /^No s/,
  /^Why: /,
  /^Integration$/,
  /^Agent$/,
  / · acting as /,
  /^→$/,
];
const lines = (view: AgentProposalView, over = {}, look: Look = {}) =>
  screen(proposal(view, over, look)()).filter(
    (line) => !drop.some((quiet) => quiet.test(line)),
  );
const buttons = [
  "[Confirm]",
  "[Edit]",
  "[Reject]",
  "Nothing saved until you confirm",
];
const OFFLINE =
  "No connection since 14:30. You can read proposals. Confirm, Edit and Reject come back when you reconnect, so a decision is never made on old data.";

describe("the list", () => {
  it("says what each asks for and who asks, and opens its work order", () => {
    const of = (over: Parameters<typeof queueRow>[0]) =>
      queueRowView(
        queueRow({
          agent: { id: "ag-2", name: "Line Watch", kind: "integration" },
          ...over,
        }),
        NOW,
      );
    const rows = [
      of({ kind: "status_move", fields: ["status"], move: "start" }),
      of({ kind: "status_move", fields: ["status"], move: "hold" }),
      of({ kind: "status_move", fields: ["status"], move: "unheard" }),
      of({ kind: "comment", fields: ["comment"] }),
      of({ kind: "comment_edit", fields: ["comment"] }),
    ];
    assert.deepEqual(
      rows.map((r) => r.what),
      ["Start it", "Put it on hold", "Status", "New comment", "Edit a comment"],
    );
    for (const r of rows) {
      assert.equal(r.target.kind, "work_order");
      assert.match(r.label, /^WO-1042, .*Integration Line Watch · 3 h$/);
    }
  });
});

describe("a proposed status move", () => {
  const cases: [string, AgentProposalView, object, string[]][] = [
    ["waits", start(), {}, ["Scheduled", "In progress", ...buttons]],
    [
      "carries a hold's reason and note",
      hold(),
      {},
      [
        "In progress",
        "On hold",
        "Hold reason",
        "Waiting for parts",
        "Note",
        "Seal kit is two days out",
        ...buttons,
      ],
    ],
    [
      "waits for approval",
      waiting(),
      {},
      [
        APPROVAL,
        "Scheduled",
        "In progress",
        "[Confirm, off]",
        "[Edit]",
        "[Reject]",
        "Waits for approval",
      ],
    ],
    [
      "came back after its approval was rejected",
      start(
        {},
        {
          blocked: "Rejected.",
          blocked_code: "work_order_approval_rejected",
          returned: "It was waiting for approval.",
        },
      ),
      {},
      [
        "Rejected.",
        "This was confirmed but Hum couldn’t save it. It’s waiting again.",
        "Scheduled",
        "In progress",
        "[Confirm, off]",
        "[Edit]",
        "[Reject]",
        "Waits for approval",
      ],
    ],
    [
      "is offline",
      start(),
      { online: false, offlineSince: NOW },
      ["Scheduled", "In progress", OFFLINE],
    ],
    [
      "is read by someone who can't decide",
      start({ may_decide: false }),
      {},
      [
        "Scheduled",
        "In progress",
        "Only a Planner at D02 can confirm this. It waits for Priya Nair.",
      ],
    ],
  ];
  for (const [name, view, over, shown] of cases)
    it(name, () => {
      for (const platform of platforms)
        assert.deepEqual(
          lines(view, over, { platform }).filter(
            (line) => line !== "Line Watch" && line !== "Status",
          ),
          shown,
          platform,
        );
    });

  it("reads as one line, stacks at large text, and fits every look", () => {
    for (const look of looks) {
      const drawn = proposal(hold(), {}, look)();
      inside(drawn);
      const at = (word: string) => {
        const part = texts(drawn).find(
          (p) => said(p) === word && p.path.includes("StatusMove"),
        );
        assert.ok(part, word);
        return part;
      };
      const [from, to] = [at("In progress"), at("On hold")];
      const sameLine = Math.abs(frame(from.node).y - frame(to.node).y) < 1;
      assert.equal(sameLine, look.fontScale === 1);
      assert.ok(
        drawn.parts.some(
          (p) =>
            p.props.accessibilityLabel ===
            "Status, from In progress to On hold",
        ),
      );
    }
  });

  it("shows who moved it on, and holds Confirm for a fresh look", () => {
    const moved = start({
      rows: [
        row("status", "in_progress", "in_progress", {
          base: { value: "scheduled", names: [] },
          changed_since: { by_name: "Lena Okafor", at: ago(30) },
        }),
      ],
    });
    const shown = lines(moved);
    assert.ok(
      shown.includes(
        "Changed since the proposal. Lena Okafor changed the status at 14:00, after Line Watch proposed at 11:30.",
      ),
    );
    assert.ok(shown.includes("[Confirm, off]"));
    assert.ok(shown.includes("Review the changed status"));
    assert.ok(!shown.some((l) => l.includes("(now)")));
  });

  it("says once that Confirm is back when what held it goes", () => {
    const told: string[] = [];
    const show = proposal(
      waiting(),
      {},
      {
        extra: {
          AccessibilityInfo: {
            announceForAccessibility: (text: string) => told.push(text),
          },
        },
      },
    );
    show();
    show();
    assert.deepEqual(told, []);
    show({ view: start() });
    show({ view: start() });
    assert.deepEqual(told, ["You can confirm now"]);
  });

  const editing = (view: AgentProposalView) => {
    const sent: ProposalPick[] = [];
    const show = proposal(view, {
      onConfirm: (pick: ProposalPick) => sent.push(pick),
    });
    tap(button(show(), "Edit"));
    /** Picks from a list, as its sheet does. */
    const pick = (label: string, value: string) => {
      const choice = all(show(), "Choice").find((p) => p.props.label === label);
      assert.ok(choice, `no ${label}`);
      (choice.props.onChange as (v: string) => void)(value);
    };
    const offered = (label: string) =>
      all(show(), "Choice")
        .filter((p) => p.props.label === label)
        .flatMap((p) => p.props.options as { value: string }[])
        .map((o) => o.value);
    const save = () => button(show(), "Save and confirm");
    return { sent, show, pick, offered, save };
  };

  it("offers only the statuses this person may pick, and what each needs", () => {
    const { sent, show, pick, offered, save } = editing(waiting());
    assert.deepEqual(offered("Status"), [
      "in_progress",
      "on_hold",
      "cancelled",
      "planned",
    ]);
    // The start it can't make is still blocked in Edit.
    assert.equal(save().props.onPress, undefined);
    pick("Status", "on_hold");
    assert.deepEqual(offered("Hold reason"), [
      "waiting_parts",
      "waiting_vendor",
    ]);
    assert.equal(save().props.onPress, undefined);
    pick("Hold reason", "waiting_vendor");
    write(fieldNamed(show(), "Note (optional)"), "a".repeat(1001));
    assert.equal(save().props.onPress, undefined);
    write(fieldNamed(show(), "Note (optional)"), " Called at noon ");
    tap(save());
    pick("Status", "cancelled");
    assert.equal(save().props.onPress, undefined);
    write(fieldNamed(show(), "Reason"), "Replaced by WO-1050");
    tap(save());
    assert.deepEqual(
      sent.map((p) => confirmBody(waiting(), p)),
      [
        {
          seen: { status: 3 },
          edits: {
            status: "on_hold",
            reason_key: "waiting_vendor",
            note: "Called at noon",
          },
        },
        {
          seen: { status: 3 },
          edits: { status: "cancelled", move_reason: "Replaced by WO-1050" },
        },
      ],
    );
  });

  it("starts Edit with no status when this person can't pick the one asked for", () => {
    const { save, show } = editing(start({}, { targets: ["planned"] }));
    assert.equal(save().props.onPress, undefined);
    button(show(), "Status: Choose a status");
    const none = lines(start({}, { targets: [] }));
    assert.ok(none.includes("[Edit, off]"));
  });
});

describe("a proposed comment", () => {
  it("shows its words in full, who is told, and who proposed it", () => {
    for (const look of looks) {
      const drawn = proposal(comment(), {}, look)();
      assert.deepEqual(screen(drawn), [
        "Agent",
        "Plant Copilot",
        "proposed 11:30 · acting as Planner at D02",
        "Comment",
        SAID,
        "Tells",
        "Dana Reyes, when you confirm",
        "Why: Dana asked to hear about this seal.",
        "No sources given",
        "No support given. Check the change yourself before you confirm.",
        ...buttons,
      ]);
      inside(drawn);
    }
    assert.ok(
      lines(comment({ may_decide: false })).includes(
        "Dana Reyes, once it’s confirmed",
      ),
    );
  });

  it("keeps mentions through an edit, and sends nothing for words left alone", () => {
    const sent: ProposalPick[] = [];
    const show = proposal(comment(), {
      onConfirm: (pick: ProposalPick) => sent.push(pick),
    });
    tap(button(show(), "Edit"));
    const field = () => fieldNamed(show(), "Comment");
    tap(button(show(), "Save and confirm"));
    for (const [text, line] of [
      ["  ", "Enter a value Hum can keep."],
      ["a".repeat(4001), "Use 4,000 characters or fewer."],
    ] as const) {
      write(field(), text);
      (field().props.onBlur as () => void)();
      assert.ok(screen(show()).includes(line));
      assert.equal(button(show(), "Save and confirm").props.onPress, undefined);
    }
    tap(button(show(), "Cancel"));
    tap(button(show(), "Edit"));
    write(field(), `Note: ${SAID}`);
    write(field(), `Note: ${SAID} @Lu`);
    tap(button(show(), "Luis Ortega · Technician"));
    const shown = screen(show());
    assert.ok(shown.includes("Dana Reyes and Luis Ortega, when you confirm"));
    assert.ok(shown.includes("Edited before it was confirmed"));
    tap(button(show(), "Save and confirm"));
    const [first, second] = sent.map((p) => confirmBody(comment(), p));
    assert.deepEqual(first, { seen: {} });
    assert.deepEqual(second, {
      seen: {},
      edits: { comment: `Note: ${SAID} @Luis Ortega` },
      mentions: [
        { ...dana, at: 6 },
        { ...luis, at: `Note: ${SAID} `.length },
      ],
    });
  });

  it("shows an edit's old and new words and its time, with no Edit", () => {
    for (const look of looks) {
      const drawn = proposal(commentEdit(), {}, look)();
      inside(drawn);
      assert.deepEqual(lines(commentEdit(), {}, look), [
        "Plant Copilot",
        "Can be confirmed until 14:42",
        "Comment",
        "Now",
        "The seal is weeping",
        "Proposed",
        SAID,
        "Tells",
        "Dana Reyes, when you confirm",
        "[Confirm]",
        "[Reject]",
        "Nothing saved until you confirm",
      ]);
    }
  });

  it("shows no empty card to a reader who can't see its words", () => {
    const drawn = proposal(
      comment({
        rows: [],
        comment: {
          mentions: [],
          now_mentions: null,
          tells: [],
          confirm_until: null,
        },
      }),
    )();
    assert.equal(all(drawn, "Panel").length, 0);
  });
});

describe("deciding on the work order", () => {
  let page: ReturnType<typeof proposalPage>;
  let detail: AgentProposalView[] = [];
  const reads = { count: 0 };
  beforeEach(() => {
    // An earlier page's checks would ask this one's Hum.
    mock.timers.reset();
    mock.timers.enable({ apis: ["Date", "setTimeout"], now: new Date(NOW) });
    detail = [];
    reads.count = 0;
  });
  const onOrder = (view: AgentProposalView, api: Record<string, unknown>) => {
    const state = {
      views: [view],
      failed: false,
      reload: () => {
        reads.count += 1;
      },
      setViews: (
        update: (views: AgentProposalView[]) => AgentProposalView[],
      ) => {
        state.views = update(state.views);
      },
    };
    page = proposalPage(
      "agent-proposals/WorkOrderProposals.tsx",
      "RecordProposals",
      {
        detail: async () =>
          ok((detail.length > 1 ? detail.shift() : detail[0]) ?? view),
        ...api,
      },
      { state, code: "WO-1042" },
    );
    return state;
  };
  const settled = async (view: AgentProposalView, api: object) => {
    onOrder(view, api as Record<string, unknown>);
    page.press("Confirm");
    await page.settle();
    return screen(page.show());
  };
  const inUndo = (view: AgentProposalView) => ({
    ...view,
    state: "confirmed" as const,
    decided: { by_name: "Priya Nair", at: new Date().toISOString() },
    undo_until: new Date(Date.now() + UNDO_MS).toISOString(),
  });
  const wait = async (ms: number) => {
    mock.timers.tick(ms);
    await page.settle();
  };

  it("sends one confirm for a double press, and names what was confirmed", async () => {
    for (const [view, text] of [
      [start(), "Confirmed 1 change to WO-1042"],
      [comment(), "Confirmed Plant Copilot’s comment on WO-1042"],
      [
        commentEdit(),
        "Confirmed Plant Copilot’s edit to its comment on WO-1042",
      ],
    ] as const) {
      const sent: unknown[] = [];
      onOrder(view, {
        confirm: async (...args: unknown[]) => {
          sent.push(args);
          return ok(inUndo(view));
        },
      });
      const confirm = button(page.show(), "Confirm");
      tap(confirm);
      tap(confirm);
      await page.settle();
      assert.deepEqual(sent, [[view.id, { seen: view.seen }]]);
      assert.equal(page.told[0]?.text, text);
    }
  });

  it("refuses a start its approval stops, waiting or rejected, and reads it again", async () => {
    for (const [error, line] of [
      [
        "work_order_waiting_approval",
        "This work order is waiting for approval.",
      ],
      [
        "work_order_approval_rejected",
        "This work order was rejected. It can’t start until it is approved.",
      ],
      ["checklist_not_signed", "The checklist isn’t signed off yet."],
      ["work_order_permit_not_met", "Waits for the permit or lockout check"],
    ] as const) {
      reads.count = 0;
      const shown = await settled(start(), {
        confirm: async () => refused({ error } as AgentProposalError),
      });
      assert.ok(shown.includes(line), shown.join(" | "));
      assert.ok(shown.includes("[Confirm]") && shown.includes("[Reject]"));
      assert.equal(reads.count, 1);
      assert.deepEqual(page.told, []);
    }
  });

  it("says a comment can't be posted, and keeps the choice open", async () => {
    const shown = await settled(comment(), {
      confirm: async () => refused({ error: "mention_refused" }),
    });
    assert.ok(
      shown.includes(
        "Someone this mentions can’t read the work order, so it can’t be posted.",
      ),
    );
    assert.ok(shown.includes("[Edit]"));
  });

  it("closes an edit whose time ran out or whose comment was withdrawn", async () => {
    for (const error of ["comment_edit_window", "comment_withdrawn"] as const) {
      const shown = await settled(commentEdit(), {
        confirm: async () =>
          refused({
            error,
            proposal: commentEdit({ state: "closed", closed_as: error }),
          }),
      });
      assert.ok(!shown.includes("[Confirm]"));
      assert.ok(shown.includes(page.told[0]?.text ?? "nothing said"));
    }
  });

  it("shows who decided first", async () => {
    const shown = await settled(comment(), {
      confirm: async () =>
        refused({
          error: "already_decided",
          state: "confirmed",
          decided: { by_name: "Lena Okafor", at: ago(0) },
        }),
    });
    assert.ok(shown.includes("Lena Okafor confirmed this at 14:30."));
    assert.deepEqual(
      pressable(page.show()).map((p) => p.props.label),
      [],
    );
  });

  it("leaves the choice open when the session ended or the signal dropped", async () => {
    const shown = await settled(start(), {
      confirm: async () => ({ kind: "unreachable" }),
    });
    assert.ok(shown.includes("[Confirm]"));
    assert.deepEqual(page.calls, ["sync"]);
    assert.deepEqual(page.told, []);
  });

  it("reads again when the person's role changed", async () => {
    await settled(start(), {
      confirm: async () => refused({ error: "role_refused" }),
    });
    assert.equal(reads.count, 1);
  });

  it("waits for Hum to finish, then says once why a move came back", async () => {
    const pending = inUndo(start());
    detail = [
      pending,
      pending,
      start({}, { returned: "It is waiting for approval." }),
    ];
    onOrder(start(), { confirm: async () => ok(pending) });
    page.press("Confirm");
    await page.settle();
    page.leave();
    await wait(UNDO_MS + 1000);
    assert.equal(page.told.length, 1);
    await wait(1500);
    await wait(1500);
    await wait(10_000);
    assert.deepEqual(
      page.told.slice(1).map((toast) => toast.text),
      [
        "WO-1042: Hum couldn’t save Line Watch’s proposal, so it’s waiting again. It is waiting for approval.",
      ],
    );
  });

  it("says why an edit closed after its confirm, or a comment came back", async () => {
    for (const [view, after, line] of [
      [
        commentEdit(),
        commentEdit({ state: "closed", closed_as: "comment_changed" }),
        /./,
      ],
      [
        comment(),
        comment({ returned_as: "mention_refused" }),
        /^WO-1042: Plant Copilot’s comment wasn’t posted\./,
      ],
    ] as const) {
      detail = [after];
      onOrder(view, { confirm: async () => ok(inUndo(view)) });
      page.press("Confirm");
      await page.settle();
      await wait(UNDO_MS + 1000);
      assert.equal(page.told.length, 2);
      assert.match(page.told[1]?.text ?? "", line);
    }
  });

  it("asks nothing more after an Undo", async () => {
    let asked = 0;
    onOrder(comment(), {
      confirm: async () => ok(inUndo(comment())),
      undo: async () => ok(comment()),
      detail: async () => {
        asked += 1;
        return ok(comment({ returned_as: "not_saved" }));
      },
    });
    page.press("Confirm");
    await page.settle();
    page.told[0]?.action?.onPress();
    await page.settle();
    button(page.show(), "Confirm");
    await wait(UNDO_MS * 2);
    assert.equal(asked, 0);
    assert.equal(page.told.length, 1);
  });
});

describe("an edit left open past its 15 minutes", () => {
  const ENDS = Date.parse(ago(-12));
  const RAN_OUT =
    "The 15 minutes to edit the comment ran out, so this can’t be confirmed. Nothing changed.";
  const UNSURE =
    "WO-1042: The connection dropped, so Hum can’t tell if your choice on Plant Copilot’s proposal was saved. Check the proposal.";
  const spoken: string[] = [];
  let front: (now: string) => void = () => {};
  const wired = {
    AccessibilityInfo: {
      announceForAccessibility: (line: string) => spoken.push(line),
    },
    AppState: {
      currentState: "active",
      addEventListener: (_: string, on: typeof front) => {
        front = on;
        return {
          remove: () => {
            if (front === on) front = () => {};
          },
        };
      },
    },
  };
  beforeEach(() => {
    mock.timers.reset();
    mock.timers.enable({ apis: ["Date", "setTimeout"], now: new Date(NOW) });
    spoken.length = 0;
    front = () => {};
  });
  const labels = (drawn: ReturnType<ReturnType<typeof proposal>>) =>
    pressable(drawn).map((p) => p.props.label);
  const closed = () =>
    commentEdit({ state: "closed", closed_as: "comment_edit_window" });
  const inUndo = (view: AgentProposalView, name = "Priya Nair") => ({
    ...view,
    state: "confirmed" as const,
    decided: { by_name: name, at: new Date().toISOString() },
    undo_until: new Date(Date.now() + UNDO_MS).toISOString(),
  });
  /** The record's page, whose calls each wait for `answer`. */
  const onOrder = (
    view = commentEdit(),
    detail: () => Promise<unknown> = async () => ok(closed()),
  ) => {
    const calls: string[] = [];
    let give: (answer: unknown) => void = () => {};
    const later = (call: string) => (_: string, body: unknown) => {
      calls.push(`${call} ${JSON.stringify(body)}`);
      return new Promise((done) => {
        give = done;
      });
    };
    const state = {
      views: [view],
      failed: false,
      reload: () => calls.push("reload"),
      setViews: (
        update: (views: AgentProposalView[]) => AgentProposalView[],
      ) => {
        state.views = update(state.views);
      },
    };
    const page = proposalPage(
      "agent-proposals/WorkOrderProposals.tsx",
      "RecordProposals",
      {
        confirm: later("confirm"),
        reject: later("reject"),
        undo: later("undo"),
        detail: () => {
          calls.push("detail");
          return detail();
        },
      },
      { state, code: "WO-1042" },
    );
    return {
      ...page,
      calls,
      sync: page.calls,
      state,
      sent: () => calls.filter((c) => /^(confirm|reject)/.test(c)),
      answer: async (answer: unknown) => {
        give(answer);
        await page.settle();
      },
    };
  };

  it("takes Confirm away once the last moment has passed, and says so once", () => {
    for (const look of looks) {
      mock.timers.setTime(NOW);
      spoken.length = 0;
      const show = proposal(commentEdit(), {}, { ...look, extra: wired });
      show();
      // Hum still takes a confirm at the deadline itself.
      mock.timers.tick(ENDS - NOW);
      assert.deepEqual(labels(show()), ["Confirm", "Reject"]);
      mock.timers.tick(1);
      const drawn = show();
      inside(drawn);
      const seen = screen(drawn).filter(
        (line) => !drop.some((quiet) => quiet.test(line)),
      );
      // Just as Hum's own closed view reads.
      assert.deepEqual(seen, lines(closed(), {}, look));
      assert.equal(seen.at(-1), RAN_OUT);
      assert.deepEqual(labels(drawn), []);
      show();
      assert.deepEqual(spoken, [RAN_OUT]);
    }
  });

  it("redraws itself at the deadline, and when the app comes back", () => {
    const draws: number[] = [];
    const watched = {
      ...wired,
      useReducer: (_: unknown, init: number) => [
        init,
        () => draws.push(Date.now()),
      ],
    };
    proposal(commentEdit(), {}, { extra: watched })();
    front("background");
    assert.deepEqual(draws, []);
    // Its timer slept with the app.
    mock.timers.setTime(ENDS + 60_000);
    draws.length = 0;
    front("active");
    assert.deepEqual(draws, [ENDS + 60_000]);

    mock.timers.reset();
    mock.timers.enable({
      apis: ["Date", "setTimeout"],
      now: new Date(ENDS - 5_000),
    });
    draws.length = 0;
    proposal(commentEdit(), {}, { extra: watched })();
    mock.timers.tick(5_000);
    assert.deepEqual(draws, []);
    mock.timers.tick(1);
    assert.deepEqual(draws, [ENDS + 1]);
  });

  it("sends nothing from a Confirm drawn before the deadline and pressed after", async () => {
    const page = onOrder();
    const old = button(page.show(), "Confirm");
    mock.timers.setTime(ENDS + 1);
    tap(old);
    await page.settle();
    assert.deepEqual(page.sent(), []);
    assert.ok(screen(page.show()).includes(RAN_OUT));
  });

  it("asks Hum once how it ended, since someone else may have confirmed in time", async () => {
    for (const [answer, line, done] of [
      [ok(closed()), RAN_OUT, ["decided"]],
      [
        ok({ ...inUndo(commentEdit(), "Lena Okafor"), undo_until: null }),
        "Lena Okafor confirmed this at 14:30.",
        [],
      ],
      // Hum's clock is a little behind, or it can't be reached.
      [ok(commentEdit()), RAN_OUT, []],
      [{ kind: "unreachable" }, RAN_OUT, []],
    ] as const) {
      mock.timers.reset();
      mock.timers.enable({ apis: ["Date", "setTimeout"], now: new Date(NOW) });
      const page = onOrder(commentEdit(), async () => answer);
      page.show();
      mock.timers.setTime(ENDS + 1);
      page.show();
      await page.settle();
      const shown = screen(page.show());
      assert.ok(shown.includes(line), shown.join(" | "));
      assert.deepEqual(labels(page.show()), []);
      await page.settle();
      assert.deepEqual(page.calls, ["detail"]);
      assert.deepEqual(page.sync, done);
      assert.deepEqual(page.told, []);
    }
  });

  it("keeps waiting on a confirm sent in time, then keeps its Undo", async () => {
    const page = onOrder();
    page.press("Confirm");
    mock.timers.setTime(ENDS + 5_000);
    const shown = screen(page.show());
    assert.ok(!shown.includes(RAN_OUT), shown.join(" | "));
    assert.equal(button(page.show(), "Confirm").props.onPress, undefined);
    await page.answer(ok(inUndo(commentEdit())));
    assert.ok(
      screen(page.show()).includes("Priya Nair confirmed this at 14:42."),
    );
    assert.equal(page.told[0]?.action !== undefined, true);
    assert.equal(page.sent().length, 1);
    // Undone after the deadline, Hum closes it.
    page.told[0]?.action?.onPress();
    await page.answer(ok(closed()));
    assert.ok(screen(page.show()).includes(RAN_OUT));
    assert.deepEqual(page.calls, [
      'confirm {"seen":{"number":1}}',
      "undo undefined",
    ]);
  });

  it("shows Hum's refusal of a confirm that reached it late", async () => {
    const page = onOrder();
    page.press("Confirm");
    mock.timers.setTime(ENDS + 5_000);
    page.show();
    await page.answer(
      refused({ error: "comment_edit_window", proposal: closed() }),
    );
    assert.ok(screen(page.show()).includes(RAN_OUT));
    assert.equal(page.told[0]?.text, RAN_OUT);
    assert.equal(page.sent().length, 1);
  });

  it("doesn't say nothing changed when the answer to a confirm sent in time was lost", async () => {
    const page = onOrder();
    page.press("Confirm");
    mock.timers.setTime(ENDS + 5_000);
    page.show();
    await page.answer({ kind: "unreachable" });
    const shown = screen(page.show());
    assert.ok(shown.includes(UNSURE), shown.join(" | "));
    assert.ok(!shown.includes(RAN_OUT));
    assert.ok(!shown.includes("[Confirm]") && !shown.includes("[Reject]"));
    assert.deepEqual(page.sync, ["sync"]);
    // The next read says it still waited, so nothing was saved.
    page.state.views = [commentEdit()];
    assert.ok(screen(page.show()).includes(RAN_OUT));
    assert.equal(page.sent().length, 1);
  });

  it("says it ran out with no connection, and to a reader who couldn't decide", () => {
    for (const [view, over] of [
      [commentEdit(), { online: false, offlineSince: NOW }],
      [commentEdit({ may_decide: false }), {}],
    ] as const) {
      const asked: string[] = [];
      mock.timers.setTime(NOW);
      const show = proposal(
        view,
        { ...over, onLapsed: () => asked.push("lapsed") },
        { extra: wired },
      );
      assert.ok(!screen(show()).includes(RAN_OUT));
      mock.timers.setTime(ENDS + 1);
      const shown = screen(show());
      assert.equal(shown.at(-1), RAN_OUT);
      assert.ok(!shown.some((line) => line.startsWith("Can be confirmed")));
      assert.equal(asked.length, "online" in over ? 0 : 1);
    }
  });

  it("keeps a reason being typed, and lets Hum answer the Reject", async () => {
    const page = onOrder();
    page.press("Reject");
    const field = () =>
      fieldNamed(page.show(), "Reason, required, Plant Copilot gets this back");
    write(field(), "The words are wrong");
    mock.timers.setTime(ENDS + 1);
    page.show();
    await page.settle();
    assert.equal(field().props.value, "The words are wrong");
    assert.ok(!screen(page.show()).includes("[Confirm]"));
    tap(button(page.show(), "Reject"));
    assert.ok(!screen(page.show()).includes("[Confirm]"));
    await page.answer(
      refused({
        error: "already_decided",
        state: "closed",
        decided: { by_name: null, at: new Date().toISOString() },
        closed_as: "comment_edit_window",
      } as AgentProposalError),
    );
    assert.ok(screen(page.show()).includes(RAN_OUT));
    assert.deepEqual(page.sent(), ['reject "The words are wrong"']);
  });

  it("leaves every other proposal as it was", () => {
    for (const view of [start(), hold(), comment(), change()]) {
      mock.timers.setTime(NOW);
      const show = proposal(view, {}, { extra: wired });
      const before = screen(show());
      mock.timers.setTime(ENDS + 60 * 60_000);
      assert.deepEqual(screen(show()), before);
      assert.ok(before.includes("[Confirm]"));
    }
    const withdrawn = commentEdit({
      state: "closed",
      closed_as: "comment_withdrawn",
    });
    mock.timers.setTime(ENDS + 1);
    assert.match(
      lines(withdrawn, {}, { extra: wired }).at(-1) ?? "",
      /^The comment was withdrawn/,
    );
  });
});

it("draws views Hum's own reader accepts", () => {
  for (const view of [start(), waiting(), hold(), comment(), commentEdit()])
    assert.equal(parseAgentProposalView(view).kind, view.kind);
});
