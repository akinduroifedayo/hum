import {
  type AskAnswer,
  type AskDraft,
  type AskOutcome,
  type AskRequest,
  type AskScope,
  type AskSource,
  askAnswersScope,
  askClearedScope,
  type FirstWeekQuestion,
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
  source: AskSource | null;
  view: AskView;
  access: string | null;
  questions: string[];
  busy: boolean;
  verified: Verified | null;
}

export function cites(
  answer: AskAnswer,
  id: string,
  kind?: FirstWeekQuestion,
): boolean {
  return kind
    ? answer.kind === kind && answer.records.some((row) => row.id === id)
    : answer.kind === "jobs" && answer.orders.some((row) => row.id === id);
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

  async function check(
    current: Thread,
    asking = current.view === "open" ? current.questions : [],
  ): Promise<AskTurn[] | null> {
    if (!reader) return null;
    generation += 1;
    const mine = generation;
    const questions = [...asking];
    current.verified = null;
    current.busy = true;
    changed();
    let outcome: AskOutcome;
    let sourceNames: string[] = [];
    try {
      outcome = await send(reader.siteId, {
        scope: current.scope,
        access: current.access,
        questions,
      });
      if (mine !== generation) return null;
      if (outcome.state === "ready" && current.source) {
        const source = await current.source();
        if (source.state === "open") sourceNames = source.names;
        else outcome = source;
      }
    } catch {
      outcome = { state: "unverified" };
    }
    if (mine !== generation) return null;
    current.busy = false;
    if (outcome.state === "ready") {
      const { access, as_of, answers } = outcome;
      const names = [...sourceNames, ...outcome.names];
      const turns = questions.flatMap((question, i) => {
        const answer = answers[i];
        return answer ? [{ question, answer }] : [];
      });
      const whole =
        turns.length === questions.length &&
        answers.length === turns.length &&
        askAnswersScope(current.scope, as_of);
      const kept = current.view === "open" ? turns : [];
      current.verified = whole ? { names, as_of, turns: kept } : null;
      if (whole) current.access = access;
      changed();
      return whole ? turns : null;
    }
    if (outcome.state === "unverified") {
      changed();
      return null;
    }
    clear(outcome.state);
    if (outcome.state === "signed_out") onSignedOut(outcome.error);
    return null;
  }

  const checkAs = (
    current: Thread,
    view: AskView,
  ): Promise<AskTurn[] | null> => {
    current.view = view;
    return check(current);
  };

  const putAway = (current: Thread, verified: Verified): void => {
    current.view = "minimized";
    current.verified = { ...verified, turns: [] };
    changed();
  };

  const turnAt = (index: number): AskTurn | undefined =>
    thread && !thread.busy ? thread.verified?.turns[index] : undefined;

  return {
    read(): AskState {
      if (!thread) return { kind: "closed", ended };
      const { scope, view, busy, verified } = thread;
      if (!verified) return { kind: busy ? "checking" : "unverified", view };
      return { kind: "ready", view, scope, ...verified };
    },
    /**
     * What it is about, known even while a check withholds its content, or null
     * without one. Clearing its filters changes both parts.
     */
    subject: (): Pick<Thread, "scope" | "source"> | null =>
      thread && { scope: thread.scope, source: thread.source },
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

    /**
     * Opens a new conversation about `scope`, in place of any other. `source`
     * is read again with every check, and losing it ends the conversation.
     */
    start(scope: AskScope, source: AskSource | null = null): void {
      if (!reader) return;
      ended = null;
      thread = {
        scope,
        source,
        view: "open",
        access: null,
        questions: [],
        busy: false,
        verified: null,
      };
      void check(thread);
    },

    /**
     * False when it can't be asked now: nothing verified, or one still waiting.
     * Clearing the filters leaves the earlier questions behind: worked out again
     * without the filters, they would be other answers. The dates and the access
     * stamp stay, and the chart it started from no longer describes it.
     */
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
      const cleared = askClearedScope(thread.scope, asked);
      if (cleared)
        thread = {
          ...thread,
          scope: cleared,
          source: null,
          questions: [asked],
        };
      else
        thread.questions = [...thread.questions, asked].slice(
          -MAX_ASK_QUESTIONS,
        );
      void check(thread);
      return true;
    },

    minimize(): void {
      if (thread) void checkAs(thread, "minimized");
    },
    restore(): void {
      if (thread) void checkAs(thread, "open");
    },
    /** Before showing it again, after a session refresh, or to try again. */
    recheck(): void {
      if (thread) void checkAs(thread, thread.view);
    },

    /** Minimizes and answers true when the record may be opened: still cited, still readable. */
    async followCitation(
      id: string,
      kind?: FirstWeekQuestion,
    ): Promise<boolean> {
      const current = thread;
      if (!current?.verified || current.busy || current.view !== "open")
        return false;
      if (!(await checkAs(current, "open"))) return false;
      const { verified } = current;
      const cited = verified?.turns.some(({ answer }) =>
        cites(answer, id, kind),
      );
      if (thread !== current || current.busy || !verified || !cited)
        return false;
      putAway(current, verified);
      return true;
    },

    /** Minimizes what has only just been checked, without asking again. */
    minimizeChecked(): void {
      if (thread?.verified) putAway(thread, thread.verified);
    },

    /**
     * Asks the server again whether an answer still supports what a prompt held
     * back. The view stays as it is, so a minimized thread shows nothing more.
     */
    async confirm(supports: (answer: AskAnswer) => boolean): Promise<boolean> {
      const current = thread;
      if (!current) return false;
      const turns = await check(current, current.questions);
      return (
        thread === current &&
        turns !== null &&
        turns.some(({ answer }) => supports(answer))
      );
    },

    /** The draft to fill the normal create form with, checked again, or null. */
    async reviewDraft(index: number): Promise<AskDraft | null> {
      const current = thread;
      if (!current || turnAt(index)?.answer.kind !== "draft") return null;
      if (!(await checkAs(current, "open")) || thread !== current) return null;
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
