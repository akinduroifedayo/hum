import {
  type BacklogCauseAnswer,
  type BacklogChangeAnswer,
  type BacklogChangeView,
  type BacklogFollowUp,
  compareBacklog,
  hasSameBacklogOrderRecords,
} from "@hum/session";
import type { Answer } from "../auth/api.ts";
import type { BacklogChangeApi, BacklogError, BacklogRange } from "./api.ts";
import {
  type InsightChoice,
  type SettledInsight,
  sendInsightChoice,
  settledFor,
  settleInsight,
} from "./insight-choice.ts";
import { type BacklogCopyStore, backlogCopyStore } from "./store.ts";

export interface BacklogChangeStore
  extends BacklogCopyStore<BacklogChangeAnswer> {
  /** What is open, kept while a work order covers it. */
  panel(): {
    view: BacklogChangeView | null;
    work: "busy" | "failed" | null;
    causes: BacklogCauseAnswer | null;
    followUp: BacklogFollowUp | null;
  };
  show(view: BacklogChangeView | null): void;
  /** Opens `view` on exactly these dates until `compareNow`. */
  compare(dates: BacklogRange, view: BacklogChangeView): void;
  /** Goes back to comparing with today. */
  compareNow(): void;
  range(): BacklogRange | null;
  dismiss(): Promise<void>;
  setHidden(hidden: boolean): Promise<void>;
  /** Takes a choice Hum saved from Home's Insight. */
  settle(choice: InsightChoice): Promise<void>;
  findCauses(): Promise<void>;
  askFollowUp(question: string): Promise<void>;
}

const datesOf = ({ before, after }: BacklogChangeAnswer) =>
  `${before.as_of}/${after.as_of}`;

export function backlogChangeStore({
  api,
  now,
  onLost,
  onSaved,
}: {
  api: BacklogChangeApi;
  now: () => number;
  onLost: (error: "signed_out" | "session_ended") => void;
  /** Tells Home's Insight. */
  onSaved?: (choice: InsightChoice) => void;
}): BacklogChangeStore {
  let range: BacklogRange | null = null;
  const { changed: touch, ...base } = backlogCopyStore<BacklogChangeAnswer>({
    api: { read: () => api.change(range) },
    now,
    onLost,
  });
  let closed = false;
  let view: BacklogChangeView | null = null;
  let work: "busy" | "failed" | null = null;
  let settled: SettledInsight | null = null;
  let asked: { dates: string; answer: BacklogCauseAnswer } | null = null;
  let followed: BacklogFollowUp | null = null;
  const read = () => {
    const slot = base.read();
    if (!slot.saved) return slot;
    const { value } = slot.saved;
    if (range && datesOf(value) !== `${range.from}/${range.to}`)
      return { ...slot, saved: null };
    const chosen = settledFor(settled, value);
    if (!chosen) return slot;
    const insight = { ...value.insight, ...chosen.insight };
    return { ...slot, saved: { ...slot.saved, value: { ...value, insight } } };
  };
  const current = () => read().saved?.value;
  const run = async <T>(ask: () => Promise<Answer<T, BacklogError>>) => {
    work = "busy";
    touch();
    const answer = await ask();
    if (closed) return null;
    work = answer.kind === "ok" ? null : "failed";
    touch();
    if (answer.kind === "refused") void base.load(true);
    return answer.kind === "ok" ? answer : null;
  };
  const settle = async (choice: InsightChoice) => {
    const { saved: copy, status } = base.read();
    if (closed || status === "idle") return;
    settled = settleInsight(settled, copy?.value ?? null, choice);
    touch();
    await base.load(true);
  };
  const save = async (choice: InsightChoice) => {
    if (!(await run(() => sendInsightChoice(api, choice)))) return;
    onSaved?.(choice);
    await settle(choice);
  };
  return {
    ...base,
    read,
    range: () => range,
    close: () => {
      closed = true;
      base.close();
    },
    panel: () => {
      const shown = current();
      return {
        view,
        work,
        causes: shown && asked?.dates === datesOf(shown) ? asked.answer : null,
        followUp:
          shown && followed && hasSameBacklogOrderRecords(followed.about, shown)
            ? followed
            : null,
      };
    },
    show: (next) => {
      view = next;
      touch();
    },
    compare: (dates, next) => {
      range = dates;
      view = next;
      touch();
      void base.load(true);
    },
    compareNow: () => {
      if (!range) return;
      range = null;
      touch();
      void base.load(true);
    },
    dismiss: async () => {
      const shown = current();
      if (shown) await save({ kind: "dismiss", as_of: shown.after.as_of });
    },
    setHidden: async (hidden) => {
      if (current()) await save({ kind: "hide", hidden });
    },
    settle,
    findCauses: async () => {
      const shown = current();
      if (!shown) return;
      const answer = await run(() =>
        api.causes(shown.before.as_of, shown.after.as_of),
      );
      if (!answer) return;
      asked = { dates: datesOf(shown), answer: answer.value };
      touch();
    },
    askFollowUp: async (question) => {
      const shown = current();
      if (shown?.before.state !== "available") return;
      const about = compareBacklog(shown.before, shown.after);
      followed = null;
      const answer = await run(() => api.followUp(question));
      if (!answer) return;
      followed = { about, answer: answer.value };
      touch();
    },
  };
}
