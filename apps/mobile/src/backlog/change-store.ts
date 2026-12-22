import {
  type BacklogCauseAnswer,
  type BacklogChangeAnswer,
  type BacklogChangeView,
  type BacklogFollowUp,
  type BacklogInsight,
  compareBacklog,
  hasSameBacklogOrderRecords,
} from "@hum/session";
import type { Answer } from "../auth/api.ts";
import type { BacklogChangeApi, BacklogError } from "./api.ts";
import { type BacklogStore, backlogStore } from "./store.ts";

export interface BacklogChangeStore extends BacklogStore<BacklogChangeAnswer> {
  /** What is open, kept while a work order covers it. */
  panel(): {
    view: BacklogChangeView | null;
    work: "busy" | "failed" | null;
    causes: BacklogCauseAnswer | null;
    followUp: BacklogFollowUp | null;
  };
  show(view: BacklogChangeView | null): void;
  dismiss(): Promise<void>;
  setHidden(hidden: boolean): Promise<void>;
  findCauses(): Promise<void>;
  askFollowUp(question: string): Promise<void>;
}

const datesOf = ({ before, after }: BacklogChangeAnswer) =>
  `${before.as_of}/${after.as_of}`;

export function backlogChangeStore({
  api,
  now,
  onLost,
}: {
  api: BacklogChangeApi;
  now: () => number;
  onLost: (error: "signed_out" | "session_ended") => void;
}): BacklogChangeStore {
  const base = backlogStore<BacklogChangeAnswer>({
    api: { read: api.change },
    now,
    onLost,
  });
  const listeners = new Set<() => void>();
  let version = 0;
  let closed = false;
  let view: BacklogChangeView | null = null;
  let work: "busy" | "failed" | null = null;
  let saved: { dates: string; insight: Partial<BacklogInsight> } | null = null;
  let asked: { dates: string; answer: BacklogCauseAnswer } | null = null;
  let followed: BacklogFollowUp | null = null;
  const touch = () => {
    version += 1;
    for (const listener of listeners) listener();
  };
  const read = () => {
    const slot = base.read();
    if (!slot.saved || saved?.dates !== datesOf(slot.saved.value)) return slot;
    const { value } = slot.saved;
    const insight = { ...value.insight, ...saved.insight };
    return { ...slot, saved: { ...slot.saved, value: { ...value, insight } } };
  };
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
  const save = async (
    shown: BacklogChangeAnswer,
    ask: () => Promise<Answer<null, BacklogError>>,
    insight: Partial<BacklogInsight>,
  ) => {
    if (!(await run(ask))) return;
    saved = { dates: datesOf(base.read().saved?.value ?? shown), insight };
    touch();
    await base.load(true);
  };
  return {
    ...base,
    read,
    version: () => base.version() + version,
    subscribe: (listener) => {
      const stop = base.subscribe(listener);
      listeners.add(listener);
      return () => {
        stop();
        listeners.delete(listener);
      };
    },
    close: () => {
      closed = true;
      listeners.clear();
      base.close();
    },
    panel: () => {
      const shown = base.read().saved?.value;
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
    dismiss: async () => {
      const shown = base.read().saved?.value;
      if (shown)
        await save(shown, () => api.dismiss(shown.after.as_of), {
          offered: false,
        });
    },
    setHidden: async (hidden) => {
      const shown = base.read().saved?.value;
      if (shown)
        await save(shown, () => api.setInsights(hidden), {
          hidden,
          offered: false,
        });
    },
    findCauses: async () => {
      const shown = base.read().saved?.value;
      if (!shown) return;
      const answer = await run(() =>
        api.causes(shown.before.as_of, shown.after.as_of),
      );
      if (!answer) return;
      asked = { dates: datesOf(shown), answer: answer.value };
      touch();
    },
    askFollowUp: async (question) => {
      const shown = base.read().saved?.value;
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
