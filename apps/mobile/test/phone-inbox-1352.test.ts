import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { t } from "@hum/i18n/mobile";
import * as session from "@hum/session";
import { humTheme } from "@hum/tokens";
import { type InboxItem, reviewOf } from "../src/inbox/model.ts";
import { type Look, platforms, stage, styleOf } from "./draw-part.ts";
import {
  choice,
  clash,
  copy,
  decision,
  emptyInbox,
  files,
  late,
  NOW,
  notApplied,
  phone,
  refusal,
  settledFirst,
  ZONE,
} from "./inbox-1352.ts";
import {
  around,
  button,
  fieldNamed,
  has,
  inside,
  isTarget,
  looks,
  paint,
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
  credited,
  LINE,
  markFile,
  markStands,
  uncredited,
} from "./program-mark.ts";
import { h } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// The Inbox and its requests to decide of #1352, drawn from their shipped
// source: DESIGN.md "Inbox and requests to decide", Phones.

mock.timers.enable({
  apis: ["Date", "setTimeout", "setInterval"],
  now: new Date(NOW),
});

/** One part of the Inbox on screen, and what its buttons sent. */
function open(name: string, props: Record<string, unknown>, look: Look = {}) {
  const calls: unknown[][] = [];
  const note =
    (what: string) =>
    (...given: unknown[]) =>
      void calls.push([what, ...given]);
  const staged = stage("inbox/InboxTab.tsx", name, {
    extra: phone,
    more: files,
    ...look,
  });
  const given = {
    now: NOW,
    deviceId: "d1",
    timeZone: ZONE,
    locationTree: { nodes: new Map() },
    siteName: "North site",
    show: (value: unknown) => String(value ?? ""),
    onChanged: () => {},
    leave: (onLeave: () => void) => onLeave(),
    onDone: note("done"),
    onOpen: note("open"),
    actions: {
      settle: (_: unknown, ...rest: unknown[]) =>
        calls.push(["settle", ...rest]),
      undo: note("undo"),
      discard: note("discard"),
      resend: note("resend"),
      openRecord: note("record"),
      decide: (_: unknown, what: unknown) => calls.push(["decide", what]),
      undoDecision: note("undoDecision"),
    },
    ...props,
  };
  return { calls, show: () => staged(given) };
}

const entered = "Your choice, both values and your name go in the audit trail.";
const head = ["AST-0304", "Main pump", "[Open asset]", "Needs review"];
const order = ["WO-0088", "Replace the belt", "[Open work order]"];

describe("a clash on a phone", () => {
  const device = [
    "On this phone",
    "Device",
    "Main pump west",
    "Marta Reyes",
    "Made 13:12 on the device · no signal",
    "Reached Hum 13:40",
    "Was Pump",
  ];
  const server = [
    "Already in Hum",
    "Server",
    "Main pump east",
    "Ola Berg · 13:20",
    "Was Pump",
  ];

  it("stacks the two sides, each with the button that keeps it", () => {
    for (const platform of platforms) {
      const { calls, show } = open(
        "ClashSheet",
        { item: clash() },
        { platform },
      );
      assert.deepEqual(screen(show()), [
        ...head,
        "Name was changed in two places",
        "Nothing changes until someone chooses.",
        ...device,
        "[Keep device]",
        ...server,
        "[Keep server]",
        "[Neither is right? Enter corrected value]",
        entered,
      ]);
      tap(button(show(), "Keep device"));
      tap(button(show(), "Keep server"));
      assert.deepEqual(calls, [
        ["settle", "device"],
        ["settle", "server"],
      ]);
    }
  });

  it("draws the two sides alike: neither is marked, filled or put forward", () => {
    for (const look of looks) {
      const drawn = open("ClashSheet", { item: clash() }, look).show();
      const sides = [
        ["Keep device", "Main pump west"],
        ["Keep server", "Main pump east"],
      ].map(([keep, value]) => {
        const act = button(drawn, keep as string);
        assert.equal(paint(drawn, keep as string, look.scheme), "outlined");
        isTarget(act, look.platform);
        assert.equal(frame(act.node).height >= 48, true);
        const card = around(
          drawn,
          act,
          (p) => typeName(p) === "View" && Boolean(styleOf(p).borderRadius),
        );
        const words22 = words(drawn, value as string);
        assert.ok(has(card, words22), "the button is inside its own side");
        set(words22, "22/28", "600");
        return { card, act };
      });
      const [first, second] = sides.map(({ card }) => styleOf(card));
      assert.deepEqual(first, second);
      const [a, b] = sides.map(({ card }) => frame(card.node));
      assert.ok(
        a && b && a.x === b.x && a.width === b.width && b.y >= a.y + a.height,
      );
      const [keepA, keepB] = sides.map(({ act }) => frame(act.node));
      assert.equal(keepA?.width, keepB?.width);
      inside(drawn);
    }
  });

  it("marks the parts of a code that differ in both sides alike", () => {
    const item = clash({ field: "serial_number", client_value: "SN-5501" });
    const drawn = open("ClashSheet", {
      item: { ...item, now: { ...item.now, value: "SN-5510" } },
    }).show();
    const marked = (value: string) => {
      const found: { text: string; style: unknown }[] = [];
      const read = (el: unknown): void => {
        if (Array.isArray(el)) {
          for (const child of el) read(child);
          return;
        }
        const props = (el as { props?: Record<string, unknown> } | null)?.props;
        if (props?.style)
          found.push({ text: String(props.children), style: props.style });
        else if (props) read(props.children);
      };
      read(words(drawn, value).props.children);
      return found;
    };
    const style = {
      backgroundColor: humTheme.light.focusBg,
      textDecorationLine: "underline",
    };
    assert.deepEqual(marked("SN-5501"), [{ text: "01", style }]);
    assert.deepEqual(marked("SN-5510"), [{ text: "10", style }]);
    assert.equal(
      words(drawn, "SN-5501").props.accessibilityLabel,
      session.spokenText("SN-5501"),
    );
  });

  it("types a corrected value under the sides, with one filled button", () => {
    const { calls, show } = open("ClashSheet", { item: clash() });
    tap(button(show(), "Neither is right? Enter corrected value"));
    assert.deepEqual(screen(show()).slice(-6), [
      "[Keep server]",
      `<Name: ${clash().now.value}>`,
      copy.correctedHelp,
      `[${copy.saveCorrected}]`,
      "[Cancel]",
      entered,
    ]);
    const drawn = show();
    assert.deepEqual(
      pressable(drawn)
        .map((p) => String(p.props.label))
        .filter((label) => paint(drawn, label, "light") === "filled"),
      [copy.saveCorrected],
    );
    write(fieldNamed(drawn, "Name"), " ");
    tap(button(show(), copy.saveCorrected));
    assert.deepEqual(calls, []);
    assert.ok(screen(show()).includes(copy.correctedProblem));
    write(fieldNamed(show(), "Name"), "Main pump, west side");
    assert.ok(!screen(show()).includes(copy.correctedProblem));
    tap(button(show(), copy.saveCorrected));
    assert.deepEqual(calls, [["settle", "corrected", "Main pump, west side"]]);
  });

  it("says what was kept, with Undo while there is time", () => {
    const { calls, show } = open("ClashSheet", { item: clash({}, choice()) });
    assert.deepEqual(screen(show()), [
      ...head,
      "Name was changed in two places",
      "Nothing changes until someone chooses.",
      ...device,
      ...server,
      copy.chosenWaiting,
      "[Undo]",
      entered,
    ]);
    tap(button(show(), "Undo"));
    assert.equal(calls[0]?.[0], "undo");
  });
});

describe("a change that was not applied", () => {
  const sheet = (discardOnly: boolean, over = {}, look: Look = {}) =>
    open("NotAppliedSheet", { item: notApplied(over), discardOnly }, look);

  it("gives the reason first, then what was entered as plain text", () => {
    for (const platform of platforms)
      for (const discardOnly of [false, true])
        assert.deepEqual(screen(sheet(discardOnly, {}, { platform }).show()), [
          ...head,
          "Your change to name wasn’t applied",
          "Hum couldn’t save this asset change as it was entered.",
          "What you entered",
          "Name, Main pump, north side",
          "Drop your change. Hum keeps what it has.",
          "[Discard]",
          "Only you see this item. Your choice and the reason go in the audit trail.",
        ]);
  });

  it("lists a refused follow-up's own words, not its fields, and where the rest went (#1701)", () => {
    const item = {
      ...notApplied(
        { reason: "invalid", detail: "checklist_finding_linked" },
        {
          table: "work_order",
          op: "create",
          fields: { asset_id: "0a1b-raw", urgency: "high", title: "Guard" },
        },
      ),
      record: null,
      lines: [
        { field: "Title", was: null, now: "Guard" },
        { field: "Urgency", was: null, now: "High" },
      ],
      movedTo: "WO-1060",
    };
    for (const look of looks)
      assert.deepEqual(
        screen(
          open("NotAppliedSheet", { item, discardOnly: false }, look).show(),
        ),
        [
          "Needs review",
          "This work order wasn’t added",
          "Another work order answered this step first.",
          "What you entered",
          "Title, Guard",
          "Urgency, High",
          "What you recorded on it moved to WO-1060.",
          "Drop your change. Hum keeps what it has.",
          "[Discard]",
          copy.notAppliedFooter,
        ],
      );
  });

  /** A refused follow-up, or an entry on it, whose job the person chooses. */
  const choosable = (look: Look = {}, entry = false) => {
    const hour = refusal(
      { reason: "unknown_record" },
      {
        change_id: "h1",
        table: "work_order_time",
        record_id: "t1",
        op: "create",
        fields: {
          kind: "manual",
          started_at: "2026-12-02T18:00:00.000Z",
          ended_at: "2026-12-02T19:00:00.000Z",
        },
      },
    );
    const change = entry
      ? hour.change
      : { table: "work_order", op: "create", fields: { title: "Guard" } };
    const item = {
      ...notApplied(
        entry
          ? { reason: "unknown_record" }
          : { reason: "invalid", detail: "checklist_finding_decided" },
        change,
      ),
      record: null,
      ...(entry
        ? {}
        : { lines: [{ field: "Title", was: null, now: "Guard" }] }),
      move: {
        entries: [hour],
        destinations: [],
        choose: {
          order_id: "0a1b-draft",
          site_id: "s1",
          source_id: "0a1b-inspection",
          step_id: "0a1b-step",
        },
      },
    };
    const jobs = [
      { id: "0a1b-60", code: "WO-1060", title: "Refit guard", title_by: null },
      { id: "0a1b-61", code: "WO-1061", title: "Grease chain", title_by: null },
    ];
    const world = { jobs, moved: [] as unknown[][], focused: 0, done: 0 };
    const seen = {} as Record<string, Record<string, unknown>>;
    const part = (name: string) => (p: Record<string, unknown>) => {
      seen[name] = p;
      return h("View", { children: p.children ?? [] });
    };
    const staged = stage("inbox/InboxTab.tsx", "NotAppliedSheet", {
      ...look,
      extra: {
        ...phone,
        FormSheet: part("sheet"),
        OptionSheet: part("options"),
        AccessibilityInfo: {
          sendAccessibilityEvent: () => {
            world.focused++;
          },
        },
      },
      more: files,
    });
    const show = (discardOnly = false) => {
      for (const key of Object.keys(seen)) delete seen[key];
      return staged({
        item,
        discardOnly,
        timeZone: ZONE,
        show: (value: unknown) => String(value ?? ""),
        onChanged: () => {},
        leave: (onLeave: () => void) => onLeave(),
        onDone: () => {
          world.done++;
        },
        actions: {
          jobsToChoose: () => world.jobs,
          move: (...given: unknown[]) => world.moved.push(given),
          discard: () => {},
        },
      });
    };
    /** Presses what a stand-in part was given. */
    const run = (name: string, what: string, ...given: unknown[]) => {
      const props = seen[name];
      assert.ok(props, name);
      (props[what] as (...given: unknown[]) => void)(...given);
    };
    const confirm = () =>
      seen.sheet?.confirm as {
        label: string;
        disabled: boolean;
        onPress: () => void;
      };
    const field = (name = "Work order") => {
      const found = pressable(show()).find((p) =>
        String(p.props.label).startsWith(`${name}, `),
      );
      assert.ok(found, name);
      return found;
    };
    const pick = (id: string) => {
      tap(field());
      show();
      run("options", "onPick", id);
    };
    return { world, seen, show, run, confirm, field, pick };
  };

  it("offers the choice of a job when a reason came first, and none to who may only discard (#1701)", () => {
    for (const look of [
      ...looks,
      ...platforms.map((platform) => ({
        platform,
        scheme: "light" as const,
        fontScale: 3.1,
        width: 320,
      })),
    ])
      for (const entry of [false, true]) {
        const { show, seen } = choosable(look, entry);
        const drawn = show();
        const said = screen(drawn);
        assert.ok(said.includes(copy.chooseWorkHelp(!entry)), said.join());
        assert.ok(!said.join().includes("0a1b"));
        assert.ok(!said.includes(copy.noMove));
        const press = button(drawn, copy.chooseWork);
        assert.equal(paint(drawn, copy.chooseWork, look.scheme), "filled");
        isTarget(press, look.platform);
        inside(drawn);
        assert.equal(seen.sheet, undefined, "nothing opens by itself");
        assert.ok(!screen(show(true)).includes(`[${copy.chooseWork}]`));
      }
  });

  it("names the chosen job before Move, sends what was recorded there once, and closes (#1701)", () => {
    for (const platform of platforms)
      for (const entry of [false, true]) {
        const { world, seen, show, run, confirm, field, pick } = choosable(
          { platform },
          entry,
        );
        tap(button(show(), copy.chooseWork));
        const open = show();
        assert.equal(seen.sheet?.title, copy.moveToChosen.title);
        assert.equal(seen.sheet?.wholeTitle, true);
        assert.ok(screen(open).includes(copy.moveToChosen.intro));
        assert.equal(confirm().disabled, true, "nothing is chosen for them");
        confirm().onPress();
        assert.deepEqual(world.moved, []);
        tap(field());
        show();
        assert.equal(seen.options?.selected, "");
        const listed = (seen.options?.options ?? []) as {
          label: string;
          detail: string;
        }[];
        assert.deepEqual(
          listed.map((o) => [o.label, o.detail]),
          [
            ["WO-1060", "Refit guard"],
            ["WO-1061", "Grease chain"],
          ],
        );
        run("options", "onClose");
        pick("0a1b-61");
        assert.equal(field().props.label, "Work order, WO-1061 · Grease chain");
        assert.equal(confirm().label, "Move");
        assert.equal(confirm().disabled, false);
        confirm().onPress();
        assert.deepEqual(world.moved, [[["h1"], "0a1b-61"]]);
        assert.equal(world.done, 1);
      }
  });

  it("changes nothing when the choice is left, and puts focus back on its button (#1701)", () => {
    const { world, seen, show, run, confirm, pick } = choosable();
    tap(button(show(), copy.chooseWork));
    show();
    pick("0a1b-60");
    show();
    run("sheet", "onClose");
    const drawn = show();
    assert.equal(seen.sheet, undefined);
    assert.deepEqual([world.moved, world.done, world.focused], [[], 0, 1]);
    // Opened again, the last choice isn't kept.
    tap(button(drawn, copy.chooseWork));
    show();
    assert.equal(confirm().disabled, true);
  });

  it("keeps a choice that went stale in view with why, and says when there is no job (#1701)", () => {
    const { world, show, run, confirm, field, pick } = choosable();
    tap(button(show(), copy.chooseWork));
    show();
    pick("0a1b-60");
    for (const left of [world.jobs.slice(1), []]) {
      world.jobs = left;
      const drawn = show();
      assert.equal(field().props.label, "Work order, WO-1060 · Refit guard");
      assert.ok(
        texts(drawn).some((p) => said(p) === copy.moveToChosen.gone("WO-1060")),
      );
      assert.equal(confirm().disabled, true);
      confirm().onPress();
    }
    assert.deepEqual(world.moved, []);
    run("sheet", "onClose");
    tap(button(show(), copy.chooseWork));
    const empty = screen(show());
    assert.ok(empty.includes(session.findingWords.noWork));
    assert.equal(confirm().disabled, true);
    assert.ok(
      empty.some((line) => /60 min added/.test(line)),
      "still here",
    );
  });

  it("names a stop's time on a refused follow-up as a time (#1701)", () => {
    const stop = notApplied(
      {},
      {
        table: "asset_downtime",
        op: "create",
        fields: { stopped_at: "2026-12-02T19:10:00.000Z", asset_id: "0a1b" },
      },
    ) as Extract<InboxItem, { kind: "not_applied" }>;
    const item = {
      ...stop,
      move: { entries: [stop.refusal], destinations: [], choose: null },
    };
    const shown = screen(
      open("NotAppliedSheet", { item, discardOnly: false }).show(),
    ).join();
    assert.match(shown, /13:10/);
    assert.doesNotMatch(shown, /T19:10|0a1b/);
    // Its row says what it is, not the job's name again.
    assert.ok(
      texts(open("InboxRow", { item }).show()).some(
        (p) => said(p) === "This downtime record wasn’t added",
      ),
    );
  });

  it("ends the change with an outlined button in red words", () => {
    for (const look of looks) {
      const { calls, show } = sheet(false, {}, look);
      const drawn = show();
      assert.equal(paint(drawn, "Discard", look.scheme), "outlined, red words");
      isTarget(button(drawn, "Discard"), look.platform);
      inside(drawn);
      tap(button(drawn, "Discard"));
      assert.deepEqual(calls, [["discard", "r1"], ["done"]]);
    }
  });

  it("corrects a value and sends it again, with one filled button", () => {
    const { calls, show } = sheet(false, { reason: "invalid" });
    assert.equal(paint(show(), copy.correctAndResend, "light"), "filled");
    tap(button(show(), copy.correctAndResend));
    assert.deepEqual(screen(show()).slice(-5), [
      "Name, Main pump, north side",
      "<Name: Main pump, north side>",
      `[${copy.resend}]`,
      "[Cancel]",
      copy.notAppliedFooter,
    ]);
    write(fieldNamed(show(), "Name"), "");
    tap(button(show(), copy.resend));
    assert.deepEqual(calls, []);
    assert.ok(screen(show()).includes(copy.correctedProblem));
    write(fieldNamed(show(), "Name"), "Main pump N");
    tap(button(show(), copy.resend));
    assert.deepEqual(calls, [
      ["resend", "r1", { name: "Main pump N" }],
      ["done"],
    ]);
  });

  it("leaves a correction of rejected work to the web, and keeps what was typed (#1523)", () => {
    const onWeb = t("mobile.approvals.planner");
    let rejected = true;
    const calls: unknown[][] = [];
    const actions = {
      correctedOnWeb: () => rejected,
      resend: (...sent: unknown[]) => void calls.push(sent),
      discard: () => {},
    };
    const { show } = open("NotAppliedSheet", {
      item: notApplied({ reason: "invalid" }),
      discardOnly: false,
      actions,
    });
    assert.ok(screen(show()).includes(onWeb));
    assert.ok(!screen(show()).includes(`[${copy.correctAndResend}]`));
    assert.ok(button(show(), copy.discard));
    rejected = false;
    tap(button(show(), copy.correctAndResend));
    write(fieldNamed(show(), "Name"), "Main pump N");
    const pressed = button(show(), copy.resend);
    rejected = true;
    tap(pressed);
    assert.deepEqual(calls, []);
    assert.ok(screen(show()).includes("<Name: Main pump N>"));
    assert.ok(screen(show()).includes(onWeb));
  });

  it("sends no comment again while its record isn't available, and keeps the words (#1701)", () => {
    let held = false;
    const calls: unknown[][] = [];
    const { show } = open("NotAppliedSheet", {
      item: notApplied({ reason: "invalid" }),
      discardOnly: false,
      actions: {
        held: () => held,
        resend: (...sent: unknown[]) => void calls.push(sent),
        discard: (...sent: unknown[]) => void calls.push(sent),
      },
    });
    tap(button(show(), copy.correctAndResend));
    write(fieldNamed(show(), "Name"), "Main pump N");
    const pressed = button(show(), copy.resend);
    held = true;
    tap(pressed);
    assert.deepEqual(calls, []);
    assert.ok(screen(show()).includes("<Name: Main pump N>"));
    assert.ok(screen(show()).includes(`[${copy.resend}, off]`));
    held = false;
    tap(button(show(), copy.resend));
    assert.deepEqual(calls, [["r1", { name: "Main pump N" }]]);
  });
});

describe("a choice someone else settled first", () => {
  it("says what was kept, by whom and when, then what was not applied", () => {
    for (const platform of platforms) {
      const { calls, show } = open(
        "SettledFirstSheet",
        { item: settledFirst() },
        { platform },
      );
      assert.deepEqual(screen(show()), [
        ...head.slice(0, 3),
        "Settled first by someone else",
        "Ola Berg settled this first",
        screen(show())[5],
        "Kept",
        "Server",
        "Main pump east",
        "Ola Berg · web · 14:00",
        "Not applied",
        "Keep device",
        "Main pump west",
        "Made 13:10 · no signal",
        "[Edit name]",
        "[OK]",
        copy.settledFirstFooter,
      ]);
      assert.equal(paint(show(), "Edit name", "light"), "outlined");
      assert.equal(paint(show(), "OK", "light"), "filled");
      tap(button(show(), "OK"));
      assert.deepEqual(calls, [["discard", "r1"], ["done"]]);
    }
  });
});

describe("a late entry", () => {
  const top = [
    ...order,
    "Late entry",
    "Marta Reyes edited a Closed work order",
  ];
  const facts = [
    "Title",
    "Was",
    "Replace the belt",
    "Now",
    "Replace the belt and pulley",
    "Why it’s late",
    "Recorded offline",
    "11:30",
    "Closed",
    "12:00",
    "Received by Hum",
    "12:20",
  ];
  const sheet = (props: Record<string, unknown> = {}, look: Look = {}) =>
    open("LateSheet", { item: late(), reviewer: true, ...props }, look);

  it("keeps its order: the entry, was and now, why, then the two choices", () => {
    for (const platform of platforms) {
      const got = screen(sheet({}, { platform }).show());
      assert.deepEqual(got.slice(0, 4), top.slice(0, 4));
      assert.deepEqual(got.slice(6, 6 + facts.length), facts);
      assert.deepEqual(
        got.filter((line) => line.startsWith("[")),
        ["[Open work order]", "[Accept & reopen]", "[Reject with reason]"],
      );
    }
  });

  it("rejects with outlined buttons in red words, never a red fill", () => {
    for (const look of looks) {
      const { calls, show } = sheet({}, look);
      assert.equal(paint(show(), "Accept & reopen", look.scheme), "filled");
      assert.equal(
        paint(show(), "Reject with reason", look.scheme),
        "outlined, red words",
      );
      tap(button(show(), "Reject with reason"));
      const drawn = show();
      assert.equal(
        paint(drawn, copy.rejectEntry, look.scheme),
        "outlined, red words",
      );
      for (const part of pressable(drawn)) {
        isTarget(part, look.platform);
        assert.notEqual(
          styleOf(part).backgroundColor,
          humTheme[look.scheme].redline,
        );
      }
      inside(drawn);
      const label = session.spokenText(copy.rejectReason("Marta Reyes"));
      tap(button(drawn, copy.rejectEntry));
      assert.deepEqual(calls, []);
      assert.ok(screen(show()).includes(copy.rejectProblem));
      write(fieldNamed(show(), label), "The order was closed");
      assert.ok(!screen(show()).includes(copy.rejectProblem));
      tap(button(show(), copy.rejectEntry));
      assert.deepEqual(calls, [
        ["decide", { kind: "reject", reason: "The order was closed" }],
        ["done"],
      ]);
    }
  });

  it("counts the reason only near its limit", () => {
    const { show } = sheet();
    tap(button(show(), "Reject with reason"));
    const label = session.spokenText(copy.rejectReason("Marta Reyes"));
    const counted = () =>
      screen(show()).some((line) => /^\d+ \/ 500$/.test(line));
    write(fieldNamed(show(), label), "a".repeat(449));
    assert.equal(counted(), false);
    write(fieldNamed(show(), label), "a".repeat(450));
    assert.equal(counted(), true, screen(show()).join(" | "));
  });

  it("shows the decision with Undo in place of the two choices", () => {
    const { calls, show } = sheet({ item: late({}, { decision: decision() }) });
    assert.deepEqual(
      screen(show()).filter((line) => line.startsWith("[")),
      ["[Open work order]", "[Undo]"],
    );
    assert.ok(
      screen(show()).includes("Accepted · applies as Marta Reyes’s change"),
    );
    tap(button(show(), "Undo"));
    assert.equal(calls[0]?.[0], "undoDecision");
  });

  it("only tells the person who sent it how far it got", () => {
    const sent = screen(sheet({ reviewer: false }).show());
    assert.deepEqual(
      sent.filter((line) => line.startsWith("[")),
      ["[Open work order]"],
    );
    assert.ok(sent.includes(copy.waitingForReview));
    const settled = screen(
      sheet({
        reviewer: false,
        item: late({
          status: "resolved",
          resolution: "rejected",
          resolved_name: "Ola Berg",
          resolved_at: "2026-12-02T20:00:00.000Z",
          reject_reason: "The order was closed",
        }),
      }).show(),
    );
    assert.deepEqual(settled.slice(0, 3), [
      "Rejected",
      "Ola Berg · 14:00",
      "“The order was closed”",
    ]);
    assert.equal(settled.at(-1), copy.sentFinalFooter);
  });
});

describe("the rows of the Inbox", () => {
  const rows = (look: Look = {}) => ({
    clash: open("InboxRow", { item: clash() }, look),
    late: open("LateRow", { item: late(), reviewer: true }, look),
    decided: open(
      "DecidedRow",
      { item: late({}, { decision: decision() }), decision: decision() },
      look,
    ),
  });

  it("read the code, name, what and state aloud as one row", () => {
    for (const platform of platforms) {
      const { clash, late, decided } = rows({ platform });
      assert.deepEqual(screen(clash.show()), [
        "[AST-0304, Main pump, Name · Marta Reyes vs Ola Berg · 13:40, Needs review]",
      ]);
      assert.deepEqual(screen(late.show()), [
        "[WO-0088, Replace the belt, Title · edit to a Closed work order, Marta Reyes · 12:20, Late entry]",
      ]);
      assert.deepEqual(screen(decided.show()), [
        "WO-0088",
        "Replace the belt",
        "Accepted · applies as Marta Reyes’s change",
        copy.decisionSends,
        "[Undo]",
      ]);
    }
  });

  it("show the kind as an icon on the row, and the state as an icon and words", () => {
    for (const look of looks) {
      const colors = humTheme[look.scheme];
      for (const [row, state] of [
        [rows(look).clash, "Needs review"],
        [rows(look).late, "Late entry"],
      ] as const) {
        const drawn = row.show();
        const ink = words(drawn, state).props.color;
        assert.equal(
          ink,
          state === "Late entry" ? colors.amberText : colors.redlineText,
        );
        readable(ink, [colors.surface]);
        const filled = drawn.parts.filter((p) => {
          const { backgroundColor } = styleOf(p);
          return (
            backgroundColor &&
            backgroundColor !== colors.surface &&
            !texts(drawn).some(
              (text) => /^(AST|WO)-/.test(said(text)) && has(p, text),
            )
          );
        });
        assert.deepEqual(
          filled.map((p) => styleOf(p)),
          [],
        );
        isTarget(pressable(drawn)[0] as never, look.platform);
        inside(drawn);
      }
    }
  });
});

describe("a refused document note", () => {
  const note = {
    noteId: "n1",
    note: "Check the seal",
    versionNumber: 3,
    refusal: { reason: "The document changed" },
  };

  it("keeps the words in the box, locked while it is sent", async () => {
    let done = () => {};
    const sent: unknown[] = [];
    const { show } = open(
      "NoteReviews",
      { notes: [note], discardOnly: false },
      {
        extra: {
          ...phone,
          replaceRefusedDocumentNote: (...given: unknown[]) => {
            sent.push(...given);
            return new Promise<void>((resolve) => {
              done = resolve;
            });
          },
        },
      },
    );
    const field = "<Needs update, Version 3: Check the seal>";
    assert.deepEqual(screen(show()), [
      "The document changed",
      field,
      "[Edit and try again]",
      "[Discard]",
    ]);
    assert.equal(paint(show(), "Discard", "light"), "outlined, red words");
    assert.equal(paint(show(), "Edit and try again", "light"), "outlined");
    tap(button(show(), "Edit and try again"));
    assert.deepEqual(screen(show()), [
      "The document changed",
      field.replace(">", ", locked>"),
      "[Edit and try again, off]",
      "[Discard, off]",
    ]);
    assert.deepEqual(sent, ["n1", "Check the seal", "new-1"]);
    done();
    await new Promise((resolve) => setImmediate(resolve));
    assert.ok(screen(show()).includes(field));
  });

  it("is plain words for a person who can only discard it", () => {
    assert.deepEqual(
      screen(open("NoteReviews", { notes: [note], discardOnly: true }).show()),
      [
        "The document changed",
        "Needs update, Version 3, Check the seal",
        "[Discard]",
      ],
    );
  });
});

describe("the changes on a phone that wait for someone", () => {
  it("stand 16 under one another, each list in its own card", () => {
    for (const look of looks) {
      const drawn = open(
        "InboxTab",
        {
          inbox: {
            ...emptyInbox,
            items: [clash()],
            needsReview: 2,
            review: [late()],
            sent: [late({}, { id: "l2" })],
          },
          list: "conflicts",
          openId: null,
          nameOf: () => null,
          swipeRead: false,
        },
        look,
      ).show();
      const cards = drawn.parts
        .filter((p) => typeName(p) === "Section")
        .map((p) => frame(p.node));
      assert.equal(cards.length, 3);
      for (const [i, card] of cards.entries()) {
        const above = cards[i - 1];
        if (above)
          assert.ok(
            Math.abs(card.y - (above.y + above.height) - 16) < 0.51,
            `${card.y - (above.y + above.height)} apart`,
          );
      }
    }
  });
});

describe("a program's words in the Inbox (#1475)", () => {
  const record = {
    table: "work_order" as const,
    id: "w1",
    code: "WO-0088",
    name: "Outfeed bearing is hot",
  };
  const marked = { ...record, by: LINE };

  it("draws the name on a clash's row, a late entry's row and the page each opens", () => {
    for (const look of looks) {
      const drawn = (name: string, props: Record<string, unknown>) =>
        open(name, props, {
          ...look,
          extra: { ...phone, ...markStands },
          more: [...files, markFile],
        }).show();
      for (const [name, item] of [
        ["InboxRow", clash()],
        ["ClashSheet", clash()],
        ["LateRow", late()],
        ["LateSheet", late()],
      ] as const) {
        const props = { reviewer: true };
        credited(
          drawn(name, { ...props, item: { ...item, record: marked } }),
          record.name,
        );
        uncredited(drawn(name, { ...props, item: { ...item, record } }));
      }
    }
  });
});

describe("a close-out Hum refused for its failed component (#1725)", () => {
  const MOVED =
    "This job changed while you were here, so nothing was sent. Check what happens now, then try again.";
  const refused = (over: object, change: object) =>
    notApplied(over, change) as Extract<
      ReturnType<typeof notApplied>,
      { kind: "not_applied" }
    >;
  const jaw = {
    kind: "asset",
    asset_id: "5a1e0000-0000-4000-8000-0000000000a2",
    text: "Seal jaw",
  };
  const item = refused(
    { reason: "invalid", detail: "work_order_closeout_entry_invalid" },
    {
      table: "work_order_closeout",
      record_id: "5a1e0000-0000-4000-8000-000000001725",
      site_id: "5a1e0000-0000-4000-8000-000000000001",
      op: "create",
      fields: {
        component: jaw,
        cause: { key: "unknown", text: "Cause unknown" },
        parts_used: [{ name: "Seal strip", quantity: 2 }],
        note: null,
      },
    },
  );
  const known = {};
  const correction = {
    options: [
      {
        key: "asset:a-heater",
        name: "Jaw heater",
        hint: "FW-02-JH",
        value: {
          kind: "asset",
          asset_id: "5a1e0000-0000-4000-8000-0000000000a4",
          text: "Jaw heater",
        },
      },
    ],
    intro: "Components inside Flow Wrapper.",
    known,
    completes: true,
  };
  const sheet = (over: object = {}, props: object = {}) => {
    const sent: unknown[][] = [];
    const drawn = open("NotAppliedSheet", {
      item,
      discardOnly: false,
      onDone: () => sent.push(["done"]),
      actions: {
        discard: (id: unknown) => sent.push(["discard", id]),
        resend: () => sent.push(["resend"]),
        openRecord: () => {},
        componentCorrection: () => correction,
        correctComponent: (_: unknown, ...rest: unknown[]) => {
          sent.push(["correct", ...rest]);
          return null;
        },
        ...over,
      },
      ...props,
    });
    return { sent, show: drawn.show };
  };

  it("names what was entered and why, never a key or an id", () => {
    const shown = screen(sheet().show());
    for (const line of [
      "Your close-out wasn’t applied",
      "Seal jaw is no longer part of this machine or on the site’s list.",
      "Failed component, Seal jaw",
      "Cause, Cause unknown",
      "Parts, Seal strip × 2",
      "[Correct and resend]",
      "[Discard]",
    ])
      assert.ok(shown.includes(line), `${line} in ${shown.join(" | ")}`);
    assert.doesNotMatch(shown.join(" | "), /asset_id|5a1e0000|kind|key/);
  });

  it("corrects it in place: another component or none, and never sends nothing chosen", () => {
    for (const [choice, value] of [
      ["Jaw heater, FW-02-JH", correction.options[0]?.value],
      ["Leave out", null],
    ] as const) {
      const { sent, show } = sheet();
      tap(button(show(), "Correct and resend"));
      tap(button(show(), "Send again"));
      assert.ok(
        screen(show()).includes("Choose a component, or leave it out."),
      );
      assert.deepEqual(sent, []);
      tap(button(show(), choice));
      tap(button(show(), "Send again"));
      assert.deepEqual(sent, [
        ["correct", value, { known, completes: true }],
        ["done"],
      ]);
    }
  });

  it("stays open with the reason when it can't go", () => {
    const { sent, show } = sheet({ correctComponent: () => "Pick again." });
    tap(button(show(), "Correct and resend"));
    tap(button(show(), "Leave out"));
    tap(button(show(), "Send again"));
    assert.ok(screen(show()).includes("Pick again."));
    assert.deepEqual(sent, []);
  });

  for (const [name, reviewed] of [
    ["only the close-out", false],
    ["completing the job", true],
  ] as const) {
    const words = (completes: boolean) =>
      completes ? /and the job is completed\./ : /goes again with it\.$/;
    const said = (nodes: string[], completes: boolean) =>
      nodes.some((line) => words(completes).test(line));

    it(`sends nothing when the job changed since the person agreed to ${name}, and asks again`, () => {
      let now = { ...correction, completes: reviewed };
      const { sent, show } = sheet({ componentCorrection: () => now });
      assert.ok(said(screen(show()), reviewed));
      tap(button(show(), "Correct and resend"));
      tap(button(show(), "Jaw heater, FW-02-JH"));
      // The phone hears the job moved while the form is open.
      now = { ...correction, completes: !reviewed };
      show();
      tap(button(show(), "Send again"));
      assert.deepEqual(sent, []);
      const asked = screen(show());
      assert.ok(asked.includes(MOVED), asked.join(" | "));
      assert.ok(said(asked, !reviewed), asked.join(" | "));
      assert.ok(asked.includes("[Discard]"));
      // Agreed to as it is now, with the choice kept.
      tap(button(show(), "Correct and resend"));
      assert.ok(!screen(show()).includes(MOVED));
      tap(button(show(), "Send again"));
      assert.deepEqual(sent, [
        [
          "correct",
          correction.options[0]?.value,
          { known, completes: !reviewed },
        ],
        ["done"],
      ]);
    });

    it(`goes back to what will happen when the send finds the job changed, after agreeing to ${name}`, () => {
      let now = { ...correction, completes: reviewed };
      const tried: unknown[] = [];
      const { sent, show } = sheet({
        componentCorrection: () => now,
        correctComponent: (...given: unknown[]) => {
          tried.push(given[2]);
          if (now.completes !== reviewed) return null;
          now = { ...correction, completes: !reviewed };
          return { moved: true };
        },
      });
      tap(button(show(), "Correct and resend"));
      tap(button(show(), "Leave out"));
      tap(button(show(), "Send again"));
      assert.deepEqual(sent, []);
      const asked = screen(show());
      assert.ok(asked.includes(MOVED));
      assert.ok(said(asked, !reviewed));
      tap(button(show(), "Correct and resend"));
      tap(button(show(), "Send again"));
      assert.deepEqual(tried, [
        { known, completes: reviewed },
        { known, completes: !reviewed },
      ]);
      assert.deepEqual(sent, [["done"]]);
    });
  }

  it("binds what was on screen when Correct and resend was tapped, not what a refresh brings with it", () => {
    let now = { ...correction, completes: false };
    const { sent, show } = sheet({ componentCorrection: () => now });
    const agree = button(show(), "Correct and resend");
    now = { ...correction, completes: true };
    tap(agree);
    tap(button(show(), "Leave out"));
    tap(button(show(), "Send again"));
    assert.deepEqual(sent, []);
    assert.ok(screen(show()).includes(MOVED));
  });

  it("says nothing was sent, and leaves Discard, when the job can't take it any more", () => {
    let now: typeof correction | null = correction;
    const { sent, show } = sheet({
      componentCorrection: () => now,
      correctComponent: () => {
        now = null;
        return { moved: true };
      },
    });
    tap(button(show(), "Correct and resend"));
    tap(button(show(), "Leave out"));
    tap(button(show(), "Send again"));
    const shown = screen(show());
    assert.ok(
      shown.includes(
        "This job changed while you were here, so nothing was sent. The close-out can’t be corrected here any more.",
      ),
      shown.join(" | "),
    );
    assert.ok(!shown.includes("[Correct and resend]"));
    assert.ok(shown.includes("[Discard]"));
    assert.deepEqual(sent, []);
  });

  it("offers only Discard once the person may not type it, or may only discard", () => {
    for (const { show } of [
      sheet({ componentCorrection: () => null }),
      sheet({}, { discardOnly: true }),
    ]) {
      const shown = screen(show());
      assert.ok(!shown.includes("[Correct and resend]"));
      assert.ok(shown.includes("[Discard]"));
      assert.ok(shown.includes("Failed component, Seal jaw"));
    }
  });

  it("promises the job is completed only while it can be", () => {
    const words = (completes: boolean) =>
      screen(
        sheet({
          componentCorrection: () => ({ ...correction, completes }),
        }).show(),
      ).join(" | ");
    assert.match(words(true), /and the job is completed\./);
    assert.doesNotMatch(words(false), /completed/);
    assert.match(words(false), /Everything else you entered goes again/);
  });

  it("names a move that never fit, and why, in words", () => {
    const shown = screen(
      sheet(
        {},
        {
          item: notApplied(
            { reason: "invalid", detail: "work_order_move_invalid" },
            {
              table: "work_order",
              op: "command",
              fields: { kind: "complete", from: "complete" },
            },
          ),
        },
      ).show(),
    );
    assert.ok(shown.includes("Status, Complete"), shown.join(" | "));
    assert.ok(
      shown.includes(
        "The job’s status had already changed, so this step no longer fits.",
      ),
    );
    assert.ok(shown.includes("[Discard]"));
    assert.doesNotMatch(shown.join(" | "), /kind|from/);
  });

  it("says what its refused confirm and Complete were, in the record's words", () => {
    const shownFor = (detail: string, change: object) =>
      screen(
        sheet(
          {},
          { item: notApplied({ reason: "invalid", detail }, change) },
        ).show(),
      ).join(" | ");
    const confirm = shownFor("work_order_closeout_changed", {
      ...item.refusal.change,
      op: "command",
      fields: { kind: "confirm", seen: item.refusal.change.fields },
    });
    assert.match(confirm, /Your close-out wasn’t confirmed/);
    assert.match(confirm, /Failed component, Seal jaw/);
    const complete = shownFor("work_order_closeout_incomplete", {
      table: "work_order",
      op: "command",
      fields: { kind: "complete", from: "in_progress" },
    });
    assert.match(complete, /Hum didn’t have its confirmed close-out yet\./);
    assert.match(complete, /Status, Complete/);
    for (const shown of [confirm, complete]) {
      assert.doesNotMatch(shown, /kind|seen|in_progress|asset_id|Correct and/);
      assert.match(shown, /\[Discard\]/);
    }
  });

  it("leads the work order's Settle to the one that can be corrected", () => {
    const record = { table: "work_order", id: "w1", code: null, name: "" };
    const complete = {
      ...notApplied(
        { reason: "invalid", detail: "work_order_closeout_incomplete" },
        { table: "work_order", op: "command", fields: { kind: "complete" } },
      ),
      id: "complete",
      record,
    };
    const inbox = { items: [complete, { ...item, id: "typed", record }] };
    assert.equal(
      reviewOf({ records: () => [] }, inbox as never, "work_order", "w1")
        ?.itemId,
      "typed",
    );
  });
});
