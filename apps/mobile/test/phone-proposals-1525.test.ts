import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import {
  AGENT_WRITES_HEADER,
  type AgentProposalError,
  type AgentProposalView,
  parseAgentProposalView,
  UNDO_MS,
} from "@hum/session";
import { agentProposalsApi } from "../src/agent-proposals/api.ts";
import {
  proposalsWaiting,
  queueRowView,
} from "../src/agent-proposals/model.ts";
import { proposalQueue } from "../src/agent-proposals/queue-store.ts";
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
  screen,
  tap,
  write,
} from "./inbox-screen.ts";
import {
  agent,
  block,
  change,
  files,
  proposalPage,
  queue,
  queueRow,
  stands,
  withLost,
} from "./proposals-1352.ts";

// A program's meter reading (#1472) and new request (#1475) in the phone's
// proposals (#1525): the screens are drawn from their shipped source.

mock.timers.enable({ apis: ["Date", "setTimeout"], now: new Date(NOW) });

const DAY = 24 * 60;
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();
const value = (v: string | number) => ({ value: v, names: [] });
const row = (
  field: AgentProposalView["rows"][number]["field"],
  proposed: string | number,
): AgentProposalView["rows"][number] => ({
  field,
  base: null,
  now: null,
  proposed: value(proposed),
  changed_since: null,
  saved: null,
  outcome: null,
});
const lineWatch = {
  ...agent,
  id: "ag-2",
  name: "Line Watch",
  kind: "integration" as const,
  acting_role: "Technician" as const,
};

/** 1,020 hr read three hours ago, on a meter that read 1,000 hr two days ago. */
const reading = (
  over: Partial<AgentProposalView> = {},
  hours = 1020,
): AgentProposalView =>
  change({
    id: "p-7",
    kind: "meter_reading",
    agent: lineWatch,
    record: {
      id: "as-3",
      code: "AST-0304",
      title: "Capper 3",
      status: "in_service",
      target: "asset",
    },
    rows: [
      row("meter_id", "m-1"),
      row("value", hours),
      row("recorded_at", ago(180)),
    ],
    reason: "Read from the line controller.",
    sources: [],
    cited: false,
    needs: { roles: ["Technician"], site_code: "D02" },
    seen: { history: 4 },
    reading: {
      meter: {
        id: "m-1",
        name: "Run hours",
        kind: "hours",
        unit: "hr",
        flag_multiple: 10,
        recent_confirmed: [
          {
            id: "r-1",
            value: 1000,
            at: ago(2 * DAY),
            adjustment: 0,
            reset: false,
          },
        ],
      },
      last: { value: 1000, at: ago(2 * DAY) },
      changed: false,
    },
    ...over,
  });

const request = (over: Partial<AgentProposalView> = {}): AgentProposalView =>
  change({
    id: "p-8",
    kind: "request_create",
    agent: lineWatch,
    record: null,
    place: {
      asset: { id: "as-4", code: "M-304", name: "Drive Motor" },
      location: { id: "l-1", code: null, name: "Line 3" },
      path: ["Riverside Plant", "Line 3"],
    },
    rows: [row("description", "Bearing is running hot")],
    reason: "Vibration rose for an hour.",
    sources: [],
    cited: false,
    needs: { roles: ["Technician"], site_code: "D02" },
    seen: {},
    ...over,
  });

const readingRow = queueRow({
  id: "p-7",
  kind: "meter_reading",
  record: { id: "as-3", code: "AST-0304", title: "Capper 3" },
  fields: ["meter_id", "value", "recorded_at"],
  meter_name: "Run hours",
  agent: { id: "ag-2", name: "Line Watch", kind: "integration" },
});
const requestRow = queueRow({
  id: "p-8",
  kind: "request_create",
  record: null,
  place_name: "M-304",
  fields: ["description"],
  agent: { id: "ag-1", name: "Plant Copilot", kind: "agent" },
});

/** Lets a field be left: the page it would scroll isn't drawn. */
const revealField = {};
const fields = {
  ...stands,
  RevealField: revealField,
  useContext: (context: unknown) =>
    context === revealField ? press : undefined,
};

const proposal = (
  view: AgentProposalView,
  over: Record<string, unknown> = {},
  look: Look = {},
) => {
  const drawn = stage("agent-proposals/ProposalBlock.tsx", "ProposalBlock", {
    ...look,
    extra: fields,
    more: files,
  });
  return (more: Record<string, unknown> = {}) =>
    drawn({ ...block, view, ...over, ...more });
};

const head = [
  "Integration",
  "Line Watch",
  "proposed 11:30 · acting as Technician at D02",
];
const support = [
  "No sources given",
  "No support given. Check the change yourself before you confirm.",
];
const buttons = [
  "[Confirm]",
  "[Edit]",
  "[Reject]",
  "Nothing saved until you confirm",
];
const readingLines = [
  "Meter",
  "Run hours",
  "Last reading",
  "1,000 hr",
  "30 Nov 14:30",
  "New reading",
  "1,020 hr",
  "2 Dec 11:30",
];
const OFFLINE =
  "No connection since 14:30. You can read proposals. Confirm, Edit and Reject come back when you reconnect, so a decision is never made on old data.";
const FLAGGED =
  "80 hr in 1.9 days. An hour meter can’t run more than 24 hours a day. If you confirm it, it’s saved as flagged and doesn’t count towards due points until someone checks it.";

const refused = (error: AgentProposalError) => ({ kind: "refused", error });
const ok = (proposal: AgentProposalView, more: object = {}) => ({
  kind: "ok",
  value: { proposal, ...more },
});

describe("what the phone asks Hum for", () => {
  const asked = async (answer: { status: number; body: unknown }) => {
    const sent: (string | null)[] = [];
    const api = agentProposalsApi("https://hum.test", "t-1", {
      fetch: async (_url, init) => {
        sent.push(new Headers(init.headers).get(AGENT_WRITES_HEADER));
        return new Response(JSON.stringify(answer.body), {
          status: answer.status,
        });
      },
    });
    const list = await api.queue("s-1");
    await api.detail("p-7");
    await api.onRecord("asset", "as-3");
    return { sent, list, api };
  };

  it("names every later kind it draws, and no other", async () => {
    const { sent } = await asked({ status: 200, body: { proposals: [] } });
    assert.deepEqual(
      sent,
      Array(3).fill(
        "meter_reading,comment,comment_edit,comment_withdraw,status_move,request_create",
      ),
    );
  });

  it("reads an older Hum's list, which knows neither kind nor a program's kind", async () => {
    const { list } = await asked({
      status: 200,
      body: { proposals: [queueRow()] },
    });
    assert.ok(list.kind === "ok");
    assert.deepEqual(
      list.value.proposals.map((r) => [r.kind, r.agent.kind]),
      [["change", undefined]],
    );
  });

  it("reads an ended session as no answer, so nothing counts as decided", async () => {
    const { api } = await asked({
      status: 401,
      body: { error: "session_ended" },
    });
    assert.deepEqual(await api.confirm("p-7", { seen: {} }), {
      kind: "unreachable",
    });
  });
});

describe("the list", () => {
  it("shows both kinds with what they'd change and who proposed them", () => {
    for (const look of looks) {
      const opened: unknown[] = [];
      const drawn = stage(
        "agent-proposals/ProposalsList.tsx",
        "ProposalsList",
        { ...look, extra: stands, more: files },
      )({
        proposals: queue([readingRow, requestRow]),
        siteName: "Riverside Plant",
        onOpen: (target: unknown) => opened.push(target),
      });
      const rows = [
        "AST-0304, Capper 3, New reading, Run hours, Integration Line Watch · 3 h",
        "New request on M-304, What’s wrong, Plant Copilot · 3 h",
      ];
      for (const label of rows) tap(button(drawn, label));
      assert.deepEqual(opened, [
        {
          kind: "record",
          target: "asset",
          proposalId: "p-7",
          recordId: "as-3",
          code: "AST-0304",
        },
        { kind: "create", proposalId: "p-8" },
      ]);
      inside(drawn);
    }
    assert.equal(queueRowView(requestRow, NOW).newChip, false);
  });

  it("keeps the list with no signal, and drops it with the role", async () => {
    let answer: unknown = {
      kind: "ok",
      value: { proposals: [readingRow, requestRow] },
    };
    const store = proposalQueue({
      api: { queue: async () => answer } as never,
      siteId: "s-1",
    });
    await store.refresh();
    answer = { kind: "unreachable" };
    await store.refresh();
    assert.equal(proposalsWaiting(store.state())?.count, 2);
    answer = refused({ error: "role_refused" });
    await store.refresh();
    assert.equal(proposalsWaiting(store.state()), null);
  });
});

describe("a proposed reading", () => {
  const cases: [
    string,
    AgentProposalView,
    Record<string, unknown>,
    string[],
  ][] = [
    ["waits", reading(), {}, [...head, ...readingLines, ...buttons]],
    [
      "would be flagged",
      reading({}, 1080),
      {},
      [...head, FLAGGED, ...readingLines.with(6, "1,080 hr"), ...buttons],
    ],
    [
      "came back, and a newer reading arrived",
      reading({
        returned_as: "flag_changed",
        reading: {
          ...(reading().reading as NonNullable<AgentProposalView["reading"]>),
          changed: true,
        },
      }),
      {},
      [
        ...head,
        "This was confirmed but not saved: something else changed on the meter first, and Hum now checks this reading differently. It’s waiting again.",
        ...readingLines.toSpliced(5, 0, "Changed"),
        ...buttons,
      ],
    ],
    [
      "has no reading before it",
      reading({
        reading: {
          ...(reading().reading as NonNullable<AgentProposalView["reading"]>),
          last: null,
        },
      }),
      {},
      [
        ...head,
        ...readingLines.toSpliced(3, 2, "No confirmed reading yet"),
        ...buttons,
      ],
    ],
    [
      "is offline",
      reading(),
      { online: false, offlineSince: NOW },
      [...head, ...readingLines, OFFLINE],
    ],
    [
      "is read by someone who can't decide",
      reading({ may_decide: false }, 1080),
      {},
      [
        ...head,
        FLAGGED.replace("If you confirm it", "If it’s confirmed"),
        ...readingLines.with(6, "1,080 hr"),
        "Only a Technician at D02 can confirm this. It waits for Priya Nair.",
      ],
    ],
    [
      "was edited and confirmed",
      reading({
        state: "edited",
        decided: { by_name: "Priya Nair", at: ago(0) },
        rows: [
          row("meter_id", "m-1"),
          { ...row("value", 1020), saved: value(1018), outcome: "edited" },
          row("recorded_at", ago(180)),
        ],
      }),
      {},
      [
        ...head,
        ...readingLines.with(6, "1,018 hr"),
        "Edited · Line Watch proposed 1,020 hr",
        "Priya Nair confirmed this at 14:30.",
      ],
    ],
  ];
  for (const [name, view, over, lines] of cases)
    it(name, () => {
      for (const platform of platforms) {
        const shown = screen(proposal(view, over, { platform })()).filter(
          (line) =>
            !line.startsWith("No s") &&
            line !== "Why: Read from the line controller.",
        );
        assert.deepEqual(shown, lines, platform);
      }
    });

  it("fits every look, with a long meter name", () => {
    const long = reading({}, 1080);
    if (long.reading)
      long.reading.meter.name =
        "Main hydraulic power unit run hours since last overhaul";
    for (const look of looks) inside(proposal(long, {}, look)());
  });

  it("lets a person change the value only, says why one can't be saved, and flags what they typed", () => {
    const sent: unknown[] = [];
    const show = proposal(reading(), {
      onConfirm: (pick: { edits: unknown }) => sent.push(pick.edits),
    });
    tap(button(show(), "Edit"));
    assert.equal(all(show(), "TextInput").length, 1);
    const field = () => fieldNamed(show(), "New reading, hr");
    write(field(), "10x");
    (field().props.onBlur as () => void)();
    assert.ok(
      screen(show()).includes("Use numbers only, like 14,298."),
      screen(show()).join(" | "),
    );
    assert.equal(button(show(), "Save and confirm").props.onPress, undefined);
    write(field(), "1,080");
    show();
    mock.timers.tick(500);
    assert.ok(screen(show()).includes(FLAGGED));
    assert.ok(screen(show()).includes("Edited · Line Watch proposed 1,020 hr"));
    tap(button(show(), "Save and confirm"));
    assert.deepEqual(sent, [{ value: 1080 }]);
  });
});

describe("a proposed request", () => {
  it("shows what it is on and what's wrong, with no urgency to pick", () => {
    for (const look of looks) {
      const drawn = proposal(request(), {}, look)();
      assert.deepEqual(screen(drawn), [
        ...head,
        "On",
        "M-304 · Drive Motor",
        "What’s wrong",
        "Bearing is running hot",
        "Why: Vibration rose for an hour.",
        ...support,
        ...buttons,
      ]);
      inside(drawn);
    }
  });

  it("won't send words that are missing or too long", () => {
    const sent: unknown[] = [];
    const show = proposal(request(), {
      onConfirm: (pick: { edits: unknown }) => sent.push(pick.edits),
    });
    tap(button(show(), "Edit"));
    const field = () => fieldNamed(show(), "What’s wrong");
    for (const text of ["  ", "a".repeat(2001)]) {
      write(field(), text);
      (field().props.onBlur as () => void)();
      assert.ok(
        screen(show()).includes("Say what’s wrong, in up to 2,000 characters."),
      );
      assert.equal(button(show(), "Save and confirm").props.onPress, undefined);
    }
    write(field(), " Bearing is hot and loud ");
    tap(button(show(), "Save and confirm"));
    assert.deepEqual(sent, [{ description: "Bearing is hot and loud" }]);
  });

  const page = async (
    api: Record<string, unknown>,
    props: Record<string, unknown> = {},
  ) => {
    let left = 0;
    const opened = proposalPage(
      "agent-proposals/CreatePreview.tsx",
      "CreatePreview",
      { detail: async () => ok(request()), ...api },
      {
        proposalId: "p-8",
        priorityOf: () => null,
        onOpenWorkOrder: press,
        onOpenRecord: press,
        onDone: () => {
          left += 1;
        },
        ...props,
      },
    );
    opened.show();
    await opened.settle();
    return { ...opened, left: () => left };
  };
  const labels = (shown: Awaited<ReturnType<typeof page>>) =>
    pressable(shown.show()).map((p) => p.props.label);
  const made = ok(request({ state: "confirmed", final: true }), {
    record: { target: "request", id: "rq-9", code: "M-304" },
  });

  it("is sent once, however often Confirm is pressed, and opens for a person who triages", async () => {
    let calls = 0;
    const opened: unknown[] = [];
    const shown = await page(
      {
        confirm: async () => {
          calls += 1;
          return made;
        },
      },
      { onOpenRequest: (r: { id: string }) => opened.push(r.id) },
    );
    assert.equal(screen(shown.show())[0], "New request on M-304");
    const confirm = button(shown.show(), "Confirm");
    tap(confirm);
    tap(confirm);
    await shown.settle();
    assert.equal(calls, 1);
    assert.deepEqual(
      shown.told.map((toast) => toast.text),
      ["Request sent to triage"],
    );
    shown.told[0]?.action?.onPress();
    assert.deepEqual(opened, ["rq-9"]);
    assert.equal(shown.left(), 1);
  });

  it("offers no way to open it to a person whose Inbox holds no requests", async () => {
    const shown = await page({ confirm: async () => made });
    shown.press("Confirm");
    await shown.settle();
    assert.equal(shown.told[0]?.text, "Request sent to triage");
    assert.equal(shown.told[0]?.action, undefined);
  });

  it("says why Hum sent nothing, and keeps the choice open", async () => {
    for (const [error, line] of [
      ["request_paused", "Requests are paused for this asset or location"],
      ["request_place_missing", "This asset or location was removed"],
    ] as const) {
      const shown = await page({ confirm: async () => refused({ error }) });
      shown.press("Confirm");
      await shown.settle();
      assert.ok(screen(shown.show()).some((text) => text.startsWith(line)));
      assert.ok(labels(shown).includes("Reject"));
    }
  });

  it("says a person's role changed, and leaves", async () => {
    const shown = await page({
      confirm: async () => refused({ error: "role_refused" }),
    });
    shown.press("Confirm");
    await shown.settle();
    assert.equal(
      shown.told[0]?.text,
      "Your roles here changed, so nothing was saved.",
    );
    assert.deepEqual(shown.calls, ["sync"]);
    assert.equal(shown.left(), 1);
  });

  it("takes its buttons away when a fresh read is refused", async () => {
    let gone = false;
    const shown = await page({
      detail: async () =>
        gone ? refused({ error: "role_refused" }) : ok(request()),
      confirm: async () =>
        refused({ error: "invalid", field: "reason", problem: "required" }),
    });
    gone = true;
    shown.press("Confirm");
    await shown.settle();
    assert.deepEqual(labels(shown), ["Try again"]);
  });
});

describe("deciding a reading on its asset", () => {
  const onAsset = (api: Record<string, unknown>) => {
    const state = withLost({
      views: [reading()],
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
      { detail: async () => ok(reading()), ...api },
      { state, code: "AST-0304" },
    );
    return { state, page };
  };
  const pending = ok(
    reading({
      state: "confirmed",
      decided: { by_name: "Priya Nair", at: ago(0) },
      undo_until: new Date(NOW + UNDO_MS).toISOString(),
    }),
  );

  it("sends what the person saw once, then offers Undo", async () => {
    const sent: unknown[] = [];
    const { page } = onAsset({
      confirm: async (...args: unknown[]) => {
        sent.push(args);
        return pending;
      },
      undo: async () => ok(reading()),
    });
    const confirm = button(page.show(), "Confirm");
    tap(confirm);
    tap(confirm);
    await page.settle();
    assert.deepEqual(sent, [["p-7", { seen: { history: 4 } }]]);
    assert.equal(
      page.told[0]?.text,
      "Confirmed the reading for Run hours on AST-0304",
    );
    page.told[0]?.action?.onPress();
    await page.settle();
    button(page.show(), "Confirm");
  });

  it("says why a confirm came back once its Undo closed, even after the person left", async () => {
    const { page } = onAsset({
      confirm: async () => pending,
      detail: async () => ok(reading({ returned_as: "role_refused" })),
    });
    page.press("Confirm");
    await page.settle();
    page.leave();
    mock.timers.tick(UNDO_MS * 2);
    await page.settle();
    assert.equal(
      page.told.at(-1)?.text,
      "AST-0304: Line Watch’s proposal wasn’t saved. Your role can’t make this change here any more, so it’s waiting again.",
    );
  });

  it("shows a newer reading for the person to decide on again", async () => {
    const moved = reading();
    if (moved.reading)
      moved.reading = {
        ...moved.reading,
        last: { value: 1010, at: ago(30) },
        changed: true,
      };
    const { page } = onAsset({
      confirm: async () =>
        refused({ error: "proposal_changed", proposal: moved }),
    });
    page.press("Confirm");
    await page.settle();
    const lines = screen(page.show());
    assert.ok(lines.includes("1,010 hr") && lines.includes("Changed"));
    assert.ok(lines.includes("[Confirm]"));
    assert.deepEqual(page.told, []);
  });

  it("closes with its retired asset", async () => {
    const { page } = onAsset({
      confirm: async () =>
        refused({
          error: "asset_retired",
          proposal: reading({ state: "closed", closed_as: "retired" }),
        }),
    });
    page.press("Confirm");
    await page.settle();
    assert.ok(!screen(page.show()).includes("[Confirm]"));
    assert.match(page.told[0]?.text ?? "", /^AST-0304 is Retired/);
  });
});

it("draws views Hum's own reader accepts", () => {
  for (const view of [reading(), request()])
    assert.equal(parseAgentProposalView(view).kind, view.kind);
});
