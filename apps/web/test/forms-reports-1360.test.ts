import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { t } from "@hum/i18n/web";
import {
  type Backlog,
  defaultCloseOutSetting,
  defaultPrioritySetting,
  extraReportField,
  isReportBacklogChart,
  newReportChart,
  pmRecoveryLeaveOutText,
  pmRecoveryNotices,
  pmRecoveryPlanCopy,
  pmRecoveryPlanFirstText,
  pmRecoverySaveText,
  type ReportRun,
  readHandoverAnswer,
  reportBacklogResult,
} from "@hum/session";
import { createProposalGuard } from "../src/proposal-press.ts";
import type { HandoverState } from "../src/reports/delivery/handover-session.ts";
import {
  button,
  choices,
  type Drawn,
  deep,
  elements,
  type Mounted,
  mount,
  nameOf,
  one,
  unmountAll,
} from "./drive-component.ts";
import {
  field,
  leave,
  mountPart,
  open,
  pressed,
  problem,
  send,
  settle,
  type,
} from "./drive-form.ts";
import { CREW_A, DAY_SHIFT, order, SITE, ZONE } from "./week-fixtures.ts";

const { Modal, Primary } = await import("../src/asset-types/TypeDialogs.tsx");
const { workOrdersCopy } = await import("../src/work-orders-copy.ts");
const { closeOutCopy } = await import("../src/close-out-copy.ts");
const { shownDetail } = await import("../src/work-orders-model.ts");
const { mediaCopy } = await import("../src/media-copy.ts");
const { readinessCopy } = await import("../src/readiness-copy.ts");
const { SchedulePanel } = await import(
  "../src/reports/delivery/SchedulePanel.tsx"
);
const { HandoverPanel } = await import(
  "../src/reports/delivery/HandoverPanel.tsx"
);
const { NameForm, AddPerson } = await import(
  "../src/reports/library/pieces.tsx"
);
const { OrganizeReport } = await import(
  "../src/reports/library/ReportFolders.tsx"
);
const { SharingList } = await import(
  "../src/reports/library/ReportSharing.tsx"
);
const { ReportActivity } = await import(
  "../src/reports/library/ReportActivity.tsx"
);
const { audienceOptions } = await import(
  "../src/reports/library/report-library-model.ts"
);
const { NumberField, DaysField } = await import(
  "../src/reports/builder/fields.tsx"
);
const { CombinedSettings } = await import(
  "../src/reports/combined/CombinedPanel.tsx"
);
const { newCombination } = await import(
  "../src/reports/combined/combined-edits.ts"
);
const { ChooseDates } = await import("../src/reports/ChooseDates.tsx");
const { RecoveryPlan } = await import("../src/reports/RecoveryPlan.tsx");
const { createScheduleSession, newScheduleForm } = await import(
  "../src/reports/delivery/schedule-session.ts"
);
const { pmComplianceDatesProblemText } = await import(
  "../src/pm-compliance-copy.ts"
);
const { ActivityKindSelect } = await import("../src/audit/RecordActivity.tsx");
const { CloseOutEditor } = await import(
  "../src/work-orders/CloseOutSection.tsx"
);
const { GuestInvite } = await import("../src/work-orders/GuestInvite.tsx");
const { WorkOrderDialogs } = await import(
  "../src/work-orders/WorkOrderDialogs.tsx"
);

const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const TODAY = "2026-12-24";
const noop = () => {};

/** What a form sent. Nothing gets an answer unless a test gives one. */
let sent: unknown[][] = [];
const unanswered = (...what: unknown[]) => {
  sent.push(what);
  return new Promise<never>(noop);
};
const network = globalThis.fetch;
/** Answers the last request; else it waits. */
let answer: ((body: unknown, status?: number) => void) | undefined;
beforeEach(() => {
  sent = [];
  globalThis.fetch = (...what) => {
    sent.push(what);
    return new Promise((done) => {
      answer = (body, status = 200) => done(Response.json(body, { status }));
    });
  };
});
afterEach(() => {
  unmountAll();
  globalThis.fetch = network;
});

const form = (component: unknown, props: object) =>
  mount(component as Drawn["type"], {
    online: true,
    onClose: noop,
    ...props,
  });
/** A form whose page says when it is saving, once `on` is called. */
function hosted(component: unknown, on: string, props: object): Mounted {
  const answer = (...what: unknown[]) => {
    page.update({ ...now, busy: true, disabled: true });
    return unanswered(...what);
  };
  const now = { online: true, busy: false, ...props, [on]: answer };
  const page = form(component, now);
  return page;
}
/** Presses the button that says this; one that is off does nothing. */
function press(page: Mounted, words: string) {
  const { props } = button(page.tree(), words);
  if (!props.disabled) props.onClick(pressed());
}
/** The buttons that show they are working. */
const working = (tree: unknown) =>
  elements(tree).filter((element) =>
    nameOf(element) === "Primary"
      ? element.props.busy
      : element.props["aria-busy"] === true,
  );
/** The buttons that still answer a press. */
const pressable = (tree: unknown) =>
  elements(tree).filter((element) =>
    ["Primary", "Secondary"].includes(nameOf(element))
      ? !element.props.busy
      : element.type === "button" && !element.props.disabled,
  );

/** One of a work order's dialogs. Its writes get no answer, unless `page` does. */
function workOrderDialog(name: string, dialog: object, over = {}, page = {}) {
  const status = "planned";
  const work = order({ status, ...over });
  const shared = {
    detail: { work_order: work, events: [] },
    subTypes: [],
    assets: [],
    places: [],
    setting: defaultPrioritySetting,
    mayOverride: true,
    mayPlanLabour: true,
    timeZone: ZONE,
    plan: { shifts: [DAY_SHIFT], crews: [CREW_A], people: [], today: TODAY },
    works: new Proxy({}, { get: () => unanswered }),
    online: true,
    notify: noop,
    onClose: noop,
    onRefused: noop,
    mayBuildChecklists: false,
    onCreated: noop,
    onNext: noop,
    dialog: { id: work.id, from: status, ...dialog },
    ...page,
  };
  return mountPart(form(WorkOrderDialogs, shared), name);
}

/** The form of a report's schedule, over a session that keeps what is typed. */
function schedule(over: object, busy: "preview" | "save" | null = null) {
  const owner = { person_id: uuid(9), name: "Alex Doe" };
  const saved = { access: "owner", id: uuid(2) };
  const state = {
    load: "ready",
    schedules: [],
    people: [owner],
    form: { ...newScheduleForm(uuid(3), owner.person_id), ...over },
    preview: null,
    busy,
    problem: null,
    deliveries: {},
  };
  const wait = (next: typeof busy) => {
    state.busy = next;
    screen.update(props);
  };
  const session = {
    open: noop,
    leave: noop,
    change(next: object) {
      state.form = { ...state.form, ...next };
      screen.update(props);
    },
    preview: () => wait("preview"),
    save: () => wait("save"),
  };
  const props = {
    online: true,
    state,
    session,
    report: { saved },
    person: owner,
  };
  const screen = form(SchedulePanel, props);
  const editor = mountPart(screen, "ScheduleEditor", { redraw: true });
  return { ...editor, answered: () => wait(null) };
}

const AT = "2026-12-22T08:00:00.000Z";
/** A handover, whose saves are given their answer by the test. */
function handover(decide: (...what: unknown[]) => Promise<unknown>) {
  const chart = newReportChart(uuid(3), "backlog_count");
  assert.ok(isReportBacklogChart(chart));
  const backlog: Backlog = {
    state: "available",
    site_id: SITE,
    as_of: AT,
    definition: "How Backlog is counted",
    limits: { count: null, hours: null },
    orders: [],
  };
  const run: ReportRun = {
    id: uuid(10),
    report_id: uuid(2),
    name: "Sample report",
    state: "ready",
    progress: { done: 1, total: 1 },
    started_at: AT,
    finished_at: AT,
    results: [reportBacklogResult(chart, backlog)],
  };
  const [figure] = readHandoverAnswer({ figures: ["f1"] }, run) ?? [];
  assert.ok(figure);
  const source = { kind: "report", report_id: run.report_id, view_id: null };
  const state = {
    phase: "ready",
    source,
    run,
    progress: null,
    cancelling: false,
    offline: false,
    saved: {
      id: uuid(50),
      revision: 1,
      report_id: run.report_id,
      summary: [{ ...figure, id: uuid(60), decision: "drafted", note: null }],
      withheld: [
        {
          id: uuid(61),
          chart: figure.chart,
          group: figure.group,
          reason: "outdated",
        },
      ],
      commentary: "",
    },
    earlier: [],
    words: "",
    busy: null as HandoverState["busy"],
    problem: null,
    noDraft: null,
  };
  const say = (busy: HandoverState["busy"]) => {
    state.busy = busy;
    screen.update(props);
  };
  const save = async (...what: unknown[]) => {
    say("saving");
    const saved = await decide(...what);
    say(null);
    return saved;
  };
  const session = { check: noop, decide: save, discardSummary: save };
  const props = {
    online: true,
    state,
    session,
    report: { name: run.name, source, run, saved: null },
    timeZone: ZONE,
    fileBusy: false,
    onPdf: noop,
  };
  const screen = form(HandoverPanel, props);
  return { screen, line: mountPart(screen, "Line", { redraw: true }), say };
}
/** One line of a handover, with its note open. */
function handoverLine(decide: (...what: unknown[]) => Promise<unknown>) {
  const { line: page } = handover(decide);
  press(page, t("web.report-delivery.handover.addNote"));
  return page;
}

const TAGS = t("web.report-library.tags.label");
/** A person's own tags on a report. */
const tags = (over = {}) =>
  form(OrganizeReport, {
    siteId: SITE,
    onSignedOut: noop,
    onChanged: noop,
    report: { report_id: uuid(2), tags: [] },
    folders: [],
    ...over,
  });

/** The dates that narrow a report's activity. */
const activityDays = () =>
  mountPart(
    form(ReportActivity, {
      siteId: SITE,
      timeZone: ZONE,
      online: false,
      onSignedOut: noop,
      people: [],
      reports: [],
    }),
    "Days",
    { redraw: true },
  );

/** A new filter on a date, in a report of combined records. */
function dateFilter() {
  const built = { id: uuid(7), name: "Built on", kind: "date" } as const;
  const date = extraReportField("asset_type", "asset", built, "Pump");
  const settings = form(CombinedSettings, {
    item: newCombination(uuid(4)),
    fields: [date],
    timeZone: ZONE,
    disabled: false,
    onRemove: noop,
  });
  const filter = mountPart(mountPart(settings, "Filters"), "NewFilter", {
    props: { onAdd: unanswered },
  });
  one(filter.tree(), "SelectField").props.onChange(date.id);
  const value = mountPart(filter, "FilterValue", { redraw: true });
  return { filter, days: mountPart(value, "DateRange", { redraw: true }) };
}

describe("a dialog that is saving", () => {
  it("doesn't send again on Enter", () => {
    let saves = 0;
    const page = form(Modal, {
      width: 480,
      title: "Rename",
      busy: true,
      body: null,
      actions: null,
      onSubmit: () => {
        saves += 1;
      },
    });
    send(page);
    assert.equal(saves, 0);
  });

  it("shows its button working, in its own colour", () => {
    const say = { online: true, label: "Delete", busyLabel: "Deleting…" };
    const drawn = (props: object) =>
      one(form(Primary, { ...say, ...props }).tree(), "button").props;
    const deleting = drawn({ busy: true, destructive: true });
    assert.equal(deleting["aria-busy"], true);
    assert.equal(deleting["aria-disabled"], true);
    assert.equal(deleting.className, "hum-btn is-destructive");
    assert.equal(drawn({ busy: false }).className, "hum-btn hum-btn--primary");
  });
});

interface Form {
  open: () => Mounted;
  /** What is filled in before it is sent. */
  filled?: [label: string, value: string][];
  /** Sends it; its own send button when left out. */
  sends?: (page: Mounted) => void;
  /** Its fields that are components of their own. */
  inner?: string[];
}
const PERSON = {
  id: uuid(8),
  name: "Alex Doe",
  roles: ["Technician"],
  active: true,
};
const SHARING = ["PersonChoice", "Choice", "AccessChoice", "AddPerson"];
const sharing = (on: string) =>
  hosted(SharingList, on, {
    shared: { audiences: [], blocks: [], readers: [] },
    grants: [],
    people: [PERSON],
    crews: [],
    ownerId: uuid(9),
  });
/** What can be changed, in the form and in the parts it is made of. */
const stillOpen = (tree: unknown, inner: string[] = []) => [
  ...new Set([
    ...open(tree),
    ...elements(tree)
      .filter((element) => inner.includes(nameOf(element)))
      .flatMap(({ type, props }) => open(deep(type as () => unknown, props))),
  ]),
];

const forms: Record<string, Form> = {
  "a new priority": {
    open: () => {
      const page = workOrderDialog("PriorityDialog", { kind: "priority" });
      one(page.tree(), "PriorityFields").props.onPick(1);
      one(page.tree(), "PriorityFields").props.onReason("Leaks more");
      return page;
    },
    inner: ["PriorityFields"],
  },
  "a move back": {
    open: () => workOrderDialog("ReasonDialog", { kind: "back", to: "ready" }),
    filled: [[workOrdersCopy.reason, "Waiting on a seal"]],
  },
  "closing work": {
    open: () => workOrderDialog("CloseDialog", { kind: "close", to: "closed" }),
  },
  "which checks count": {
    open: () => {
      const page = workOrderDialog("ChooseChecksDialog", {
        kind: "readinessChoose",
      });
      const [check] = open(page.tree());
      check?.props.onChange(!check.props.isSelected);
      return page;
    },
  },
  "a check set back": {
    open: () =>
      workOrderDialog("SetBackDialog", {
        kind: "readinessSetBack",
        check: "parts",
      }),
    filled: [[readinessCopy.note, "Seal is missing"]],
  },
  "a deleted recording": {
    open: () =>
      workOrderDialog("DeleteRecordingDialog", {
        kind: "deleteRecording",
        media: uuid(5),
      }),
  },
  "a missing recording": {
    open: () =>
      workOrderDialog("MarkMissingDialog", {
        kind: "markMissing",
        media: uuid(5),
        mediaKind: "voice",
      }),
    filled: [[mediaCopy.reason, "The phone was lost"]],
  },
  "a guest's invite": {
    open: () => {
      const page = form(GuestInvite, { invite: unanswered, today: TODAY });
      const [opens] = elements(page.tree()).filter((e) => e.type === "button");
      opens?.props.onClick();
      return page;
    },
    filled: [
      [workOrdersCopy.guestName, "Alex Doe"],
      [workOrdersCopy.guestEmail, "alex@example.com"],
      [workOrdersCopy.guestEndsOn, "2026-12-31"],
    ],
    sends: (page) => press(page, workOrdersCopy.sendGuestInvite),
  },
  "a report's name": {
    open: () =>
      hosted(NameForm, "onSubmit", {
        label: "Name",
        submit: "Create",
        max: 80,
      }),
    filled: [["Name", "Weekly backlog"]],
  },
  "a report's tags": { open: tags, filled: [[TAGS, "pumps, weekly"]] },
  "a person who gets a report": {
    open: () => {
      const page = sharing("onGrant");
      one(page.tree(), "PersonChoice").props.onChange(PERSON.id);
      return page;
    },
    sends: (page) => press(page, t("web.report-library.share.withPerson")),
    inner: SHARING,
  },
  "a group that gets a report": {
    open: () => {
      const page = sharing("onShare");
      const [everyone] = audienceOptions([]);
      one(page.tree(), "Choice").props.onChange(everyone?.key);
      return page;
    },
    sends: (page) => press(page, t("web.report-library.share.withGroup")),
    inner: SHARING,
  },
  "a person kept out of a report": {
    open: () => {
      const page = hosted(AddPerson, "onAdd", {
        label: "Person",
        submit: "Block",
        people: [PERSON],
      });
      one(page.tree(), "PersonChoice").props.onChange(PERSON.id);
      return page;
    },
    sends: (page) => press(page, "Block"),
    inner: ["PersonChoice"],
  },
  "a note on a handover's line": {
    open: () => handoverLine(unanswered),
    filled: [[t("web.report-delivery.handover.noteLabel"), "Parts on Monday."]],
    sends: (page) => press(page, t("web.report-delivery.handover.saveNote")),
  },
};

describe("while a form is sending", () => {
  for (const [
    name,
    { open: opens, filled = [], inner, ...form },
  ] of Object.entries(forms))
    it(`${name} can't be changed or sent again`, () => {
      const page = opens();
      for (const [label, value] of filled) type(page, label, value);
      if (filled.length > 0 || inner)
        assert.notEqual(stillOpen(page.tree(), inner).length, 0);
      assert.deepEqual(working(page.tree()), []);
      const sends = form.sends ?? ((page: Mounted) => void send(page));
      sends(page);
      sends(page);
      assert.equal(sent.length, 1);
      assert.deepEqual(stillOpen(page.tree(), inner).map(nameOf), []);
      assert.equal(working(page.tree()).length, 1);
      assert.deepEqual(pressable(page.tree()), []);
      for (const [label, value] of filled)
        assert.equal(field(page.tree(), label).props.value, value);
    });

  for (const busy of ["preview", "save"] as const)
    it(`a schedule can't be changed while it waits for its ${busy}`, () => {
      for (const cadence of ["weekly", "monthly"])
        assert.notEqual(open(schedule({ cadence }).tree()).length, 0);
      for (const cadence of ["weekly", "monthly"]) {
        const tree = schedule({ cadence }, busy).tree();
        assert.deepEqual(open(tree).map(nameOf), []);
        assert.equal(working(tree).length, 1);
        const [cancel, ...others] = pressable(tree);
        assert.deepEqual(others, []);
        assert.equal(cancel?.props.children, t("web.report-delivery.cancel"));
      }
    });
});

describe("what was picked or written, once the answer is there", () => {
  it("a person stays picked until the report is shared with them", () => {
    const page = sharing("onGrant");
    const picked = () => one(page.tree(), "PersonChoice").props.value;
    one(page.tree(), "PersonChoice").props.onChange(PERSON.id);
    press(page, t("web.report-library.share.withPerson"));
    assert.equal(picked(), PERSON.id, "it may still be refused");
    const [person, access, clear] = sent[0] ?? [];
    assert.deepEqual([person, access], [PERSON.id, "viewer"]);
    (clear as () => void)();
    assert.equal(picked(), "");
  });

  it("a note stays open when it isn't saved, and closes when it is", async () => {
    const label = t("web.report-delivery.handover.noteLabel");
    for (const saved of [false, true]) {
      const page = handoverLine(async () => saved);
      type(page, label, "Parts on Monday.");
      press(page, t("web.report-delivery.handover.saveNote"));
      await settle();
      const kept = elements(page.tree()).filter((e) => e.type === "textarea");
      assert.deepEqual(
        kept.map(({ props }) => [props.value, props.disabled]),
        saved ? [] : [["Parts on Monday.", false]],
      );
    }
  });

  it("a note that isn't saved is sent again as it was", async () => {
    const decided: unknown[] = [];
    const page = handoverLine(async (...what) => decided.push(what) > 1);
    type(page, t("web.report-delivery.handover.noteLabel"), "Parts on Monday.");
    for (const [times, left] of [
      [1, 1],
      [2, 0],
    ]) {
      press(page, t("web.report-delivery.handover.saveNote"));
      await settle();
      assert.equal(decided.length, times);
      const notes = elements(page.tree()).filter((e) => e.type === "textarea");
      assert.equal(notes.length, left);
    }
    assert.deepEqual(decided[1], decided[0]);
  });
});

describe("a report's settings Hum didn't save", () => {
  /** What the form says about its last save. */
  const notice = (page: Mounted) =>
    one(mountPart(page, "ActionNotice").tree(), "p").props.children;
  const failed = t("web.report-library.error.other");

  it("keeps the tags, says why, and sends the same again", async () => {
    const page = tags();
    const kept = () => {
      const { value, disabled } = field(page.tree(), TAGS).props;
      return [value, disabled];
    };
    type(page, TAGS, "pumps, line 3");
    send(page);
    answer?.({ error: "internal" }, 500);
    await settle();
    assert.deepEqual(
      [notice(page), kept()],
      [failed, ["pumps, line 3", false]],
    );

    send(page);
    assert.equal(notice(page), undefined, "not while it is sent again");
    assert.equal(sent.length, 2);
    assert.deepEqual(sent[1], sent[0]);
    answer?.({
      report_id: uuid(2),
      name: "Sample report",
      access: "owner",
      owner: { person_id: uuid(9), name: "Alex Doe" },
      favorite: false,
      tags: ["pumps", "line 3"],
      opened_at: null,
      folder_ids: [],
    });
    await settle();
    assert.equal(notice(page), t("web.report-library.tags.saved"));
  });

  it("says so once the report is closed to the person, and keeps the tags", async () => {
    const page = tags();
    type(page, TAGS, "pumps");
    send(page);
    answer?.({ error: "access_refused" }, 403);
    await settle();
    assert.equal(notice(page), t("web.report-library.error.refused"));
    assert.equal(field(page.tree(), TAGS).props.value, "pumps");
  });

  it("tells the page once the person is signed out", async () => {
    let signedOut = 0;
    const page = tags({ onSignedOut: () => (signedOut += 1) });
    type(page, TAGS, "pumps");
    send(page);
    answer?.({ error: "session_ended" }, 401);
    await settle();
    assert.equal(signedOut, 1);
  });
});

describe("a report's schedule Hum didn't save", () => {
  const at = "2026-12-28T13:00:00.000Z";
  const owner = { person_id: uuid(9), name: "Alex Doe" };
  const no = (error: string) => ({ ok: false as const, error: { error } });
  const ok = <T>(value: T) => ({ ok: true as const, value });
  const save = t("web.report-delivery.schedule.save");

  /** A new schedule, previewed, whose saves get these errors, then are taken. */
  async function scheduled(...errors: string[]) {
    const saves: unknown[][] = [];
    const never = () => new Promise<never>(noop);
    const session = createScheduleSession({
      site: SITE,
      api: {
        list: async () => ok([]),
        preview: async () =>
          ok({
            next_run_at: at,
            time_zone: ZONE,
            mail_ready: true,
            recipients: [{ ...owner, state: "ready", summary: null }],
          }),
        save: async (_site, report, id, body) => {
          saves.push([id, body]);
          const error = errors.shift();
          if (error) return no(error);
          return ok({
            ...body,
            id,
            report_id: report,
            revision: 1,
            time_zone: ZONE,
            next_run_at: at,
            paused: null,
          });
        },
        pause: never,
        resume: never,
        deliveries: never,
        retry: never,
      },
      sharing: {
        read: async () => ok({ audiences: [], blocks: [], readers: [] }),
      },
      onSignedOut: noop,
      newId: () => uuid(3),
    });
    const report = { saved: { access: "owner", id: uuid(2) } };
    const props = () => ({
      online: true,
      state: session.current(),
      session,
      report,
      person: owner,
    });
    const page = form(SchedulePanel, props());
    session.subscribe(() => page.update(props()));
    await session.open(report.saved.id, owner);
    session.add();
    session.change({ time: "06:15" });
    await session.preview();
    const editor = () => mountPart(page, "ScheduleEditor", { redraw: true });
    return { page, editor, saves };
  }
  const alerts = (tree: unknown) =>
    elements(tree)
      .filter(({ props }) => props.role === "alert")
      .map(({ props }) => props.children);

  it("keeps the settings, says why, and sends the same again", async () => {
    const { page, editor, saves } = await scheduled("internal");
    const shown = editor();
    press(shown, save);
    await settle();
    const time = t("web.report-delivery.schedule.time");
    assert.deepEqual(alerts(shown.tree()), [
      t("web.report-delivery.problem.server"),
    ]);
    assert.equal(field(shown.tree(), time).props.value, "06:15");

    press(shown, save);
    await settle();
    assert.equal(saves.length, 2);
    assert.deepEqual(saves[1], saves[0]);
    const drawn = elements(page.tree()).map(nameOf);
    assert.ok(!drawn.includes("ScheduleEditor"));
    assert.ok(drawn.includes("ScheduleRow"));
  });

  it("closes, and says so, once the report isn't the person's any more", async () => {
    const { page, editor, saves } = await scheduled("access_refused");
    press(editor(), save);
    await settle();
    assert.equal(saves.length, 1);
    const drawn = elements(page.tree());
    assert.deepEqual(
      drawn.map(({ props }) => [props.role, props.children]),
      [["status", t("web.report-delivery.gone")]],
    );
  });
});

interface Checked {
  open: () => Mounted;
  /** What is entered before it. */
  filled?: [label: string, value: string][];
  label: string;
  wrong: string;
  right: string;
  says: string;
}
const wrongOrder = t("web.report-builder.period.wrongOrder");
const nameTaken = t("web.report-library.error.nameTaken");
const nameForm = () =>
  form(NameForm, {
    label: "Name",
    submit: "Create",
    max: 80,
    busy: false,
    disabled: false,
    taken: (name: string) => name === "Weekly backlog",
    onSubmit: unanswered,
  });
const checked: Record<string, Checked> = {
  "a report's name that is taken": {
    open: nameForm,
    label: "Name",
    wrong: "Weekly backlog",
    right: "Daily backlog",
    says: nameTaken,
  },
  "a report's tag that is too long": {
    open: tags,
    label: TAGS,
    wrong: "x".repeat(200),
    right: "pumps",
    says: t("web.report-library.tags.tooLong"),
  },
  "a schedule's day": {
    open: () => schedule({ cadence: "monthly" }),
    label: t("web.report-delivery.schedule.day"),
    wrong: "32",
    right: "31",
    says: t("web.report-delivery.schedule.dayProblem"),
  },
  "a schedule's time": {
    open: () => schedule({}),
    label: t("web.report-delivery.schedule.time"),
    wrong: "",
    right: "07:30",
    says: t("web.report-delivery.schedule.timeProblem"),
  },
  "a number in the builder": {
    open: () =>
      form(NumberField, { label: "Limit", value: 5, min: 1, max: 9, onCommit }),
    label: "Limit",
    wrong: "11",
    right: "8",
    says: t("web.report-builder.numberBetween", { min: 1, max: 9 }),
  },
  "a chart's dates": {
    open: () =>
      form(DaysField, {
        label: "Dates",
        value: { from: "2026-12-07", to: "2026-12-13" },
        onCommit,
      }),
    label: t("web.report-builder.period.to"),
    wrong: "2026-12-01",
    right: "2026-12-14",
    says: wrongOrder,
  },
  "the dates of a report's activity": {
    open: activityDays,
    filled: [[t("web.report-library.activity.from"), "2026-12-07"]],
    label: t("web.report-library.activity.to"),
    wrong: "2026-12-01",
    right: "2026-12-14",
    says: t("web.report-library.activity.dates"),
  },
  "the dates of a filter": {
    open: () => dateFilter().days,
    filled: [[t("web.report-combined.filter.from"), "2026-12-07"]],
    label: t("web.report-combined.filter.to"),
    wrong: "2026-12-01",
    right: "2026-12-14",
    says: wrongOrder,
  },
};
const committed: unknown[] = [];
const onCommit = (value: unknown) => committed.push(value);

/** The pointer goes down on a button: the field is left before the click. */
function pressOn(page: Mounted, label: string) {
  const down = new Event("mousedown");
  const target = { closest: () => ({ tagName: "BUTTON" }) };
  Object.defineProperty(down, "target", { value: target });
  document.dispatchEvent(down);
  leave(page, label, "press");
}

describe("a work order's dialog Hum didn't save", () => {
  const { refused, serverErrorNote } = workOrdersCopy;

  /** A new priority with its reason. Each send waits for `answered`. */
  function newPriority() {
    const told: string[] = [];
    let answered: (result: unknown) => void = noop;
    const page = workOrderDialog(
      "PriorityDialog",
      { kind: "priority" },
      {},
      {
        works: {
          changePriority: (...what: unknown[]) => {
            sent.push(what);
            return new Promise((done) => {
              answered = done;
            });
          },
        },
        onClose: () => told.push("closed"),
        onRefused: () => told.push("read again"),
      },
    );
    const fields = () => one(page.tree(), "PriorityFields").props;
    fields().onPick(1);
    fields().onReason("Leaks more");
    return {
      told,
      send: () => send(page),
      answer: async (result: unknown) => {
        answered(result);
        await settle();
      },
      now: () => {
        const { picked, reason, busy } = fields();
        return [picked, reason, busy, one(page.tree(), "Modal").props.note];
      },
    };
  }

  it("keeps what was chosen and typed, says why, and sends the same again", async () => {
    const dialog = newPriority();
    dialog.send();
    await dialog.answer({ ok: false, error: { error: "server_error" } });
    assert.deepEqual(dialog.now(), [1, "Leaks more", false, serverErrorNote]);
    assert.deepEqual(dialog.told, []);

    dialog.send();
    assert.deepEqual(dialog.now(), [1, "Leaks more", true, ""]);
    assert.equal(sent.length, 2);
    assert.deepEqual(sent[1], sent[0]);
    await dialog.answer({
      ok: true,
      value: { work_order: order({ priority: 1 }) },
    });
    assert.deepEqual(dialog.told, ["closed"]);
  });

  it("says so once the person's role no longer allows it, and keeps what was typed", async () => {
    const dialog = newPriority();
    dialog.send();
    await dialog.answer({ ok: false, error: { error: "role_refused" } });
    assert.deepEqual(dialog.now(), [
      1,
      "Leaks more",
      false,
      refused.role_refused,
    ]);
    assert.deepEqual(dialog.told, ["read again"]);
  });
});

describe("a close-out Hum didn't save", () => {
  /** A close-out with a problem picked. Each send waits for `answered`. */
  function closeOut() {
    const told: string[] = [];
    let answered: (result: unknown) => void = noop;
    const work = order({ status: "in_progress" });
    const page = form(CloseOutEditor, {
      proposalEdits: {
        key: "",
        edits: {},
        setEdits: () => {},
        openRow: { current: null, guard: createProposalGuard() },
      },
      detail: shownDetail(undefined, work),
      setting: { kind: "loaded", setting: defaultCloseOutSetting },
      siteName: "North works",
      siteCode: "NW",
      timeZone: ZONE,
      nowIso: "2026-12-24T10:00:00.000Z",
      viewer: { id: uuid(9), name: "Alex Doe" },
      people: [],
      timeRows: [],
      works: {
        editCloseOut: (...what: unknown[]) => {
          sent.push(what);
          return new Promise((done) => {
            answered = done;
          });
        },
      },
      notify: (text: string) => told.push(text),
      onRefused: () => told.push("read again"),
      checklist: null,
      mayBuildChecklists: false,
      saveForLater: true,
      onCancel: () => told.push("cancelled"),
      onCompleted: () => told.push("closed"),
      onRetryLists: noop,
      onReconnect: noop,
      onChecklistBlocked: noop,
      checklistReady: true,
      mayDecideDraft: false,
    });
    const problemField = () =>
      elements(page.tree()).filter((e) => nameOf(e) === "Select")[0]?.props;
    const picked = defaultCloseOutSetting.lists[work.work_type].problem[0]?.key;
    problemField()?.onChange({ target: { value: picked } });
    return {
      told,
      picked,
      send: () => press(page, closeOutCopy.saveForLater),
      answer: async (result: unknown) => {
        answered(result);
        await settle();
      },
      now: () => [
        problemField()?.value,
        problemField()?.disabled,
        elements(page.tree())
          .filter((e) => e.props.role === "alert")
          .map((e) => elements(e).find(({ type }) => type === "p"))
          .map((line) => line?.props.children),
      ],
    };
  }

  it("keeps what was picked, says why, and sends the same again", async () => {
    const page = closeOut();
    page.send();
    await page.answer({ ok: false, error: { error: "server_error" } });
    assert.deepEqual(page.now(), [
      page.picked,
      false,
      [workOrdersCopy.serverErrorNote],
    ]);
    assert.deepEqual(page.told, []);

    page.send();
    assert.deepEqual(page.now(), [page.picked, true, []]);
    assert.equal(sent.length, 2);
    assert.deepEqual(sent[1], sent[0]);
    await page.answer({ ok: true, value: {} });
    assert.deepEqual(page.told, [closeOutCopy.savedForLater, "closed"]);
  });

  it("says so once the person's role no longer allows it, and keeps what was picked", async () => {
    const page = closeOut();
    page.send();
    await page.answer({ ok: false, error: { error: "role_refused" } });
    assert.deepEqual(page.now(), [
      page.picked,
      false,
      [workOrdersCopy.refused.role_refused],
    ]);
    assert.deepEqual(page.told, ["read again"]);
  });
});

describe("a wrong value in a report's settings", () => {
  for (const [
    name,
    { open: opens, filled = [], label, ...value },
  ] of Object.entries(checked)) {
    it(`${name} is named when the field is left, not while typing`, () => {
      const page = opens();
      const says = () => problem(page.tree(), label);
      for (const [other, entered] of filled) type(page, other, entered);
      type(page, label, value.wrong);
      assert.equal(says(), undefined);
      leave(page, label, "keyboard");
      assert.equal(says(), value.says);
      assert.equal(field(page.tree(), label).props["aria-invalid"], true);
      type(page, label, value.right);
      assert.equal(says(), undefined);
      type(page, label, value.wrong);
      assert.equal(says(), undefined, "typed again, not left yet");
    });

    it(`${name} lets a pressed button go first`, () => {
      const page = opens();
      for (const [other, entered] of filled) type(page, other, entered);
      type(page, label, value.wrong);
      pressOn(page, label);
      assert.equal(problem(page.tree(), label), undefined);
      document.dispatchEvent(new Event("click"));
      assert.equal(problem(page.tree(), label), value.says);
    });
  }

  it("a name that is taken is not sent, and is named then too", () => {
    const page = nameForm();
    type(page, "Name", "Weekly backlog");
    const { disabled } = button(page.tree(), "Create").props;
    assert.equal(disabled, false, "Enter needs a button that is on");
    send(page);
    assert.equal(sent.length, 0);
    assert.equal(problem(page.tree(), "Name"), nameTaken);
  });

  it("a tag that is too long is not saved, and is named then too", () => {
    const page = tags();
    type(page, TAGS, "x".repeat(200));
    send(page);
    assert.equal(sent.length, 0);
    assert.equal(
      problem(page.tree(), TAGS),
      t("web.report-library.tags.tooLong"),
    );
  });

  it("a filter that ends before it starts is not added, and keeps its dates", () => {
    const { filter, days } = dateFilter();
    const from = t("web.report-combined.filter.from");
    const to = t("web.report-combined.filter.to");
    type(days, from, "2026-12-07");
    type(days, to, "2026-12-01");
    const add = t("web.report-combined.filter.apply");
    press(filter, add);
    assert.equal(sent.length, 0);
    assert.deepEqual(
      elements(filter.tree()).filter(({ props }) => props.role === "alert"),
      [],
      "the dates say it themselves",
    );
    assert.equal(field(days.tree(), from).props.value, "2026-12-07");
    assert.equal(field(days.tree(), to).props.value, "2026-12-01");
    type(days, to, "2026-12-14");
    press(filter, add);
    assert.equal(sent.length, 1);
  });
});

describe("choosing the dates of PM Compliance", () => {
  const first = t("web.pm-compliance.choose.first");
  const last = t("web.pm-compliance.choose.last");
  const opened = () =>
    form(ChooseDates, {
      today: TODAY,
      from: "2026-12-01",
      to: "2026-12-07",
      onChoose: unanswered,
    });

  it("names the day that is wrong under it, once it is left", () => {
    const page = opened();
    const order = pmComplianceDatesProblemText("after_to");
    type(page, last, "2026-11-30");
    leave(page, last, "press");
    assert.equal(problem(page.tree(), last), undefined);
    leave(page, last, "keyboard");
    assert.equal(problem(page.tree(), last), order);
    assert.equal(problem(page.tree(), first), undefined);
    type(page, last, "2026-12-08");
    assert.equal(problem(page.tree(), last), undefined);
  });

  it("chooses nothing while a day is wrong", () => {
    const page = opened();
    type(page, first, "2026-12-30");
    send(page);
    assert.equal(sent.length, 0);
    assert.ok(problem(page.tree(), first));
    type(page, first, "2026-12-02");
    send(page);
    assert.deepEqual(sent, [["2026-12-02", "2026-12-07"]]);
  });

  it("says it under the one day that is wrong, with both days asked", () => {
    const wrong = (label: string, day: string) => {
      const page = opened();
      type(page, label, day);
      send(page);
      return [first, last].map((of) => problem(page.tree(), of) !== undefined);
    };
    assert.deepEqual(wrong(first, "2026-12-30"), [true, false]);
    assert.deepEqual(wrong(last, "2026-12-30"), [false, true]);
    assert.deepEqual(wrong(last, "2026-11-30"), [false, true]);
  });
});

describe("a handover while it saves", () => {
  it("locks the commentary, but not while Hum drafts a summary", () => {
    const { screen, say } = handover(unanswered);
    const locked = (busy: HandoverState["busy"]) => {
      say(busy);
      return Boolean(one(screen.tree(), "textarea").props.disabled);
    };
    assert.deepEqual(
      ([null, "saving", "discarding", "drafting"] as const).map(locked),
      [false, true, true, false],
    );
  });

  for (const [name, part] of [
    ["confirm", "line"],
    ["reject", "line"],
    ["removeLine", "screen"],
    ["removeSummary", "screen"],
  ] as const)
    it(`shows only the button that was pressed working: ${name}`, async () => {
      let answer = (_: boolean) => {};
      const shown = handover(() => new Promise((done) => (answer = done)));
      const page = shown[part];
      const words = t(`web.report-delivery.handover.${name}`);
      const sends = () =>
        elements(page.tree()).filter((e) => nameOf(e) === "SendButton");
      const buttons = sends().map((e) => ({
        words: e.props.children,
        page: mount(e.type, e.props),
      }));
      const marked = () =>
        sends().flatMap((e) => {
          const at = buttons.find((b) => b.words === e.props.children);
          at?.page.update(e.props);
          return working(at?.page.tree()).length > 0 ? [at?.words] : [];
        });
      assert.deepEqual(marked(), []);
      const pressedOne = buttons.find((b) => b.words === words);
      assert.ok(pressedOne, `no ${words}`);
      press(pressedOne.page, words);
      assert.deepEqual(marked(), [words]);
      answer(false);
      await settle();
      assert.deepEqual(marked(), []);
    });
});

describe("a plan for overdue PMs", () => {
  const plan = {
    status: "planned",
    lead_id: null,
    crew_id: null,
    scheduled_day: null,
    scheduled_shift_id: null,
    scheduled_start_time: null,
  };
  const review = {
    rows: [
      {
        work_order: { id: uuid(1), number: "WO-1", title: "Seals", version: 7 },
        before: plan,
        after: { ...plan, crew_id: CREW_A.id },
        problem: null,
        after_window: false,
        outside_baseline: false,
        needs_reason: true,
        unmet: [],
      },
    ],
    loads: [],
  };
  /** The sheet with its rota there, and one of its parts as it is now. */
  async function planned(shift: string = DAY_SHIFT.id) {
    const setup = { shifts: [DAY_SHIFT], crews: [CREW_A], people: [] };
    const told: string[] = [];
    const props = {
      planning: {
        siteId: SITE,
        schedule: { setup: async () => ({ ok: true, value: setup }) },
        onSaved: () => told.push("saved"),
        onRefused: () => told.push("refused"),
      },
      ids: [uuid(1)],
      online: true,
      onChanged: noop,
      onClose: () => told.push("closed"),
    };
    const page = form(RecoveryPlan, props);
    page.tree();
    await settle();
    /** The sheet as it stands now. */
    const now = () => {
      page.update(props);
      return page.tree();
    };
    const part = (name: string) => {
      now();
      return mountPart(page, name);
    };
    one(part("Form").tree(), "DateField").props.onChange({
      target: { value: "2026-12-28" },
    });
    one(part("Form").tree(), "Select").props.onChange({
      target: { value: shift },
    });
    return { now, part, told };
  }
  const buttons = (part: Mounted) =>
    elements(part.tree()).filter((element) => element.type === "button");
  /** What the sheet, or a part of it, says is wrong. */
  const says = (tree: unknown) =>
    elements(tree)
      .filter(({ props }) => props.role === "alert")
      .map(({ props }) => props.children);

  it("can't be changed or sent again while it is checked", async () => {
    const { part } = await planned();
    const fields = () => stillOpen(part("Form").tree(), ["Choice"]).length;
    assert.equal(fields(), 5);
    const check = () => buttons(part("Actions"))[1]?.props.onClick();
    check();
    check();
    assert.equal(sent.length, 1);
    assert.equal(fields(), 0);
    assert.equal(working(part("Actions").tree()).length, 1);
    assert.deepEqual(pressable(part("Actions").tree()), []);
  });

  it("asks for a missing shift under its field, and nowhere else", async () => {
    const { now, part } = await planned("");
    buttons(part("Actions"))[1]?.props.onClick();
    assert.equal(sent.length, 0, "nothing is reviewed without it");
    const { place_incomplete } = pmRecoveryNotices;
    assert.deepEqual(says(part("Form").tree()), [place_incomplete]);
    const shift = one(part("Form").tree(), "Select").props;
    assert.equal(shift["aria-invalid"], true);
    assert.equal(
      elements(part("Form").tree()).find(({ props }) => props.role === "alert")
        ?.props.id,
      shift["aria-describedby"],
    );
    assert.deepEqual(
      elements(now()).filter(({ props }) => props.role === "alert"),
      [],
    );
    shift.onChange({ target: { value: DAY_SHIFT.id } });
    assert.deepEqual(says(part("Form").tree()), []);
  });

  it("asks for a missing reason under its field, and nowhere else", async () => {
    const { now, part } = await planned();
    buttons(part("Actions"))[1]?.props.onClick();
    answer?.(review);
    await settle();
    buttons(part("Actions"))[1]?.props.onClick();
    assert.equal(sent.length, 1, "nothing is saved without it");
    const { reason_blank } = pmRecoveryNotices;
    assert.deepEqual(says(part("Review").tree()), [reason_blank]);
    const reason = one(part("Review").tree(), "textarea").props;
    assert.equal(reason["aria-invalid"], true);
    assert.match(reason["aria-describedby"], /pmc-recovery-reason-error/);
    assert.deepEqual(says(now()), []);
  });

  it("keeps the plan and its reason when Hum doesn't answer, and sends the same again", async () => {
    const { now, part, told } = await planned();
    const { review_failed, save_unknown } = pmRecoveryNotices;
    const next = () => buttons(part("Actions"))[1]?.props.onClick();
    const body = (n: number) =>
      String((sent[n]?.[1] as RequestInit | undefined)?.body);
    const reply = async (of: unknown, status?: number) => {
      answer?.(of, status);
      await settle();
      return says(now());
    };
    next();
    assert.deepEqual(await reply(null, 502), [review_failed]);
    const fields = part("Form").tree();
    assert.equal(one(fields, "DateField").props.value, "2026-12-28");
    assert.equal(one(fields, "Select").props.value, DAY_SHIFT.id);
    next();
    assert.equal(body(1), body(0));
    assert.deepEqual(await reply(review), []);

    const reason = () => one(part("Review").tree(), "textarea").props;
    reason().onChange({ target: { value: "The line is down on Monday" } });
    next();
    assert.match(body(2), /The line is down on Monday/);
    assert.deepEqual(await reply(null, 502), [save_unknown]);
    // Nobody knows if it was saved, so it is checked before it is sent again.
    next();
    assert.equal(body(3), body(0));
    assert.deepEqual(await reply(review), []);
    assert.equal(reason().value, "The line is down on Monday");
    next();
    assert.equal(body(4), body(2));
    assert.deepEqual(told, []);
    await reply({ saved: 1 });
    assert.deepEqual(told, ["saved", "closed"]);
  });

  it("shows only the button that was pressed working, and keeps it there", async () => {
    const { part } = await planned();
    const marked = () =>
      (["Actions", "Review"] as const).flatMap((name) =>
        working(part(name).tree()).map(({ props }) => props.children),
      );
    const pressIn = (name: string, words: string) => press(part(name), words);
    const { back, reviewAgain, saving } = pmRecoveryPlanCopy;
    const reply = async (of: unknown, status?: number) => {
      answer?.(of, status);
      await settle();
    };
    const [due] = review.rows;
    assert.ok(due);
    const blocked = {
      ...due,
      work_order: { ...due.work_order, id: uuid(2) },
      before: { ...plan, status: "approved" },
      problem: "It isn't planned yet",
    };
    const mixed = { rows: [due, blocked], loads: [] };
    buttons(part("Actions"))[1]?.props.onClick();
    await reply(mixed);

    pressIn("Review", pmRecoveryLeaveOutText(1));
    assert.deepEqual(marked(), [pmRecoveryLeaveOutText(1)]);
    await reply(null, 502);
    pressIn("Review", pmRecoveryPlanFirstText(1));
    assert.deepEqual(marked(), [pmRecoveryPlanFirstText(1)]);
    await reply(review);
    pressIn("Actions", back);
    assert.deepEqual(marked(), [back]);
    await reply(review);

    one(part("Review").tree(), "textarea").props.onChange({
      target: { value: "The line is down on Monday" },
    });
    pressIn("Actions", pmRecoverySaveText(1));
    assert.deepEqual(marked(), [saving]);
    await reply({ error: "recovery_changed", stale: [uuid(1)], review }, 409);
    pressIn("Actions", reviewAgain);
    assert.deepEqual(marked(), [reviewAgain]);
    await reply(review);
    assert.deepEqual(marked(), []);
  });

  it("closes and tells the page once the person may not plan", async () => {
    const { part, told } = await planned();
    buttons(part("Actions"))[1]?.props.onClick();
    answer?.({ error: "role_refused" }, 403);
    await settle();
    assert.equal(sent.length, 1);
    assert.deepEqual(told, ["closed", "refused"]);
  });
});

it("focus goes back to where a save left from, once its answer is in", () => {
  const body = {};
  const props = { label: "Name", submit: "Create", max: 80, initial: "Pumps" };
  const returns = (from: "the name" | "the form", then: unknown) => {
    const focused: string[] = [];
    const page = { activeElement: body as unknown, body };
    const node = (name: string) => ({
      isConnected: true,
      ownerDocument: page,
      focus: () => focused.push(name),
    });
    const input = node("the name");
    const sender = {
      ...node("the form"),
      contains: (at: unknown) => at === input,
    };
    if (from === "the name") page.activeElement = input;
    const open = { ...props, onSubmit: noop };
    const screen = form(NameForm, { ...open, busy: false, disabled: false });
    one(screen.tree(), "form").props.onSubmit({
      preventDefault: noop,
      currentTarget: sender,
    });
    screen.update({ ...open, busy: true, disabled: true });
    screen.tree();
    page.activeElement = then;
    assert.deepEqual(focused, [], "nothing moves while it sends");
    screen.update({ ...open, busy: false, disabled: false });
    screen.tree();
    return focused;
  };
  assert.deepEqual(returns("the name", body), ["the name"]);
  assert.deepEqual(returns("the form", body), ["the form"]);
  assert.deepEqual(returns("the name", {}), [], "focus is somewhere else");
});

it("focus goes back to a schedule's button once its answer is in", () => {
  for (const words of ["preview", "save"] as const) {
    const body = {};
    const page = { activeElement: body as unknown, body };
    const focused: string[] = [];
    const from = {
      isConnected: true,
      ownerDocument: page,
      focus: () => focused.push(words),
      contains: (at: unknown) => at === from,
    };
    page.activeElement = from;
    const editor = schedule({});
    button(
      editor.tree(),
      t(`web.report-delivery.schedule.${words}`),
    ).props.onClick({ currentTarget: from });
    assert.equal(working(editor.tree()).length, 1);
    page.activeElement = body;
    assert.deepEqual(focused, [], "nothing moves while it waits");
    editor.answered();
    editor.tree();
    assert.deepEqual(focused, [words]);
  }
});

it("the activity of a record can be narrowed to one kind", () => {
  const chosen: unknown[] = [];
  const drawn = deep(ActivityKindSelect, {
    kind: null,
    kinds: ["Comments", "Status"],
    kindName: (kind: string) => kind,
    label: (kind: string | null) => kind ?? "All activity",
    onChange: (kind: string | null) => chosen.push(kind),
  });
  const list = drawn.find((element) => nameOf(element) === "Select");
  assert.deepEqual(
    choices(drawn, list?.props["aria-label"]).map((c) => [c.value, c.words]),
    [
      ["", "All activity"],
      ["Comments", "Comments"],
      ["Status", "Status"],
    ],
  );
  list?.props.onChange({ target: { value: "Status" } });
  list?.props.onChange({ target: { value: "" } });
  assert.deepEqual(chosen, ["Status", null]);
});
