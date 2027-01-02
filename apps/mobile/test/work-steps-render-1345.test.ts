import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { t } from "@hum/i18n/mobile";
import { t as tSession } from "@hum/i18n/session";
import * as session from "@hum/session";
import type { Json, SyncedRow } from "@hum/sync";
import { DeviceStore, type SyncState } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import {
  humTheme,
  type NativePlatform,
  phoneSizes,
  phoneType,
  spacing,
} from "@hum/tokens";
import { stopRights } from "../src/assets/stops.ts";
import { rowPill } from "../src/locations/copy.ts";
import { buttonLook, lockedButton } from "../src/primitives.ts";
import * as checklist from "../src/work-orders/checklist.ts";
import {
  checklistCopy,
  closeOutCopy,
  findingRefusal,
  workOrderCopy,
} from "../src/work-orders/copy.ts";
import {
  suggestionLines,
  typedEstimate,
} from "../src/work-orders/estimated-cost.ts";
import { refusalWhy, whyText } from "../src/work-orders/model.ts";
import { routeRunCopy } from "../src/work-orders/route-copy.ts";
import type { RouteCheckpoint } from "../src/work-orders/route-run.ts";
import * as routeRunView from "../src/work-orders/route-run-view.ts";
import * as stepsModel from "../src/work-orders/step-model.ts";
import { type Drawn, h, mount } from "./render-bar.ts";
import { frame } from "./yoga-style.ts";

// Draws the work steps from their shipped source: the checklist
// over a real device store, the rest from the views their screens build.

const colors = humTheme.light;
const platforms = ["ios", "android"] as const;

interface Look {
  platform?: NativePlatform;
  fontScale?: number;
  width?: number;
}

/** A fragment's children in its place: it has no view of its own. */
const inline = (children: unknown): unknown => {
  if (Array.isArray(children)) return children.map(inline);
  if (!children || typeof children !== "object") return children;
  const { type, props } = children as {
    type?: unknown;
    props?: { children?: unknown };
  };
  return type === "Fragment" ? inline(props?.children) : children;
};
const host = (type: "View" | "Press") => (p: Record<string, unknown>) =>
  h(type, { ...p, children: inline(p.children) });

function mounted(
  file: string,
  name: string,
  extra: Record<string, unknown> = {},
  { platform = "ios", fontScale = 1, width = 358 }: Look = {},
) {
  const shell = {
    platform,
    scheme: "light",
    fontScale,
    motion: { pressScale: 0.97 },
    colors,
  };
  // The kits import React's list helpers, which the harness has none of.
  const Children = {
    toArray: (c: unknown): unknown[] =>
      Array.isArray(c) ? c.flatMap(Children.toArray) : c ? [c] : [],
  };
  const stand = (as: string) =>
    ({
      [as]: (p: Record<string, unknown>) =>
        h("View", { style: p.style, children: p.children ?? [] }),
    })[as];
  return mount(
    {
      platform,
      fontScale,
      width,
      sync: { kind: "synced", ago: "just-now" },
    },
    file,
    name,
    {
      ...session,
      ...stepsModel,
      t,
      workOrderCopy,
      buttonLook,
      lockedButton,
      buttonWidth: 108,
      Children,
      Fragment: "Fragment",
      isValidElement: (c: unknown) => typeof c === "object" && c !== null,
      useShell: () => ({ ...shell, type: phoneType[platform] }),
      // Measured at the size it asks for, not the role's.
      HumText: (p: Record<string, unknown>) =>
        h("HumText", { ...p, style: [p.text, p.style] }),
      View: host("View"),
      Press: host("Press"),
      TextInput: stand("TextInput"),
      TextButton: (p: Record<string, unknown>) => h("Press", p),
      StatusChip: stand("StatusChip"),
      ...extra,
    },
    [
      "work-orders/blocks.tsx",
      "work-orders/step-blocks.tsx",
      "work-orders/HoldPanel.tsx",
      "shell/action-button.tsx",
    ],
  );
}

type Part = Drawn["parts"][number];
const words = (children: unknown): string =>
  Array.isArray(children)
    ? children.map(words).join("")
    : typeof children === "string" || typeof children === "number"
      ? String(children)
      : children && typeof children === "object" && "props" in children
        ? words((children as { props: { children?: unknown } }).props.children)
        : "";
const last = (frames: Drawn[]) => frames.at(-1) as Drawn;
const texts = (drawn: Drawn) => drawn.parts.filter((p) => p.type === "HumText");
const says = (drawn: Drawn, said: string) =>
  texts(drawn).some((p) => words(p.props.children) === said);
const saying = (drawn: Drawn, said: string): Part => {
  const part = texts(drawn).find((p) => words(p.props.children) === said);
  assert.ok(
    part,
    `no text "${said}" in ${texts(drawn).map((p) => words(p.props.children))}`,
  );
  return part;
};
const named = (drawn: Drawn, name: string) =>
  drawn.parts.filter((p) => (p.type as { name?: string }).name === name);
const button = (drawn: Drawn, label: string): Part => {
  const part = drawn.parts.find(
    (p) => p.type === "Press" && p.props.label === label,
  );
  assert.ok(part, `no button "${label}"`);
  return part;
};
const press = (part: Part) => (part.props.onPress as () => void)();
const tenth = (n: number) => Math.round(n * 10) / 10;
const at = (part: Part) => {
  const { x, y, width, height } = frame(part.node);
  return {
    x: tenth(x),
    y: tenth(y),
    right: tenth(x + width),
    bottom: tenth(y + height),
    width: tenth(width),
    height: tenth(height),
  };
};
const styleOf = (part: Part): Record<string, unknown> =>
  Object.assign({}, ...[part.props.style].flat(5).filter(Boolean));
const inkOf = (part: Part) => part.props.color;
/** Everything in `outer` stays within it. */
const inside = (drawn: Drawn, outer: Part) => {
  const box = at(outer);
  for (const part of drawn.parts)
    if (part.path !== outer.path && part.path.startsWith(outer.path)) {
      const { x, right } = at(part);
      assert.ok(x >= box.x - 1 && right <= box.right + 1, part.path);
    }
};

const site = "00000000-0000-4000-8000-000000000002";
const order = {
  id: "00000000-0000-4000-8000-000000001039",
  site_id: site,
  asset_id: null,
  status: "in_progress",
  code: "WO-1039",
  work_type: "corrective",
};
const me = { id: "00000000-0000-4000-8000-000000000005", name: "Dana Reyes" };
const when = "2026-12-12T16:42:00.000Z";
const row = (
  table: string,
  data: { id: string } & Record<string, Json>,
): SyncedRow => ({
  table,
  row: {
    site_id: site,
    version: 1,
    field_versions: {},
    deleted_at: null,
    ...data,
  },
});

describe("the checklist", () => {
  const seal = "Check the filter seal";
  const vibration = "Measure vibration";
  const note = "Leave a note";
  const hours = "Read the run hours";
  const count = "Count the spare belts";
  const finding = "Say what you found";
  const limits = "Limits 2–11 mm/s";
  let store: DeviceStore;
  beforeEach(() => {
    const steps: Record<string, Json>[] = [
      { title: seal, kind: "pass_fail", required: true },
      {
        title: vibration,
        kind: "reading",
        required: true,
        reading_min: 2,
        reading_max: 11,
        reading_unit: "mm/s",
      },
      { title: note, kind: "note", required: false },
      { title: hours, kind: "reading", required: true, reading_unit: "hr" },
      { title: count, kind: "reading", required: false },
      { title: finding, kind: "note", required: true },
    ];
    store = DeviceStore.open(nodeSqliteDriver(":memory:"), () => true);
    store.applyPull({
      sites: [site],
      pages: [
        {
          site_id: site,
          cursor: "next",
          more: false,
          rows: steps.map((step, i) =>
            row("checklist_step", {
              id: `00000000-0000-4000-8000-00000000001${i}`,
              work_order_id: order.id,
              position: i + 1,
              section: "",
              ...step,
            }),
          ),
        },
      ],
    });
  });
  afterEach(() => store.close());

  const inks = {
    clear: colors.clearText,
    redline: colors.redlineText,
    amber: colors.amberText,
    secondary: colors.textSecondary,
  };
  const kit = {
    ...checklist,
    words: checklistCopy,
    PrimaryButton: host("Press"),
    closeOutCopy,
    findingRefusal,
    refusalWhy,
    whyText,
    routeRunCopy,
    selectionAsync: async () => {},
    AccessibilityInfo: {
      announceForAccessibility: () => {},
      sendAccessibilityEvent: () => {},
    },
    FindingSheet: function FindingSheet() {
      return h("View", { children: [] });
    },
    requestAnimationFrame: (run: () => void) => run(),
    afterKeyboard: (_: boolean, run: (was: boolean) => void) => run(keyboard),
    stepRowsOf: (rows: session.StepState[]) =>
      rows.map((r) => ({
        id: r.step.id,
        open: r.counted === null,
        missing: r.missing,
      })),
    pendingWords: (state?: SyncState) =>
      !state || state === "synced" || state === "needs_review"
        ? null
        : rowPill[state],
    toneInk: (_: unknown, tone: keyof typeof inks) => inks[tone],
  };
  let keyboard = false;
  const list = () => checklist.checklistOf(store, order, me);
  const jobs = [
    {
      ...order,
      id: "00000000-0000-4000-8000-000000001060",
      code: "WO-1060",
      title: "Replace the seal",
      title_by: null,
      status: "approved" as const,
      lead_id: null,
      follow_up_step_id: null,
      created_at: when,
      sync: "synced",
      refusal: null,
    },
  ];
  const shared = () => ({
    checklist: list(),
    timeZone: "America/Chicago",
    nameOf: (id: string) => (id === me.id ? me.name : null),
    order,
    orders: jobs,
    assetCode: null,
    canRecord: true,
    canFollowUp: false,
    canAnswer: true,
    showMissing: false,
    onStepLayout: () => {},
    onReturnTo: () => {},
    onFollowUp: () => {},
    onOpenOrder: () => {},
    onOpenInbox: () => {},
    data: {
      record: (
        o: typeof order,
        step: session.ChecklistStep,
        input: Parameters<typeof checklist.recordResult>[3],
      ) => checklist.recordResult(store, o, step, input, when),
      signOff: () => ({ ok: true }),
      answer: (
        o: typeof order,
        resultId: string,
        answer: session.FindingResponseInput,
      ) => checklist.answerFinding(store, o, resultId, answer, jobs, when),
      syncFailed: false,
      retry: () => {},
      hasInboxItem: () => false,
      heldRecheck: () => undefined,
      canReadAgain: () => true,
      canWaive: false,
      recheck: () => assert.fail("Unexpected recheck write"),
    },
  });
  /** The section kept on screen: `draw` shows it over what the store holds. */
  function section(over: Record<string, unknown> = {}, look: Look = {}) {
    const screen = mounted(
      "work-orders/ChecklistSection.tsx",
      "ChecklistSection",
      kit,
      look,
    );
    return () =>
      last(
        screen.show(() => ({
          ...shared(),
          assigned: true,
          connection: "online",
          personName: me.name,
          target: {},
          onGroupLayout: () => {},
          onGoToStep: () => {},
          ...over,
        })),
      );
  }
  /** The same steps at a route's checkpoint, while it is still to do. */
  const checkpoint = (over: Record<string, unknown> = {}, look: Look = {}) =>
    last(
      mounted(
        "work-orders/ChecklistSection.tsx",
        "ChecklistStepList",
        kit,
        look,
      ).show(() => ({
        ...shared(),
        rows: list().state.sections.flatMap((s) => s.steps),
        checkpoint: true,
        showMissing: true,
        ...over,
      })),
    );
  const record = (
    title: string,
    input: Parameters<typeof checklist.recordResult>[3],
  ) => {
    const step = list().steps.find((s) => s.title === title);
    assert.ok(step, title);
    assert.ok(checklist.recordResult(store, order, step, input, when).ok);
  };
  /** The lines under a step's title, top to bottom, each with its colour. */
  const under = (drawn: Drawn, title: string) => {
    const step = frames(drawn).find((f) =>
      String(f.props.title).endsWith(`. ${title}`),
    );
    assert.ok(step, `no step "${title}"`);
    const head = texts(drawn).filter((p) => p.path.startsWith(step.path));
    assert.equal(words(head[0]?.props.children), step.props.title);
    return head
      .slice(1)
      .map((p) => [words(p.props.children), inkOf(p)] as const)
      .filter(([said]) => said !== rowPill.saved_on_device);
  };
  const frames = (drawn: Drawn) => named(drawn, "StepFrame");
  const activeOf = (drawn: Drawn) =>
    frames(drawn)
      .filter((f) => f.props.active)
      .map((f) => f.props.title);
  const outlined = (drawn: Drawn) =>
    drawn.parts.filter(
      (p) => p.type === "View" && styleOf(p).borderColor === colors.focus,
    );
  const typeReading = (drawn: Drawn, value: string) => {
    const field = named(drawn, "TextInput")[0];
    assert.ok(field, "the reading's field");
    (field.props.onChangeText as (v: string) => void)(value);
  };

  const offered = (drawn: Drawn) =>
    drawn.parts
      .filter((p) => p.type === "Press")
      .map((p) => String(p.props.accessibilityLabel ?? p.props.label))
      .filter((l) => /^(Link existing|No action)/.test(l));
  type Sheet = {
    kind: string;
    number: number;
    work: { code: string }[];
    onSave: (answer: session.FindingResponseInput) => string | null;
  };
  const sheet = (drawn: Drawn) =>
    named(drawn, "FindingSheet")[0]?.props as unknown as Sheet | undefined;
  const open = (drawn: Drawn, label: string) =>
    press(
      drawn.parts.find(
        (p) =>
          p.type === "Press" &&
          String(p.props.accessibilityLabel ?? p.props.label).startsWith(label),
      ) as Part,
    );

  it("offers a link and a reason on a failed step, and only a link on a reading (#1701)", () => {
    record(seal, { outcome: "fail" });
    record(vibration, { reading: 12.4 });
    for (const drawn of [section()(), checkpoint()]) {
      const said = offered(drawn);
      assert.equal(said.length, 3, said.join());
      assert.ok(said[0]?.startsWith("Link existing work order"));
      assert.ok(said[1]?.startsWith("No action needed"));
      assert.ok(said[1]?.includes(seal), "a screen reader hears which step");
      assert.ok(said[2]?.includes(vibration));
    }
    assert.deepEqual(offered(section({ canAnswer: false })()), []);
  });

  it("keeps the reason on the phone and shows it waiting (#1701)", () => {
    record(seal, { outcome: "fail" });
    const draw = section();
    open(draw(), "No action needed");
    const asked = sheet(draw());
    assert.deepEqual([asked?.kind, asked?.number], ["no_action", 1]);
    assert.equal(
      asked?.onSave({ kind: "no_action", reason: "Seal is on order" }),
      null,
    );
    const drawn = draw();
    assert.equal(sheet(drawn), undefined);
    assert.ok(says(drawn, "No action needed · Seal is on order"));
    assert.ok(says(drawn, rowPill.saved_on_device));
    assert.deepEqual(offered(drawn), []);
    assert.equal(store.outbox().length, 2);
    // A second press of the same button writes nothing more.
    assert.match(
      asked?.onSave({ kind: "no_action", reason: "Again" }) ?? "",
      /already gave the reason/,
    );
    assert.equal(store.outbox().length, 2);
  });

  it("keeps the chosen job in view once it can't be linked, and asks for another (#1701)", () => {
    const seen = {} as Record<
      "sheet" | "group" | "field" | "options",
      Record<string, unknown>
    >;
    const part = (name: keyof typeof seen) => (p: Record<string, unknown>) => {
      seen[name] = p;
      return h("View", { children: p.children ?? [] });
    };
    const saved: session.FindingResponseInput[] = [];
    let work = [jobs[0], { ...jobs[0], id: "other", code: "WO-1061" }];
    const screen = mounted("work-orders/FindingSheet.tsx", "FindingSheet", {
      words: session.findingWords,
      largeTextScale: 1.6,
      useLeaveForm: () => (leave: () => void) => leave(),
      FormSheet: part("sheet"),
      FieldGroup: part("group"),
      ChoiceField: part("field"),
      OptionSheet: part("options"),
    });
    const draw = () => {
      screen.show(() => ({
        kind: "link",
        number: 2,
        work,
        onSave: (a: session.FindingResponseInput) => {
          saved.push(a);
          return null;
        },
        onClose: () => {},
      }));
      return seen;
    };
    const pick = (id: unknown) => {
      (draw().field.onPress as () => void)();
      (draw().options.onPick as (id: unknown) => void)(id);
    };
    const confirm = () =>
      draw().sheet.confirm as { disabled: boolean; onPress: () => void };
    pick(jobs[0]?.id);
    assert.equal(confirm().disabled, false);
    // Closed, cancelled, removed or no longer readable: it leaves the list.
    for (const left of [work.slice(1), []]) {
      work = left;
      assert.equal(confirm().disabled, true);
      assert.equal(draw().field.value, "WO-1060 · Replace the seal");
      assert.match(
        String(draw().field.error),
        /^WO-1060 can’t be linked now\. It was closed, cancelled or removed/,
      );
    }
    work = [{ ...jobs[0], id: "other", code: "WO-1061" }];
    pick("other");
    assert.equal(draw().field.error, undefined);
    confirm().onPress();
    assert.deepEqual(saved, [{ kind: "link", linked_work_order_id: "other" }]);
  });

  /** An answer this phone queued that Hum refused, and what stands instead. */
  const refusedAnswer = (
    kind: "link" | "no_action",
    detail: string | null,
    reason = "invalid",
  ) => {
    record(seal, { outcome: "fail" });
    const failed = list().results[0]?.id as string;
    const made = checklist.answerFinding(
      store,
      order,
      failed,
      kind === "link"
        ? { kind, linked_work_order_id: (jobs[0] as { id: string }).id }
        : { kind, reason: "Seal is on order" },
      jobs,
      when,
    );
    assert.ok(made.ok);
    store.applyReceipts(
      store.outbox().map(({ change }) =>
        change.table === "checklist_result"
          ? {
              change_id: change.change_id,
              outcome: "applied" as const,
              record_version: 1,
              field_versions: {},
              conflicts: [],
            }
          : {
              change_id: change.change_id,
              outcome: "refused" as const,
              reason: reason as "invalid",
              ...(detail && { detail }),
            },
      ),
    );
    return (first: Record<string, Json>) =>
      store.applyPull({
        sites: [site],
        pages: [
          {
            site_id: site,
            cursor: "later",
            more: false,
            rows: [
              row("checklist_finding_response", {
                id: "00000000-0000-4000-8000-000000000071",
                work_order_id: order.id,
                step_id: "00000000-0000-4000-8000-000000000010",
                result_id: failed,
                linked_work_order_id: null,
                reason: null,
                created_by: "00000000-0000-4000-8000-000000000006",
                decided_by_name: "Marco Silva",
                created_at: when,
                sync_seq: 9,
                ...first,
              }),
            ],
          },
        ],
      });
  };

  it("shows a refused answer at its step beside the one that stands, until it is discarded (#1701)", () => {
    const later = { ...jobs[0], id: "later", code: "WO-1061" };
    const standsFirst = refusedAnswer("no_action", "checklist_finding_linked");
    standsFirst({ kind: "link", linked_work_order_id: later.id });
    const said =
      "Hum didn’t take this reason. Another work order answered this step first. It’s kept on this phone.";
    const data = { ...shared().data, hasInboxItem: () => true };
    for (const status of ["approved", "cancelled"]) {
      const drawn = section({ orders: [{ ...later, status }], data })();
      assert.ok(says(drawn, said), status);
      assert.ok(
        drawn.parts.some(
          (p) =>
            p.type === "Press" && p.props.label === checklistCopy.openInInbox,
        ),
        "with its Inbox link",
      );
    }
    const refused = store.notApplied()[0];
    assert.ok(refused);
    store.discard(refused.change.change_id);
    assert.ok(
      !texts(section({ orders: [later], data })()).some((p) =>
        words(p.props.children).startsWith("Hum didn’t take"),
      ),
    );
  });

  it("says why for a reason that came first and for access taken away, naming nothing (#1701)", () => {
    const standsFirst = refusedAnswer("link", "checklist_finding_decided");
    standsFirst({ kind: "no_action", reason: "Seal was replaced" });
    assert.ok(
      says(
        section()(),
        "Hum didn’t take this link. This step was marked as needing no action first. It’s kept on this phone.",
      ),
    );
  });

  it("shows each refused answer at its step when another person's result won, on a checkpoint too (#1701)", () => {
    const standsFirst = refusedAnswer("link", "checklist_finding_decided");
    const theirs = "00000000-0000-4000-8000-000000000072";
    const mine = list().results[0]?.id as string;
    const result = (id: string, sync_seq: number) =>
      row("checklist_result", {
        id,
        work_order_id: order.id,
        step_id: list().results[0]?.step_id as string,
        outcome: "fail",
        reading: null,
        note: null,
        recorded_at: when,
        created_by: "00000000-0000-4000-8000-000000000006",
        recorded_by_name: "Marco Silva",
        made_offline: false,
        sync_seq,
      });
    store.applyPull({
      sites: [site],
      pages: [
        {
          site_id: site,
          cursor: "both",
          more: false,
          rows: [result(theirs, 5), result(mine, 7)],
        },
      ],
    });
    standsFirst({
      kind: "no_action",
      reason: "Seal was replaced",
      result_id: theirs,
      decided_at: when,
    });
    const second = store.create("checklist_finding_response", site, {
      work_order_id: order.id,
      result_id: theirs,
      kind: "no_action",
      reason: "Seal is on order",
      decided_at: when,
    });
    store.applyReceipts([
      {
        change_id: second.change_id,
        outcome: "refused",
        reason: "invalid",
        detail: "checklist_finding_decided",
      },
    ]);
    const why =
      "This step was marked as needing no action first. It’s kept on this phone.";
    const link = `Hum didn’t take this link. ${why}`;
    const reason = `Hum didn’t take this reason. ${why}`;
    for (const draw of [() => section()(), () => checkpoint()]) {
      const drawn = draw();
      assert.ok(says(drawn, "No action needed · Seal was replaced"));
      assert.ok(says(drawn, link));
      assert.ok(says(drawn, reason));
    }
    const first = store.notApplied()[0];
    assert.ok(first);
    store.discard(first.change.change_id);
    for (const draw of [() => section()(), () => checkpoint()]) {
      const drawn = draw();
      assert.ok(!says(drawn, link));
      assert.ok(says(drawn, reason), "the other stays");
    }
  });

  it("says who may answer once access is gone, at the step (#1701)", () => {
    refusedAnswer("link", null, "not_allowed");
    assert.ok(
      says(
        section({ canAnswer: false })(),
        "Hum didn’t take this link. Only a Planner, or someone who may record on this work order, can answer this step. It’s kept on this phone.",
      ),
    );
  });

  it("gives a linked job its status, seen and spoken, also when cancelled (#1701)", () => {
    record(vibration, { reading: 12.4 });
    const high = list().results[0]?.id as string;
    assert.ok(
      checklist.answerFinding(
        store,
        order,
        high,
        { kind: "link", linked_work_order_id: (jobs[0] as { id: string }).id },
        jobs,
        when,
      ).ok,
    );
    for (const status of ["approved", "cancelled"] as const)
      for (const look of [{}, { fontScale: 3.1, width: 288 }])
        for (const drawn of [
          section({ orders: [{ ...jobs[0], status }] }, look)(),
          checkpoint({ orders: [{ ...jobs[0], status }] }, look),
        ]) {
          const job = drawn.parts.find(
            (p) =>
              p.type === "Press" && String(p.props.label).startsWith("WO-1060"),
          );
          assert.ok(job);
          assert.equal(
            job.props.label,
            `WO-1060, ${session.workOrderStatusLabels[status]}`,
          );
          const [chip] = named(drawn, "StatusChip").filter((p) =>
            p.path.startsWith(job.path),
          );
          assert.equal(chip?.props.status, status);
          inside(drawn, job);
        }
  });

  it("goes back to the answered step after either answer, not after Cancel (#1701)", () => {
    record(seal, { outcome: "fail" });
    const went: string[] = [];
    const draw = section({
      onReturnTo: (id: string) => went.push(id),
    });
    open(draw(), "No action needed");
    (sheet(draw()) as unknown as { onClose: () => void }).onClose();
    assert.deepEqual(went, []);
    open(draw(), "No action needed");
    sheet(draw())?.onSave({ kind: "no_action", reason: "Seal is on order" });
    assert.deepEqual(went, ["00000000-0000-4000-8000-000000000010"]);
    record(vibration, { reading: 12.4 });
    const high = "00000000-0000-4000-8000-000000000011";
    // A keyboard moves the page too, so Cancel comes back from that.
    keyboard = true;
    open(draw(), "Link existing");
    (sheet(draw()) as unknown as { onClose: () => void }).onClose();
    assert.deepEqual(went.slice(1), [high]);
    open(draw(), "Link existing");
    sheet(draw())?.onSave({
      kind: "link",
      linked_work_order_id: (jobs[0] as { id: string }).id,
    });
    assert.deepEqual(went.slice(1), [high, high]);
  });

  it("tells a route's technician every answer a failed step takes (#1701)", () => {
    record(seal, { outcome: "fail" });
    assert.ok(
      says(
        checkpoint({ canFollowUp: true }),
        "This step failed. Raise a work order for the repair, link one, or say why no action is needed.",
      ),
    );
    // Someone who may only raise one hears only that.
    assert.ok(
      says(
        checkpoint({ canFollowUp: true, canAnswer: false }),
        "This step failed. Raise the repair as its own work order.",
      ),
    );
  });

  it("asks before leaving only while there is something to lose (#1701)", () => {
    let asks = false;
    const seen = {} as Record<string, Record<string, unknown>>;
    const part = (name: string) => (p: Record<string, unknown>) => {
      seen[name] = p;
      return h("View", { children: p.children ?? [] });
    };
    const form = (kind: "link" | "no_action") => {
      let work: unknown[] = [jobs[0]];
      const screen = mounted("work-orders/FindingSheet.tsx", "FindingSheet", {
        words: session.findingWords,
        largeTextScale: 1.6,
        useLeaveForm: (changed: boolean) => {
          asks = changed;
          return (leave: () => void) => leave();
        },
        FormSheet: part("sheet"),
        FieldGroup: part("group"),
        ChoiceField: part("choice"),
        Field: part("field"),
        OptionSheet: part("options"),
      });
      const draw = () =>
        screen.show(() => ({
          kind,
          number: 1,
          work,
          onSave: () => null,
          onClose: () => {},
        }));
      draw();
      return {
        draw,
        lose: () => {
          work = [];
          draw();
        },
      };
    };
    const link = form("link");
    assert.equal(asks, false);
    press({ props: seen.choice } as unknown as Part);
    link.draw();
    (seen.options as { onPick: (id: unknown) => void }).onPick(jobs[0]?.id);
    link.draw();
    assert.equal(asks, true, "a job they chose is theirs to lose");
    link.lose();
    assert.equal(asks, false, "a job that is gone isn't");
    const reason = form("no_action");
    (seen.field as { onChangeText: (v: string) => void }).onChangeText(
      "Seal is on order",
    );
    reason.lose();
    assert.equal(asks, true, "a typed reason always is");
  });

  it("asks its form for the whole title, at every text size (#1701)", () => {
    for (const platform of platforms)
      for (const fontScale of [1, 1.35, 2, 3.1])
        for (const kind of ["link", "no_action"] as const) {
          let bar: Record<string, unknown> = {};
          const drawn = last(
            mounted(
              "work-orders/FindingSheet.tsx",
              "FindingSheet",
              {
                words: session.findingWords,
                largeTextScale: 1.6,
                useLeaveForm: () => () => {},
                FormSheet: (p: Record<string, unknown>) => {
                  bar = p;
                  return h("View", { children: p.children ?? [] });
                },
                FieldGroup: () => h("View", {}),
                ChoiceField: () => h("View", {}),
                Field: () => h("View", {}),
              },
              { platform, fontScale, width: 320 },
            ).show(() => ({
              kind,
              number: 12,
              work: jobs,
              onSave: () => null,
              onClose: () => {},
            })),
          );
          const title =
            kind === "link"
              ? "Link work to step 12"
              : "No action needed on step 12";
          assert.equal(bar.title, title);
          // FormSheet draws it as the one heading: finding-sheet-titles-1701.
          assert.equal(bar.wholeTitle, true);
          assert.ok(
            !texts(drawn).some((p) => p.props.accessibilityRole === "header"),
          );
        }
  });

  it("shows what stands beside a refused follow-up, and offers answers only when nothing does (#1701)", () => {
    record(seal, { outcome: "fail" });
    const failed = list().results[0]?.id as string;
    const step = list().results[0]?.step_id as string;
    const draft = {
      ...jobs[0],
      id: "draft",
      code: null,
      follow_up_of: order.id,
      follow_up_step_id: step,
      refused_create: true,
      refusal: { change_id: "c", reason: "invalid", detail: null },
    };
    const kept = {
      ...jobs[0],
      follow_up_of: order.id,
      follow_up_step_id: step,
      status: "in_progress",
      lead_id: "marco",
    };
    const drawn = (orders: unknown[]) => {
      const over = {
        order: { ...order, status: "complete" },
        orders,
        canFollowUp: true,
        nameOf: () => "Marco Silva",
      };
      return [section(over)(), checkpoint(over)];
    };
    const refusal = /^Hum didn’t take this work order/;
    const saysRefused = (d: Drawn) =>
      texts(d).some((p) => refusal.test(words(p.props.children)));
    const raise = (d: Drawn) =>
      d.parts.some(
        (p) =>
          p.type === "Press" &&
          /follow-up/i.test(String(p.props.label ?? "")) &&
          !/^Hum/.test(String(p.props.label)),
      );
    for (const d of drawn([draft])) {
      assert.equal(offered(d).length, 2, "link and no action");
      assert.ok(raise(d));
      assert.ok(saysRefused(d));
    }
    for (const d of drawn([draft, kept])) {
      assert.deepEqual(offered(d), []);
      assert.ok(!raise(d));
      assert.ok(saysRefused(d));
      assert.ok(says(d, "Responsible: Marco Silva"));
      button(d, `WO-1060, ${session.workOrderStatusLabels.in_progress}`);
    }
    store.create("checklist_finding_response", site, {
      work_order_id: order.id,
      result_id: failed,
      kind: "no_action",
      reason: "Seal was replaced",
      decided_at: when,
    });
    for (const d of drawn([draft])) {
      assert.deepEqual(offered(d), []);
      assert.ok(!raise(d));
      assert.ok(saysRefused(d));
      assert.ok(says(d, "No action needed · Seal was replaced"));
    }
  });

  it("links the work chosen and shows it at the step (#1701)", () => {
    record(vibration, { reading: 12.4 });
    const draw = section();
    open(draw(), "Link existing");
    assert.deepEqual(
      sheet(draw())?.work.map((w) => w.code),
      ["WO-1060"],
    );
    sheet(draw())?.onSave({
      kind: "link",
      linked_work_order_id: (jobs[0] as { id: string }).id,
    });
    const drawn = draw();
    button(drawn, `WO-1060, ${session.workOrderStatusLabels.approved}`);
    assert.ok(says(drawn, rowPill.saved_on_device));
    assert.deepEqual(offered(drawn), []);
  });

  it("outlines only the step in use, in blue", () => {
    const drawn = section()();
    assert.deepEqual(activeOf(drawn), [`1. ${seal}`]);
    const cards = outlined(drawn);
    assert.equal(cards.length, 1);
    assert.equal(styleOf(cards[0] as Part).borderRadius, 20);
  });

  it("gives Pass and Fail one size, side by side, then stacked at large text", () => {
    for (const platform of platforms) {
      const drawn = section({}, { platform })();
      const pass = at(button(drawn, checklistCopy.passA11y(seal)));
      const fail = at(button(drawn, checklistCopy.failA11y(seal)));
      assert.equal(pass.width, fail.width);
      assert.equal(pass.y, fail.y);
      assert.ok(pass.right < fail.x && pass.height >= 56);
      const large = section({}, { platform, fontScale: 3.1 })();
      const [over, under] = [
        at(button(large, checklistCopy.passA11y(seal))),
        at(button(large, checklistCopy.failA11y(seal))),
      ];
      assert.ok(under.y >= over.bottom);
      assert.equal(over.width, under.width);
    }
  });

  it("moves to the next step when a result is saved, leaving the done one in place", () => {
    const draw = section();
    const before = draw();
    const top = at(frames(before)[0] as Part).y;
    press(button(before, checklistCopy.passA11y(seal)));
    const after = draw();
    assert.deepEqual(activeOf(after), [`2. ${vibration}`]);
    const done = frames(after)[0] as Part;
    assert.equal(done.props.done, true);
    assert.ok(Math.abs(at(done).y - top) <= 8, "the done row stays put");
    assert.equal(inkOf(saying(after, `1. ${seal}`)), colors.textSecondary);
  });

  it("puts a done step away again once its answer is changed", () => {
    const draw = section();
    press(button(draw(), checklistCopy.passA11y(seal)));
    ((frames(draw())[0] as Part).props.onOpen as () => void)();
    const again = draw();
    assert.deepEqual(activeOf(again), [`1. ${seal}`]);
    press(button(again, checklistCopy.failA11y(seal)));
    const drawn = draw();
    assert.deepEqual(activeOf(drawn), [`2. ${vibration}`]);
    assert.equal(inkOf(saying(drawn, checklistCopy.fail)), colors.redlineText);
  });

  it("says a reading is over its limit in words, with an icon, before it is saved", () => {
    const draw = section();
    press(button(draw(), checklistCopy.passA11y(seal)));
    typeReading(draw(), "12.4");
    const drawn = draw();
    const said = texts(drawn).find((p) =>
      words(p.props.children).startsWith(`${checklistCopy.outsideLimits} · `),
    );
    assert.ok(said, "the reading is said to be outside its limits");
    assert.match(words(said.props.children), /11/);
    assert.equal(inkOf(said), colors.amberText);
    assert.ok(
      drawn.parts.some((p) => p.type === "Icon" && p.props.name === "warning"),
    );
  });

  it("warns right under the field and keeps both limits after it", () => {
    const draw = section();
    press(button(draw(), checklistCopy.passA11y(seal)));
    const place = (drawn: Drawn) => at(saying(drawn, limits)).y;
    const underField = place(draw());
    for (const typed of ["12.4", "1.2"]) {
      typeReading(draw(), typed);
      const drawn = draw();
      const warning = texts(drawn).find((p) =>
        words(p.props.children).startsWith(`${checklistCopy.outsideLimits} · `),
      );
      assert.ok(warning, `${typed} is said to be outside its limits`);
      assert.equal(at(warning).y, underField);
      assert.ok(place(drawn) > underField, "both limits follow the warning");
    }
  });

  it("puts the warning in the line TalkBack already watches", () => {
    const draw = section();
    press(button(draw(), checklistCopy.passA11y(seal)));
    // React keeps a line's native view only while its path stays the same.
    const watched = (starts: string) =>
      draw()
        .parts.filter(
          (p) =>
            p.type === "View" &&
            p.props.accessibilityLiveRegion === "polite" &&
            words(p.props.children).startsWith(starts),
        )
        .map((p) => p.path);
    const before = watched(limits);
    assert.equal(before.length, 1);
    typeReading(draw(), "12.4");
    assert.deepEqual(watched(checklistCopy.outsideLimits), before);
    assert.deepEqual(watched(limits), [], "the limits are not read out again");
  });

  it("keeps a typed reading open when the person moves to another step", () => {
    const draw = section();
    press(button(draw(), checklistCopy.passA11y(seal)));
    typeReading(draw(), "7");
    const noteRow = frames(draw())[2] as Part;
    (noteRow.props.onOpen as () => void)();
    const drawn = draw();
    assert.deepEqual(activeOf(drawn), [`3. ${note}`]);
    const kept = frames(drawn)[1] as Part;
    assert.equal(kept.props.open, true);
    assert.equal(outlined(drawn).length, 1, "one blue outline");
    assert.equal(named(drawn, "TextInput")[0]?.props.value, "7");
  });

  it("keeps the reading and says why when it can't be saved", () => {
    const draw = section();
    press(button(draw(), checklistCopy.passA11y(seal)));
    typeReading(draw(), "abc");
    press(button(draw(), checklistCopy.saveReading));
    const drawn = draw();
    assert.equal(
      inkOf(saying(drawn, checklistCopy.readingInvalid)),
      colors.redlineText,
    );
    assert.equal(named(drawn, "TextInput")[0]?.props.value, "abc");
    assert.deepEqual(activeOf(drawn), [`2. ${vibration}`]);
  });

  it("keeps a recorded reading's limits under its result, at a checkpoint too", () => {
    record(vibration, { reading: 7 });
    for (const platform of platforms)
      for (const drawn of [
        section({}, { platform })(),
        section({ canRecord: false }, { platform })(),
        checkpoint({}, { platform }),
      ])
        assert.deepEqual(under(drawn, vibration), [
          ["7 mm/s", colors.clearText],
          [`${checklistCopy.required} · ${limits}`, colors.textSecondary],
        ]);
  });

  it("says a flagged checkpoint reading's limits once", () => {
    record(vibration, { reading: 12.4 });
    const said = under(checkpoint({ canAnswer: false }), vibration);
    assert.deepEqual(said, [
      [
        `${checklistCopy.outsideLimits} · 12.4 mm/s · 1.4 over the 11.0 limit`,
        colors.amberText,
      ],
      [
        `${checklistCopy.required} · ${limits} · ${routeRunCopy.savedAndFlagged}`,
        colors.textSecondary,
      ],
      [
        `${me.name} · ${session.siteDayTime(when, "America/Chicago")}`,
        colors.textSecondary,
      ],
      [session.recheckWords.action, colors.amberText],
      [
        session.recheckWords.responsible(session.recheckWords.unassigned),
        colors.textSecondary,
      ],
    ]);
    // Off a route nothing is flagged: the result, then the limits.
    assert.deepEqual(under(section()(), vibration)[1], [
      `${checklistCopy.required} · ${limits}`,
      colors.textSecondary,
    ]);
  });

  it("says an open reading's limits once, by its field", () => {
    const step = list().steps.find((s) => s.title === vibration);
    for (const drawn of [
      (() => {
        record(seal, { outcome: "pass" });
        return section()();
      })(),
      checkpoint({ active: step?.id }),
    ]) {
      const said = under(drawn, vibration).map(([line]) => line);
      assert.equal(said[0], checklistCopy.required);
      assert.equal(said.filter((line) => line.includes(limits)).length, 1);
    }
  });

  it("names the unit of a reading without limits while nothing is recorded", () => {
    for (const drawn of [section()(), section({ canRecord: false })()]) {
      assert.deepEqual(under(drawn, hours), [
        [`${checklistCopy.required} · hr`, colors.textSecondary],
      ]);
      assert.deepEqual(under(drawn, count), []);
    }
  });

  it("names a recorded reading's unit in its result alone", () => {
    record(hours, { reading: 14310 });
    record(count, { reading: 3 });
    const drawn = section()();
    assert.deepEqual(under(drawn, hours), [
      ["14310 hr", colors.clearText],
      [checklistCopy.required, colors.textSecondary],
    ]);
    assert.deepEqual(under(drawn, count), [["3", colors.clearText]]);
  });

  it("keeps Required on every kind of done step, and off an optional one", () => {
    record(seal, { outcome: "pass" });
    record(note, { note: "Belt guard rubs" });
    record(finding, { note: "Seal was dry" });
    const required = [checklistCopy.required, colors.textSecondary];
    for (const drawn of [section()(), checkpoint()]) {
      assert.deepEqual(under(drawn, seal), [
        [checklistCopy.pass, colors.clearText],
        required,
      ]);
      assert.deepEqual(under(drawn, finding), [
        ["Seal was dry", colors.textSecondary],
        required,
      ]);
      assert.deepEqual(under(drawn, note), [
        ["Belt guard rubs", colors.textSecondary],
      ]);
    }
  });

  it("marks a missing step Required once, in its warning colour", () => {
    for (const [drawn, ink] of [
      [section({ canRecord: false, showMissing: true })(), colors.redlineText],
      [checkpoint({ canRecord: false }), colors.amberText],
    ] as const) {
      assert.deepEqual(under(drawn, seal), [[checklistCopy.required, ink]]);
      assert.deepEqual(under(drawn, vibration), [
        [`${checklistCopy.required} · ${limits}`, ink],
      ]);
    }
  });

  it("offers nothing to record to a person who may not", () => {
    const drawn = section({ canRecord: false })();
    assert.deepEqual(activeOf(drawn), []);
    for (const step of frames(drawn)) {
      assert.equal(step.props.open, false);
      assert.equal(step.props.onOpen, undefined);
    }
  });
});

describe("a route's list", () => {
  const drawnRow = (
    over: Partial<RouteCheckpoint>,
    name = "Pump 3",
    look: Look = {},
  ) => {
    const checkpoint = {
      id: "checkpoint-3",
      number: 3,
      asset_id: "pump",
      shown: "done",
      failed: 0,
      outside: 0,
      skipped: null,
      ...over,
    };
    const opened: string[] = [];
    const drawn = last(
      mounted(
        "work-orders/RouteRun.tsx",
        "CheckpointRow",
        {
          ...routeRunView,
          words: routeRunCopy,
          RecordTag: () => h("View"),
        },
        look,
      ).show(() => ({
        checkpoint,
        asset: { name, code: "PU-3", place: "Line 3" },
        first: false,
        onPress: () => opened.push(checkpoint.id),
      })),
    );
    const line = routeRunView.checkpointLine(checkpoint as RouteCheckpoint);
    return { drawn, opened, line };
  };

  it("says a failed checkpoint in words, in red, and opens it", () => {
    const { drawn, opened, line } = drawnRow({ failed: 1 });
    assert.equal(inkOf(saying(drawn, line.text)), colors.redlineText);
    assert.ok(
      drawn.parts.some((p) => p.type === "Icon" && p.props.name === "alert"),
    );
    press(drawn.parts.find((p) => p.type === "Press") as Part);
    assert.deepEqual(opened, ["checkpoint-3"]);
  });

  it("makes its machine's name smaller before it splits the longest word", () => {
    const name = "Infeed Conveyor C-310";
    const { drawn } = drawnRow({}, name, { fontScale: 3.1, width: 402 });
    const { maxScale } = saying(drawn, name).props as { maxScale: number };
    assert.ok(maxScale >= 2 && maxScale < 3.1, `${maxScale}`);
  });

  it("shows its number and is a full target", () => {
    const { drawn } = drawnRow({ failed: 0 });
    assert.ok(says(drawn, "3"));
    assert.ok(
      at(drawn.parts.find((p) => p.type === "Press") as Part).height >= 48,
    );
  });
});

describe("other cost", () => {
  it("names the amount on its button, and says a wrong one under its field", () => {
    const sheet = mounted(
      "work-orders/AddOtherCostSheet.tsx",
      "AddOtherCostSheet",
      {
        ...Object.fromEntries(
          [
            "Modal",
            "KeyboardRoom",
            "ScrollView",
            "SheetHeader",
            "PinnedActionBar",
            "Choice",
          ].map((name) => [
            name,
            (p: Record<string, unknown>) =>
              h("View", { children: inline(p.children ?? []) }),
          ]),
        ),
        words: workOrderCopy,
        PinnedBarScope: (p: {
          bar: unknown;
          children: (clearance: number) => unknown;
        }) => h("View", { children: [p.children(80), p.bar] }),
        PrimaryButton: (p: Record<string, unknown>) => h("Press", p),
      },
    );
    const draw = () =>
      last(
        sheet.show(() => ({
          order,
          cost: { currency: "USD", categories: [], add: () => ({ ok: true }) },
          mayAdd: true,
          onClose: () => {},
          onSaved: () => {},
        })),
      );
    const amount = (text: string) => {
      const field = named(draw(), "TextInput")[0];
      assert.ok(field);
      (field.props.onChangeText as (v: string) => void)(text);
      return draw();
    };
    const add = (money: string) =>
      t("mobile.work-orders.steps.addAmount", { amount: money });
    button(amount("42.5"), add(session.movementMoney("USD", "42.5")));
    const rule = t("mobile.work-orders.steps.amountRule");
    assert.equal(inkOf(saying(draw(), rule)), colors.textSecondary);
    const wrong = amount("42.555");
    assert.equal(inkOf(saying(wrong, rule)), colors.redlineText);
    button(wrong, t("mobile.work-orders.otherCost.add"));
  });
});

describe("a hold", () => {
  const reasons = [
    { key: "waiting_on_parts", name: "Waiting on parts" },
    { key: "waiting_on_access", name: "Waiting on access" },
  ];
  const fields = (over: Record<string, unknown> = {}, look: Look = {}) =>
    last(
      mounted(
        "work-orders/HoldPanel.tsx",
        "HoldFields",
        { holdReasonIconOf: () => "hold" },
        look,
      ).show(() => ({
        intro: "It is in progress now.",
        reasons,
        reasonKey: null,
        reasonError: null,
        site: "Reasons at Riverside",
        onChoose: () => {},
        children: h("View", { testID: "note" }),
        ...over,
      })),
    );

  it("marks the chosen reason by its ring, its dot and its fill", () => {
    const drawn = fields({ reasonKey: "waiting_on_access" });
    const [other, chosen] = ["Waiting on parts", "Waiting on access"].map(
      (label) => button(drawn, label),
    ) as [Part, Part];
    assert.deepEqual(
      [other, chosen].map(
        (p) => (p.props.state as { checked: boolean }).checked,
      ),
      [false, true],
    );
    assert.equal(styleOf(chosen).backgroundColor, colors.focusBg);
    assert.equal(styleOf(other).backgroundColor, undefined);
    const dots = drawn.parts.filter(
      (p) => p.type === "View" && styleOf(p).backgroundColor === colors.focus,
    );
    assert.equal(dots.length, 1);
    for (const row of [other, chosen]) assert.ok(at(row).height >= 48);
  });

  it("says what is missing by the reasons, moves nothing and keeps the note", () => {
    const asked = fields();
    const drawn = fields({ reasonError: "Choose a reason" });
    assert.equal(inkOf(saying(drawn, "Choose a reason")), colors.redlineText);
    const note = (d: Drawn) =>
      d.parts.find((p) => p.props.testID === "note") as Part;
    assert.ok(note(drawn));
    // Text is measured shorter here than its line height, the icon isn't.
    assert.ok(Math.abs(at(note(drawn)).y - at(note(asked)).y) <= 2);
  });

  const save = () =>
    h("Press", { label: "Put on hold", style: { height: 56 } });

  it("names the timers it stops and a failed save right above the button", () => {
    const retried: string[] = [];
    const drawn = last(
      mounted("work-orders/HoldPanel.tsx", "HoldFooter", {
        useBottomInset: () => 0,
      }).show(() => ({
        timers: "Your timer stops",
        error: "Not saved",
        onRetry: () => retried.push("retry"),
        children: save(),
      })),
    );
    const bar = at(button(drawn, "Put on hold"));
    for (const line of ["Your timer stops", "Not saved"])
      assert.ok(at(saying(drawn, line)).bottom <= bar.y);
    press(
      button(drawn, t("mobile.work-orders.HoldSection.PutOnHoldSheet.label.2")),
    );
    assert.deepEqual(retried, ["retry"]);
  });

  it("drops the room under its button while the keyboard covers it", () => {
    const under = (keyboard: boolean) => {
      const drawn = last(
        mounted("work-orders/HoldPanel.tsx", "HoldFooter", {
          useBottomInset: () => 34,
          useKeyboardShown: () => keyboard,
        }).show(() => ({ timers: null, error: null, children: save() })),
      );
      const bar = drawn.parts.find((p) => styleOf(p).borderTopWidth === 1);
      assert.ok(bar);
      return at(bar).bottom - at(button(drawn, "Put on hold")).bottom;
    };
    assert.equal(under(false) - under(true), 34);
  });
});

describe("The hold and time sheets at the largest text", () => {
  it("stop the bar's words growing where a pinned bar's do", () => {
    const caps: number[] = [];
    const drawn = last(
      mounted(
        "work-orders/HoldPanel.tsx",
        "HoldFooter",
        {
          useBottomInset: () => 0,
          TextScaleCap: {
            Provider: (p: { value: number; children: unknown }) => {
              caps.push(p.value);
              return p.children;
            },
          },
        },
        { fontScale: 3.1 },
      ).show(() => ({
        timers: "Your timer stops",
        error: null,
        children: h("Press", { label: "Put on hold", style: { height: 56 } }),
      })),
    );
    assert.ok(says(drawn, "Your timer stops"));
    assert.ok(caps.length > 0 && caps.every((cap) => cap === 2));
  });

  const figure = (fontScale: number) => {
    const drawn = last(
      mounted(
        "work-orders/step-blocks.tsx",
        "EntryField",
        {
          TextInput: (p: Record<string, unknown>) =>
            h("View", { ...p, testID: "figure", children: [] }),
        },
        { fontScale, width: 330 },
      ).show(() => ({
        label: "Minutes",
        unit: "Minutes",
        value: "30",
        onChange: () => {},
        keyboard: "number-pad",
      })),
    );
    const input = drawn.parts.find((p) => p.props.testID === "figure") as Part;
    return { input: at(input), unit: at(saying(drawn, "Minutes")) };
  };

  it("keeps a figure's unit beside it at the usual sizes", () => {
    const { input, unit } = figure(1);
    assert.ok(unit.x >= input.x + input.width);
  });

  it("puts a figure's unit under it at the largest, so the figure shows", () => {
    const { input, unit } = figure(3.1);
    assert.ok(unit.y >= input.bottom);
    assert.equal(input.width, 330 - 2 * (spacing.lg + 1));
  });
});

describe("Downtime on an asset's page", () => {
  it("keeps the page's margin around its heading and its work orders", () => {
    for (const platform of platforms) {
      const order = (id: string) => ({
        id,
        asset_id: "a-1",
        status: "in_progress",
        lead_id: "p-1",
        title: "Align case sealer drive",
      });
      const drawn = last(
        mounted(
          "work-orders/WorkOrdersScreen.tsx",
          "PhoneAssetDowntime",
          {
            stopRights,
            StopsSection: () => null,
            codeOf: (o: { id: string }) => o.id,
            PhoneWorkOrderDowntime: () => null,
          },
          { platform, width: 402 },
        ).show(() => ({
          data: {
            assetById: new Map([["a-1", { id: "a-1", state: "active" }]]),
            assets: [{ id: "a-1", state: "active" }],
            orders: [order("WO-0008"), order("WO-0009")],
            roles: ["Technician"],
            personId: "p-1",
            schedule: { crews: [] },
            may: () => false,
          },
          assetId: "a-1",
          onOpenOrder: () => {},
        })),
      );
      const heading = saying(
        drawn,
        t("mobile.work-orders.WorkOrdersScreen.PhoneAssetDowntime.title"),
      );
      const row = drawn.parts.find(
        (p) =>
          p.type === "Press" && String(p.props.label).startsWith("WO-0008"),
      ) as Part;
      assert.equal(at(heading).x, 16);
      assert.equal(at(heading).right, 402 - 16);
      assert.ok(at(row).x >= 32 && at(row).right <= 402 - 32);
    }
  });
});

describe("Time worked while your timer runs", () => {
  const strip = (stopInNextStep: boolean) =>
    last(
      mounted("work-orders/HoldPanel.tsx", "TimeStrip").show(() => ({
        strip: {
          workedText: "1 h 20 min",
          heldText: null,
          timersStopped: false,
          people: [
            {
              personId: "p-1",
              name: "Dana Reyes",
              isViewer: true,
              duration: "1 h 20 min",
              running: true,
              whileOnHold: false,
              stoppedByHoldLine: null,
            },
          ],
          myTimer: {
            canLog: true,
            running: true,
            canStart: false,
            canStop: true,
            stoppedByHoldLine: null,
          },
        },
        startGuarded: false,
        startInBar: false,
        stopInNextStep,
        onStartTimer: () => {},
        onStopTimer: () => {},
        onAddTime: () => {},
      })),
    );

  it("leaves Stop timer to Next step, and has it when no card shows", () => {
    for (const elsewhere of [true, false]) {
      const drawn = strip(elsewhere);
      const labels = drawn.parts
        .filter((p) => p.type === "Press")
        .map((p) => p.props.label);
      assert.deepEqual(
        labels,
        elsewhere ? ["Add time"] : ["Stop timer", "Add time"],
      );
      assert.ok(says(drawn, "Running"));
    }
  });
});

describe("the total a sheet is about", () => {
  const total = (value: string, wrong = false, look: Look = {}) =>
    last(
      mounted("work-orders/HoldPanel.tsx", "TimeTotal", {}, look).show(() => ({
        total: value,
        wrong,
      })),
    );

  it("sets every figure large and steady, and keeps its height as it changes", () => {
    const heightOf = (drawn: Drawn) => at(drawn.parts.at(-1) as Part).height;
    const long = total("1 h 15 min");
    assert.equal(heightOf(total("0 min")), heightOf(long));
    assert.ok(texts(long).every((p) => p.props.tabular === true));
  });

  it("turns red while the amount can't be saved", () => {
    assert.ok(
      texts(total("0 min", true)).every((p) => inkOf(p) === colors.redlineText),
    );
  });

  it("stays inside a narrow screen at the largest text", () => {
    const drawn = total("123 h 59 min", false, { fontScale: 3.1, width: 200 });
    for (const part of texts(drawn)) assert.ok(at(part).right <= 200);
  });
});

describe("what still stops Complete", () => {
  const gap = (props: Record<string, unknown>, look: Look = {}) =>
    last(
      mounted("work-orders/BarGap.tsx", "BarGap", {}, look).show(() => props),
    );

  it("is one full row that names it and opens it", () => {
    let opened = 0;
    const drawn = gap({
      title: "2 fields missing",
      body: "Cause, Remedy",
      action: "Go to Cause",
      onPress: () => opened++,
    });
    const row = button(drawn, "2 fields missing. Cause, Remedy. Go to Cause");
    assert.ok(at(row).height >= 44);
    assert.equal(at(row).width, 358);
    press(row);
    assert.equal(opened, 1);
  });

  it("grows with the text, then shows its title alone and stops at 200%, so the bar leaves the page in view", () => {
    const tall = (fontScale: number) =>
      at(
        button(
          gap(
            { title: "3 steps left", action: "Go to step 3", onPress() {} },
            { fontScale },
          ),
          "3 steps left. Go to step 3",
        ),
      ).height;
    assert.ok(tall(1.4) > tall(1) * 1.2);
    assert.ok(tall(2) < tall(1.4));
    assert.equal(tall(3.1), tall(2));
  });

  it("is words alone when there is nowhere to go", () => {
    const drawn = gap({ title: "Checklist not downloaded" });
    assert.ok(says(drawn, "Checklist not downloaded"));
    assert.ok(!drawn.parts.some((p) => p.type === "Press"));
  });
});

describe("a part of the job", () => {
  const bin = "A-04-2";
  const part = (values: number[]) => ({
    id: "part-1",
    part: "Inlet filter element for a rotary screw compressor",
    name: "Inlet filter element",
    code: "PRT-0042",
    unit: "each",
    cover: "2 on hand",
    quantities: ["Needed", "Held", "Picked", "Short"].map((label, i) => ({
      label,
      value: values[i],
      warning: i === 3 && (values[i] ?? 0) > 0,
    })),
    allocations: [
      { id: "a1", place: `Main store · Cage · ${bin}`, text: "", move: null },
    ],
  });
  const card = (values: number[], look: Look = {}) =>
    last(
      mounted(
        "work-orders/PartCards.tsx",
        "PartCards",
        // The file's own scale: the harness reads functions and styles only.
        { ...session, t: tSession },
        look,
      ).show(() => ({
        rows: [part(values)],
        menu: null,
        onMenu: () => {},
        onMove: () => {},
      })),
    );

  it("keeps the four counts in their columns whatever they come to", () => {
    const spots = (values: number[]) => {
      const drawn = card(values);
      return ["Needed", "Held", "Picked", "Short"].map((label, i) => {
        const count = drawn.parts.find(
          (p) => p.props.accessibilityLabel === `${label}, ${values[i]}`,
        );
        assert.ok(count, label);
        return at(count).x;
      });
    };
    assert.deepEqual(spots([4, 1, 2, 1]), spots([1200000, 0, 1200000, 0]));
  });

  it("gives a name and each count the card's width at the largest text", () => {
    const drawn = card([4, 4, 0, 0], { fontScale: 3.1, width: 370 });
    const room = 370 - 2 * phoneSizes.panel.padding;
    for (const [label, value] of [
      ["Needed", 4],
      ["Short", 0],
    ]) {
      const count = drawn.parts.find(
        (p) => p.props.accessibilityLabel === `${label}, ${value}`,
      );
      assert.ok(count, `${label}`);
      assert.ok(at(count).width >= room - 2, `${at(count).width}`);
    }
  });

  it("shows the bin's code whole, in the codes' face, at every text size", () => {
    for (const look of [{}, { fontScale: 3.1, width: 288 }]) {
      const drawn = card([4, 4, 0, 0], look);
      const place = saying(drawn, `Main store · Cage · ${bin}`);
      assert.equal(place.props.lines, undefined);
      const code = [place.props.children]
        .flat()
        .find((c) => words(c) === bin) as { props: { mono: boolean } };
      assert.equal(code.props.mono, true);
    }
  });

  it("puts the counts two by two at large text", () => {
    const drawn = card([4, 1, 2, 1], { fontScale: 2 });
    const [needed, held, picked] = ["Needed", "Held", "Picked"].map((label) =>
      at(saying(drawn, label)),
    );
    assert.ok(needed && held && picked);
    assert.equal(needed.x, picked.x);
    assert.ok(held.x > needed.x && picked.y > needed.y);
  });
});

describe("the activity timeline", () => {
  const entry = (over: Record<string, unknown> = {}, look: Look = {}) =>
    last(
      mounted("work-orders/Timeline.tsx", "TimelineRow", {}, look).show(() => ({
        icon: "pencil",
        title: "Priority changed",
        time: "4:42 PM",
        ...over,
      })),
    );

  it("ends the time at the right edge, on the line of the title", () => {
    const drawn = entry();
    const time = at(saying(drawn, "4:42 PM"));
    assert.equal(time.right, 358 - 16);
    const longer = at(
      saying(entry({ title: "Dana Reyes", time: "12:05 PM" }), "12:05 PM"),
    );
    assert.equal(longer.right, time.right);
  });

  it("starts the words on one line beside an icon or a person's circle", () => {
    const icon = at(saying(entry(), "Priority changed"));
    const person = at(
      saying(
        entry({
          title: "Dana Reyes",
          mark: h("View", { style: { width: 36, height: 36 } }),
        }),
        "Dana Reyes",
      ),
    );
    assert.equal(icon.x, person.x);
  });

  it("puts the time under a long name at large text", () => {
    const drawn = entry(
      { title: "Alexandria Montgomery-Whitfield" },
      { fontScale: 3.1 },
    );
    const name = at(saying(drawn, "Alexandria Montgomery-Whitfield"));
    const time = at(saying(drawn, "4:42 PM"));
    assert.ok(time.y >= name.bottom);
    assert.equal(time.x, name.x);
  });

  it("says a change is unsent or refused, and opens the reason", () => {
    const state = (over: Record<string, unknown>) =>
      last(
        mounted("work-orders/Timeline.tsx", "SyncState", {
          toneIcons: { amber: "clock", redline: "alert" },
        }).show(() => over),
      );
    const waiting = state({ label: "Not sent yet", tone: "amber" });
    assert.ok(says(waiting, "Not sent yet"));
    assert.ok(waiting.parts.some((p) => p.type === "Icon"));
    let opened = 0;
    const refused = state({
      label: "Not applied",
      tone: "redline",
      onPress: () => opened++,
    });
    const reason = button(refused, "Not applied");
    assert.ok(at(reason).height >= 44);
    press(reason);
    assert.equal(opened, 1);
  });
});

for (const platform of platforms) {
  it(`keeps the offline estimate blank until Use it and queues only on Save, ${platform} (#1515)`, async () => {
    const saved: unknown[] = [];
    const at = Date.parse("2026-12-05T07:50:00Z");
    let connection = "offline";
    const total = {
      at,
      value: { amount: 14.01, reserved_parts: 2, unpriced_parts: 0 },
    };
    let cached: typeof total | null = null;
    const source = {
      read: () => cached,
      load: async () => {
        cached = total;
        return total;
      },
    };
    const sheet = mounted(
      "work-orders/EstimatedCostSheet.tsx",
      "EstimatedCostSheet",
      {
        words: workOrderCopy,
        typedEstimate,
        suggestionLines,
        useShellStatus: () => ({ connection }),
        useLeaveForm: () => () => {},
        Modal: host("View"),
        KeyboardRoom: host("View"),
        ScrollView: host("View"),
        SheetHeader: host("View"),
        PinnedActionBar: host("View"),
        PinnedBarScope: (p: {
          bar: unknown;
          children: (clearance: number) => unknown;
        }) => h("View", { children: [p.children(80), p.bar] }),
        PrimaryButton: host("Press"),
      },
      { platform },
    );
    const draw = () =>
      last(
        sheet.show(() => ({
          order: {
            id: "wo-1",
            estimated_cost: null,
            estimated_hours: 2.5,
            planned_headcount: 4,
          },
          currency: "EUR",
          timeZone: "UTC",
          estimate: { source, syncedAt: at },
          onSave: (amount: unknown) => saved.push(amount),
        })),
      );
    const amount = () => named(draw(), "TextInput")[0]?.props;
    assert.equal(amount()?.value, "");
    saying(draw(), "No signal since 07:50");
    saying(draw(), "The reserved parts total is unavailable.");
    assert.ok(!draw().parts.some((p) => p.props.label === "Use it"));
    connection = "online";
    draw();
    await Promise.resolve();
    const online = draw();
    saying(online, "Labour hours 10 h, not in this amount");
    assert.ok(
      !texts(online).some((part) =>
        words(part.props.children).includes("As of"),
      ),
    );
    connection = "offline";
    saying(draw(), "As of 07:50, before the signal went.");
    assert.equal(amount()?.value, "");
    saying(draw(), "Labour hours 10 h, not in this amount");
    connection = "online";
    assert.ok(!draw().parts.some((p) => p.props.label === "Use it"));
    connection = "offline";
    press(button(draw(), "Use it"));
    assert.equal(amount()?.value, "14.01");
    assert.deepEqual(saved, []);
    const type = amount()?.onChangeText as (text: string) => void;
    type("1.001");
    assert.equal(button(draw(), "Save on this phone").props.disabled, true);
    type("21,09");
    press(button(draw(), "Save on this phone"));
    assert.deepEqual(saved, [21.09]);
  });
}
