import {
  MAX_REPORT_RECIPIENTS,
  type ReportCadence,
  type ReportDeliveries,
  type ReportPerson,
  type ReportSchedule,
  type ReportSchedulePreview,
  type ReportScheduleSettings,
} from "@hum/session";
import type { createReportSharingApi } from "../../report-sharing-api.ts";
import { isSignedOut } from "./follow.ts";
import type { createReportScheduleApi } from "./report-schedule-api.ts";

type Weekday = Extract<ReportCadence, { kind: "weekly" }>["weekday"];

export const WEEKDAYS: readonly Weekday[] = [1, 2, 3, 4, 5, 6, 7];

export interface ScheduleForm {
  readonly id: string;
  /** 0 for one never saved. */
  readonly revision: number;
  readonly cadence: ReportCadence["kind"];
  readonly weekday: Weekday;
  /** As typed; only a whole day from 1 to 31 can be saved. */
  readonly day: string;
  readonly time: string;
  readonly recipients: readonly string[];
  readonly aiSummary: boolean;
}

export type FormProblem = "day" | "time" | "recipients" | "too_many";

export const newScheduleForm = (id: string, owner: string): ScheduleForm => ({
  id,
  revision: 0,
  cadence: "weekly",
  weekday: 1,
  day: "1",
  time: "07:00",
  recipients: [owner],
  aiSummary: false,
});

export const scheduleFormOf = (schedule: ReportSchedule): ScheduleForm => {
  const { cadence } = schedule;
  return {
    id: schedule.id,
    revision: schedule.revision,
    cadence: cadence.kind,
    weekday: cadence.kind === "weekly" ? cadence.weekday : 1,
    day: cadence.kind === "monthly" ? String(cadence.day) : "1",
    time: schedule.time,
    recipients: schedule.recipient_ids,
    aiSummary: schedule.ai_summary,
  };
};

export function readScheduleForm(form: ScheduleForm): {
  settings: ReportScheduleSettings | null;
  problems: FormProblem[];
} {
  const problems: FormProblem[] = [];
  const day = /^\d{1,2}$/.test(form.day.trim()) ? Number(form.day) : 0;
  if (form.cadence === "monthly" && (day < 1 || day > 31)) problems.push("day");
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(form.time)) problems.push("time");
  if (form.recipients.length === 0) problems.push("recipients");
  if (form.recipients.length > MAX_REPORT_RECIPIENTS) problems.push("too_many");
  if (problems.length > 0) return { settings: null, problems };
  const cadence: ReportCadence =
    form.cadence === "daily"
      ? { kind: "daily" }
      : form.cadence === "weekly"
        ? { kind: "weekly", weekday: form.weekday }
        : { kind: "monthly", day };
  return {
    problems,
    settings: {
      cadence,
      time: form.time,
      recipient_ids: [...form.recipients],
      ai_summary: form.aiSummary,
    },
  };
}

export type ScheduleProblem =
  | "changed"
  | "person_not_here"
  | "paused"
  | "not_retryable"
  | "offline"
  | "server_error";

export interface ScheduleState {
  readonly load: "idle" | "loading" | "ready" | "failed" | "gone";
  readonly schedules: readonly ReportSchedule[];
  /** Who can open the report now, its owner first. */
  readonly people: readonly ReportPerson[];
  readonly form: ScheduleForm | null;
  /** What the settings in `key` would send; any later edit outdates it. */
  readonly preview: {
    readonly key: string;
    readonly value: ReportSchedulePreview;
  } | null;
  /** `preview`, `save`, or the id of the schedule or email being changed. */
  readonly busy: string | null;
  /** `at` is `form` or a schedule's id. */
  readonly problem: {
    readonly at: string;
    readonly what: ScheduleProblem;
  } | null;
  readonly deliveries: Readonly<
    Record<string, ReportDeliveries | "loading" | "failed">
  >;
}

/** A form still being filled in, and the report it is for. */
export interface ScheduleLeft {
  readonly report: string;
  readonly form: ScheduleForm;
}

const IDLE: ScheduleState = {
  load: "idle",
  schedules: [],
  people: [],
  form: null,
  preview: null,
  busy: null,
  problem: null,
  deliveries: {},
};

const keyOf = (settings: ReportScheduleSettings) => JSON.stringify(settings);

/** The preview of exactly what the form says now; null before one is asked for. */
export function currentPreview({
  form,
  preview,
}: Pick<ScheduleState, "form" | "preview">): ReportSchedulePreview | null {
  const settings = form && readScheduleForm(form).settings;
  return settings && preview?.key === keyOf(settings) ? preview.value : null;
}

/** Only previewed settings that reach people who can open the report are saved. */
export const canSaveSchedule = (
  state: Pick<ScheduleState, "form" | "preview">,
): boolean =>
  currentPreview(state)?.recipients.every(
    (each) => each.state !== "no_access",
  ) ?? false;

const problemOf = (error: string): ScheduleProblem => {
  switch (error) {
    case "changed":
    case "person_not_here":
    case "not_retryable":
      return error;
    case "schedule_paused":
      return "paused";
    case "no_connection":
      return "offline";
    default:
      return "server_error";
  }
};

/** One report's schedules and their delivery log, for the report's owner. */
export function createScheduleSession({
  site,
  api,
  sharing,
  left = null,
  onSignedOut,
  newId = () => crypto.randomUUID(),
}: {
  site: string;
  api: ReturnType<typeof createReportScheduleApi>;
  sharing: Pick<ReturnType<typeof createReportSharingApi>, "read">;
  /** The form the person had open when their access changed. */
  left?: ScheduleLeft | null;
  onSignedOut: () => void;
  newId?: () => string;
}) {
  const listeners = new Set<() => void>();
  let state = IDLE;
  let about: { report: string; owner: ReportPerson } | null = null;
  let turn = 0;
  let waiting = left;

  function set(change: Partial<ScheduleState>) {
    state = { ...state, ...change };
    for (const listener of listeners) listener();
  }

  function close() {
    turn += 1;
    about = null;
    waiting = null;
    set(IDLE);
  }

  /** True when the refusal ends the session, so nothing else may be shown. */
  function ended(error: string): boolean {
    if (isSignedOut(error)) {
      close();
      onSignedOut();
      return true;
    }
    if (error === "access_refused") {
      set({ ...IDLE, load: "gone" });
      return true;
    }
    return false;
  }

  const put = (schedule: ReportSchedule) =>
    state.schedules.some(({ id }) => id === schedule.id)
      ? state.schedules.map((each) =>
          each.id === schedule.id ? schedule : each,
        )
      : [...state.schedules, schedule];

  function loadRefused(error: string) {
    if (error === "not_found") set({ ...IDLE, load: "gone" });
    else if (!ended(error) && state.load !== "ready") set({ load: "failed" });
  }

  async function load(): Promise<void> {
    if (!about) return;
    const { report, owner } = about;
    const mine = turn;
    if (state.load !== "ready") set({ load: "loading" });
    const [listed, shared] = await Promise.all([
      api.list(site, report),
      sharing.read(site, report),
    ]);
    if (mine !== turn) return;
    if (!listed.ok) return loadRefused(listed.error.error);
    if (!shared.ok) return loadRefused(shared.error.error);
    set({
      load: "ready",
      schedules: listed.value,
      people: [
        owner,
        ...shared.value.readers.flatMap(({ person_id, name }) =>
          person_id === owner.person_id ? [] : [{ person_id, name }],
        ),
      ],
    });
  }

  async function readDeliveries(id: string): Promise<void> {
    if (!about) return;
    const mine = turn;
    if (typeof state.deliveries[id] !== "object")
      set({ deliveries: { ...state.deliveries, [id]: "loading" } });
    const answer = await api.deliveries(site, about.report, id);
    if (mine !== turn) return;
    if (answer.ok)
      set({ deliveries: { ...state.deliveries, [id]: answer.value } });
    else if (!ended(answer.error.error))
      set({ deliveries: { ...state.deliveries, [id]: "failed" } });
  }

  async function turnTo(id: string, to: "pause" | "resume"): Promise<void> {
    if (!about || state.busy) return;
    const mine = turn;
    set({ busy: id, problem: null });
    const answer = await api[to](site, about.report, id);
    if (mine !== turn) return;
    if (answer.ok) set({ busy: null, schedules: put(answer.value) });
    else if (!ended(answer.error.error)) {
      const what = problemOf(answer.error.error);
      set({ busy: null, problem: { at: id, what } });
      if (answer.error.error === "not_found") await load();
    }
  }

  return {
    current: () => state,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    /** Opening the same report again keeps a form the person is filling in. */
    async open(report: string, owner: ReportPerson): Promise<void> {
      if (about?.report === report && state.load !== "idle") return;
      const form = waiting?.report === report ? waiting.form : null;
      close();
      about = { report, owner };
      if (form) set({ form });
      await load();
    },
    /** The form a new session goes on with. */
    left: (): ScheduleLeft | null =>
      about && state.form
        ? { report: about.report, form: state.form }
        : waiting,
    reload: load,

    add() {
      if (!about) return;
      const form = newScheduleForm(newId(), about.owner.person_id);
      set({ form, preview: null, problem: null });
    },
    edit(id: string) {
      const schedule = state.schedules.find((each) => each.id === id);
      if (schedule)
        set({ form: scheduleFormOf(schedule), preview: null, problem: null });
    },
    change(change: Partial<Omit<ScheduleForm, "id" | "revision">>) {
      if (state.form) set({ form: { ...state.form, ...change } });
    },
    leave: () => set({ form: null, preview: null, problem: null }),

    async preview(): Promise<void> {
      const settings = state.form && readScheduleForm(state.form).settings;
      if (!about || !settings || state.busy) return;
      const mine = turn;
      const form = state.form?.id;
      set({ busy: "preview", problem: null });
      const answer = await api.preview(site, about.report, settings);
      if (mine !== turn) return;
      if (state.form?.id !== form) set({ busy: null });
      else if (answer.ok)
        set({
          busy: null,
          preview: { key: keyOf(settings), value: answer.value },
        });
      else if (!ended(answer.error.error))
        set({
          busy: null,
          problem: { at: "form", what: problemOf(answer.error.error) },
        });
    },

    async save(): Promise<boolean> {
      const { form, busy } = state;
      const settings = form && readScheduleForm(form).settings;
      if (!about || !form || !settings || busy || !canSaveSchedule(state))
        return false;
      const mine = turn;
      set({ busy: "save", problem: null });
      const answer = await api.save(site, about.report, form.id, {
        ...settings,
        revision: form.revision,
      });
      if (mine !== turn) return false;
      if (answer.ok) {
        set({
          busy: null,
          schedules: put(answer.value),
          form: null,
          preview: null,
        });
        return true;
      }
      const { error } = answer.error;
      if (ended(error)) return false;
      set({ busy: null, problem: { at: "form", what: problemOf(error) } });
      if (error !== "changed" && error !== "person_not_here") return false;
      await load();
      if (mine !== turn) return false;
      const latest = state.schedules.find(({ id }) => id === form.id);
      if (state.form?.id === form.id)
        set({
          preview: null,
          form: {
            ...state.form,
            revision: latest?.revision ?? state.form.revision,
          },
        });
      return false;
    },

    pause: (id: string) => turnTo(id, "pause"),
    resume: (id: string) => turnTo(id, "resume"),
    deliveries: readDeliveries,

    async retry(id: string, delivery: string): Promise<void> {
      if (!about || state.busy) return;
      const mine = turn;
      set({ busy: delivery, problem: null });
      const answer = await api.retry(site, about.report, id, delivery);
      if (mine !== turn) return;
      if (answer.ok)
        set({
          busy: null,
          deliveries: { ...state.deliveries, [id]: answer.value },
        });
      else if (!ended(answer.error.error)) {
        const what = problemOf(answer.error.error);
        set({ busy: null, problem: { at: id, what } });
        if (what === "not_retryable") await readDeliveries(id);
      }
    },

    close,
  };
}

export type ScheduleSession = ReturnType<typeof createScheduleSession>;
