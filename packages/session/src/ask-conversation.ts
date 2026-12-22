import {
  type AskAnswer,
  type AskDraft,
  type AskOutcome,
  type AskRequest,
  type AskScope,
  MAX_ASK_QUESTION_LENGTH,
  MAX_ASK_QUESTIONS,
} from "./ask.ts";

/** Who is reading: `key` changes with the account, site or roles. */
export interface AskReader {
  key: string;
  siteId: string;
}

export interface AskTurn {
  question: string;
  answer: AskAnswer;
}

export type AskView = "open" | "minimized";
export type AskEnded = "changed" | "ai_off" | "no_access" | "signed_out";

/** Only `ready` carries protected content, so nothing else can show any. */
export type AskState =
  | { kind: "closed"; ended: AskEnded | null }
  | { kind: "checking" | "unverified"; view: AskView }
  | {
      kind: "ready";
      view: AskView;
      scope: AskScope;
      names: string[];
      as_of: string;
      /** Empty while minimized: the label needs none of them. */
      turns: AskTurn[];
      /** The question still being answered, or null. */
      asking: string | null;
    };

export interface AskApi {
  ask(siteId: string, request: AskRequest): Promise<AskOutcome>;
}

interface Verified {
  names: string[];
  as_of: string;
  turns: AskTurn[];
}

interface Thread {
  scope: AskScope;
  view: AskView;
  access: string | null;
  questions: string[];
  busy: boolean;
  verified: Verified | null;
}

export type AskConversation = ReturnType<typeof askConversation>;

/**
 * One conversation for web and phones. Every step that could show protected
 * content asks the server again first, and only the newest request may answer.
 */
export function askConversation({
  ask: send,
  onSignedOut,
}: AskApi & {
  onSignedOut: (error: "signed_out" | "session_ended") => void;
}) {
  const listeners = new Set<() => void>();
  let version = 0;
  let generation = 0;
  let reader: AskReader | null = null;
  let thread: Thread | null = null;
  let ended: AskEnded | null = null;

  const changed = () => {
    version += 1;
    for (const listener of listeners) listener();
  };
  const clear = (why: AskEnded | null) => {
    generation += 1;
    thread = null;
    ended = why;
    changed();
  };

  /** Whether this check, and not a later one, verified the thread. */
  async function check(current: Thread): Promise<boolean> {
    if (!reader) return false;
    generation += 1;
    const mine = generation;
    const questions = current.view === "open" ? [...current.questions] : [];
    current.busy = true;
    changed();
    let outcome: AskOutcome;
    try {
      outcome = await send(reader.siteId, {
        scope: current.scope,
        access: current.access,
        questions,
      });
    } catch {
      outcome = { state: "unverified" };
    }
    if (mine !== generation) return false;
    current.busy = false;
    if (outcome.state === "ready") {
      const { access, names, as_of, answers } = outcome;
      const turns = questions.flatMap((question, i) => {
        const answer = answers[i];
        return answer ? [{ question, answer }] : [];
      });
      const whole =
        turns.length === questions.length && answers.length === turns.length;
      current.verified = whole ? { names, as_of, turns } : null;
      if (whole) current.access = access;
      changed();
      return whole;
    }
    if (outcome.state === "unverified") {
      current.verified = null;
      changed();
      return false;
    }
    clear(outcome.state);
    if (outcome.state === "signed_out") onSignedOut(outcome.error);
    return false;
  }

  const withheld = (current: Thread, view: AskView): Promise<boolean> => {
    current.view = view;
    current.verified = null;
    return check(current);
  };

  const turnAt = (index: number): AskTurn | undefined =>
    thread && !thread.busy ? thread.verified?.turns[index] : undefined;

  return {
    read(): AskState {
      if (!thread) return { kind: "closed", ended };
      const { scope, view, questions, busy, verified } = thread;
      if (!verified) return { kind: busy ? "checking" : "unverified", view };
      return {
        kind: "ready",
        view,
        scope,
        ...verified,
        asking: busy ? (questions.at(-1) ?? null) : null,
      };
    },
    version: () => version,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    /** Call before drawing for a session: another reader starts with nothing. */
    setReader(next: AskReader | null): void {
      if (reader?.key === next?.key && reader?.siteId === next?.siteId) return;
      reader = next;
      clear(null);
    },

    /** Opens a new conversation about `scope`, in place of any other. */
    start(scope: AskScope): void {
      if (!reader) return;
      ended = null;
      thread = {
        scope,
        view: "open",
        access: null,
        questions: [],
        busy: false,
        verified: null,
      };
      void check(thread);
    },

    /** False when it can't be asked now: nothing verified, or one still waiting. */
    ask(question: string): boolean {
      const asked = question.trim();
      if (
        !thread?.verified ||
        thread.busy ||
        thread.view !== "open" ||
        asked === "" ||
        asked.length > MAX_ASK_QUESTION_LENGTH
      )
        return false;
      thread.questions = [...thread.questions, asked].slice(-MAX_ASK_QUESTIONS);
      void check(thread);
      return true;
    },

    minimize(): void {
      if (thread) void withheld(thread, "minimized");
    },
    restore(): void {
      if (thread) void withheld(thread, "open");
    },
    /** Before showing it again, after a session refresh, or to try again. */
    recheck(): void {
      if (thread) void withheld(thread, thread.view);
    },

    /** Minimizes and answers true when the job may be opened: still cited, still readable. */
    async followCitation(orderId: string): Promise<boolean> {
      const current = thread;
      if (!current?.verified || current.busy || current.view !== "open")
        return false;
      if (!(await withheld(current, "open"))) return false;
      const { verified } = current;
      const cited = verified?.turns.some(
        ({ answer }) =>
          answer.kind === "jobs" &&
          answer.orders.some((order) => order.id === orderId),
      );
      if (thread !== current || current.busy || !verified || !cited)
        return false;
      current.view = "minimized";
      current.verified = { ...verified, turns: [] };
      changed();
      return true;
    },

    /** The draft to fill the normal create form with, checked again, or null. */
    async reviewDraft(index: number): Promise<AskDraft | null> {
      const current = thread;
      if (!current || turnAt(index)?.answer.kind !== "draft") return null;
      if (!(await withheld(current, "open")) || thread !== current) return null;
      const answer = turnAt(index)?.answer;
      return answer?.kind === "draft" ? answer.draft : null;
    },

    /** Takes a draft out of the thread: rejected, or already saved by the person. */
    removeDraft(index: number): boolean {
      if (!thread?.verified || turnAt(index)?.answer.kind !== "draft")
        return false;
      const others = (_: unknown, i: number) => i !== index;
      thread.questions = thread.questions.filter(others);
      thread.verified = {
        ...thread.verified,
        turns: thread.verified.turns.filter(others),
      };
      changed();
      return true;
    },

    end(): void {
      if (thread || ended) clear(null);
    },
  };
}
