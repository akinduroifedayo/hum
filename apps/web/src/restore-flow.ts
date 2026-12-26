import { passwordProblem, type SetupProblem } from "@hum/session";
import type { Failure } from "./api-call.ts";
import type {
  RestoreApi,
  RestoreError,
  RestoreExport,
  RestoreProgress,
  RestoreResult,
  RestoreUpload,
} from "./restore-api.ts";

/** Between a lost answer and the next try, and between two reads of progress. */
export const RETRY_MS = 2000;
/** Opening Hum waits for its sign-in, so a lost claim is asked again only so often. */
const CLAIM_TRIES = 3;

/** `waiting`: for the connection, by itself. `server`: until the person tries again. */
export type Trouble = "waiting" | "server" | null;

export type ChooseProblem =
  | { kind: "no_room"; needed: number | null; free: number | null }
  /** The server no longer has the file. */
  | { kind: "gone" }
  /** This browser can't read it any more. */
  | { kind: "unreadable" };

export type AdminProblem =
  | { field: "person"; problem: "blank" | "not_eligible" }
  | { field: "password"; problem: SetupProblem };

export type RestoreRefusal = RestoreError & {
  error: "damaged" | "newer" | "invalid" | "limit" | "already_set_up";
};

export type RestoringProgress = Extract<
  RestoreProgress,
  { state: "restoring" }
>;
export type StoppedProgress = Extract<RestoreProgress, { state: "stopped" }>;

/**
 * What opening Hum finds. `over`: the restore ended meanwhile, and `onOver` is
 * opening Hum afresh, so the caller has nothing left to show.
 */
export type Resumed = boolean | "no_connection" | "server_error" | "over";

export type RestoreStep =
  | { at: "choose"; problem: ChooseProblem | null }
  | { at: "uploading"; received: number; size: number; trouble: Trouble }
  | { at: "checking"; trouble: Trouble }
  | { at: "checked" }
  | { at: "admin"; problem: AdminProblem | null }
  | { at: "confirm"; busy: boolean; trouble: Trouble }
  | { at: "refused"; refusal: RestoreRefusal }
  /** `progress` is null until the server has said. */
  | { at: "restoring"; progress: RestoringProgress | null; trouble: Trouble }
  | { at: "stopped"; stopped: StoppedProgress };

/** Only ever in this page's memory: the password and the file go with it. */
export interface RestoreState {
  step: RestoreStep;
  /** As this browser knows it; null once the page was opened again. */
  fileName: string | null;
  found: RestoreExport | null;
  personId: string;
  password: string;
}

interface Timers {
  set: (run: () => void, ms: number) => unknown;
  clear: (timer: unknown) => void;
}

const browserTimers: Timers = {
  set: (run, ms) => setTimeout(run, ms),
  clear: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
};

const CHOOSE: RestoreStep = { at: "choose", problem: null };
const EMPTY: RestoreState = {
  step: CHOOSE,
  fileName: null,
  found: null,
  personId: "",
  password: "",
};

/** The answer may never have left the server, or its proxy found no server. */
const lost = (error: Failure<RestoreError>): boolean =>
  error.error === "no_connection" ||
  (error.error === "server_error" && [502, 503, 504].includes(error.status));

/** Why nobody can say what this browser has. A server with no restore says 404. */
function unsure(error: Failure<RestoreError>) {
  if (lost(error)) return "no_connection";
  return error.error === "failed" ||
    (error.error === "server_error" && error.status !== 404)
    ? "server_error"
    : null;
}

const isRefusal = (error: Failure<RestoreError>): error is RestoreRefusal =>
  ["damaged", "newer", "invalid", "limit", "already_set_up"].includes(
    error.error,
  );

/**
 * One browser's restore, from the file to the sign-in. Whatever is newest
 * wins: each thing the person does raises `run`, and an answer to an older
 * one is dropped. It never confirms anything by itself.
 */
export function createRestoreFlow({
  api,
  onOver,
  timers = browserTimers,
}: {
  api: RestoreApi;
  /** The restore ended and Hum should be opened afresh. `mine`: this browser started it. */
  onOver: (mine: boolean) => void;
  timers?: Timers;
}) {
  let state = EMPTY;
  const listeners = new Set<() => void>();
  let run = 0;
  let file: File | null = null;
  let sending: AbortController | null = null;
  /** The server may still hold a file this person stopped. */
  let unwanted = false;
  let stopping: Promise<RestoreResult<null>> | null = null;
  let confirmed = false;
  let finished = false;
  let resuming: Promise<Resumed> | null = null;
  let waking: (() => void) | null = null;

  function update(change: Partial<RestoreState>) {
    state = { ...state, ...change };
    for (const listener of listeners) listener();
  }
  const go = (step: RestoreStep) => update({ step });
  const trouble = (now: Trouble) => {
    const { step } = state;
    if ("trouble" in step && step.trouble !== now)
      go({ ...step, trouble: now });
  };

  function begin(): number {
    sending?.abort();
    sending = null;
    waking?.();
    return ++run;
  }

  function pause(): Promise<void> {
    return new Promise((resolve) => {
      const end = () => {
        timers.clear(timer);
        if (waking === end) waking = null;
        resolve();
      };
      const timer = timers.set(end, RETRY_MS);
      waking = end;
    });
  }

  /** Asks until the server answers; null once something newer has begun. */
  async function reach<T>(
    mine: number,
    ask: () => Promise<RestoreResult<T>>,
  ): Promise<RestoreResult<T> | null> {
    for (;;) {
      const answer = await ask();
      if (mine !== run) return null;
      if (answer.ok || !lost(answer.error)) {
        trouble(null);
        return answer;
      }
      trouble("waiting");
      await pause();
      if (mine !== run) return null;
    }
  }

  /** Where a refusal of the file, at any step, leaves the person. */
  function refuse(error: Failure<RestoreError>) {
    if (isRefusal(error)) return go({ at: "refused", refusal: error });
    switch (error.error) {
      case "restoring":
        return follow(null);
      case "no_room":
        return go({
          at: "choose",
          problem: {
            kind: "no_room",
            needed: error.needed_bytes ?? null,
            free: error.free_bytes ?? null,
          },
        });
      case "unknown":
      case "stopped":
      case "expired":
      case "incomplete":
        return go({ at: "choose", problem: { kind: "gone" } });
      default:
        trouble("server");
    }
  }

  /** One at a time: a second could reach the server after the next file's start. */
  function forget(): Promise<RestoreResult<null>> {
    stopping ??= api.stop().then((answer) => {
      stopping = null;
      if (answer.ok || !lost(answer.error)) unwanted = false;
      return answer;
    });
    return stopping;
  }

  /** Room on the server for this file; what it already holds of it stays. */
  async function reserve(
    mine: number,
    size: number,
  ): Promise<RestoreUpload | null> {
    for (let again = false; ; again = true) {
      if (unwanted && !(await reach(mine, forget))) return null;
      const ready = await reach(mine, api.prepare);
      if (!ready) return null;
      if (!ready.ok) {
        refuse(ready.error);
        return null;
      }
      const started = await reach(mine, () => api.start(size));
      if (!started) return null;
      if (started.ok) return started.value;
      if (started.error.error !== "conflict" || again) {
        refuse(started.error);
        return null;
      }
      unwanted = true;
    }
  }

  async function send(chosen: File) {
    const mine = begin();
    const { size } = chosen;
    file = chosen;
    update({ fileName: chosen.name, found: null, personId: "" });
    if (size === 0) return go({ at: "refused", refusal: { error: "invalid" } });
    go({ at: "uploading", received: 0, size, trouble: null });
    const aborter = new AbortController();
    sending = aborter;

    let restarted = false;
    let upload = await reserve(mine, size);
    if (!upload) return;
    // The last part it holds goes again: the server refuses other bytes, so
    // another file of the same size is never joined to this one.
    let offset = lastPart(upload);
    for (;;) {
      go({
        at: "uploading",
        received: upload.received,
        size,
        trouble: null,
      });
      if (offset >= size) return check(mine);

      let bytes: ArrayBuffer;
      try {
        bytes = await chosen
          .slice(offset, offset + upload.partBytes)
          .arrayBuffer();
      } catch {
        if (mine === run) discard({ kind: "unreadable" });
        return;
      }
      if (mine !== run) return;
      const answer = await api.part(offset, bytes, aborter.signal);
      if (mine !== run) return;

      if (answer.ok) {
        upload = answer.value;
        if (upload.received <= offset) return trouble("server");
        offset = upload.received;
      } else if (lost(answer.error) || answer.error.error === "unavailable") {
        // `unavailable`: the server is busy with other parts.
        trouble("waiting");
        await pause();
        if (mine !== run) return;
        const now = await reach(mine, api.upload);
        if (!now) return;
        if (!now.ok) return refuse(now.error);
        // A part sent again to compare is still to be compared.
        if (offset === upload.received) offset = now.value.received;
        upload = now.value;
      } else if (
        answer.error.error === "offset" &&
        answer.error.received !== undefined &&
        answer.error.received < offset
      ) {
        offset = answer.error.received;
        upload = { ...upload, received: offset };
      } else if (answer.error.error === "conflict" && !restarted) {
        restarted = true;
        unwanted = true;
        upload = await reserve(mine, size);
        if (!upload) return;
        offset = lastPart(upload);
      } else if (answer.error.error === "invalid") {
        return trouble("server");
      } else return refuse(answer.error);
    }
  }

  async function check(mine: number) {
    go({ at: "checking", trouble: null });
    let answer = await api.check();
    while (mine === run && !answer.ok && lost(answer.error)) {
      trouble("waiting");
      await pause();
      // A check can take minutes to answer, so a short ask says the server is there.
      if (mine !== run || !(await reach(mine, api.upload))) return;
      answer = await api.check();
    }
    if (mine !== run) return;
    if (!answer.ok) return refuse(answer.error);
    const { admins } = answer.value;
    const kept = admins.some(({ id }) => id === state.personId);
    update({
      found: answer.value,
      personId: kept
        ? state.personId
        : admins.length === 1
          ? (admins[0]?.id ?? "")
          : "",
      step: { at: "checked" },
    });
  }

  async function confirm() {
    const { personId, password } = state;
    const mine = begin();
    go({ at: "confirm", busy: true, trouble: null });
    const answer = await api.confirm({ person_id: personId, password });
    if (mine !== run) return;
    if (answer.ok) {
      confirmed = true;
      return follow(null);
    }
    const { error } = answer;
    if (lost(error)) {
      // It may have arrived. Progress says so; only the person sends it again.
      trouble("waiting");
      const now = await reach(mine, api.progress);
      if (!now) return;
      if (
        now.ok &&
        (now.value.state === "restoring" || now.value.state === "complete")
      ) {
        confirmed = true;
        return follow(now.value);
      }
      return go({ at: "confirm", busy: false, trouble: null });
    }
    if (error.error === "invalid_password")
      return go({
        at: "admin",
        // The page has checked its length, so without a reason it is a leaked one.
        problem: {
          field: "password",
          problem: error.problem ?? "password_leaked",
        },
      });
    if (error.error === "admin_not_eligible")
      return update({
        personId: "",
        step: {
          at: "admin",
          problem: { field: "person", problem: "not_eligible" },
        },
      });
    go({ at: "confirm", busy: false, trouble: null });
    refuse(error);
  }

  async function follow(known: RestoreProgress | null) {
    const mine = begin();
    let progress = known;
    if (progress?.state !== "stopped")
      go({ at: "restoring", progress: null, trouble: null });
    for (;;) {
      if (progress) {
        if (progress.state === "restoring") {
          confirmed ||= progress.details !== undefined;
          go({ at: "restoring", progress, trouble: null });
          await pause();
          if (mine !== run) return;
        } else if (progress.state === "stopped")
          return go({ at: "stopped", stopped: progress });
        else if (progress.state === "complete") return finish(mine);
        else return end(false);
      }
      const answer = await reach(mine, api.progress);
      if (!answer) return;
      if (answer.ok) progress = answer.value;
      else {
        trouble("server");
        await pause();
        if (mine !== run) return;
        progress = null;
      }
    }
  }

  async function finish(mine: number) {
    const answer = await reach(mine, api.finish);
    if (!answer) return;
    // Asked once. A refusal is a claim whose answer was lost, or a stranger.
    finished = true;
    end(answer.ok || confirmed);
  }

  function end(mine: boolean) {
    begin();
    file = null;
    state = EMPTY;
    confirmed = false;
    onOver(mine);
  }

  function discard(problem: ChooseProblem | null = null) {
    begin();
    file = null;
    unwanted = true;
    update({
      fileName: null,
      found: null,
      personId: "",
      step: { at: "choose", problem },
    });
    void forget();
  }

  /** After a stop. The server may be going on with that restore by now. */
  async function again(last: StoppedProgress) {
    const mine = begin();
    const now = await api.progress();
    if (mine !== run) return;
    const progress = now.ok ? now.value : last;
    if (progress.state === "restoring" || progress.state === "complete")
      return follow(progress);
    confirmed = false;
    const { can_retry } = progress.state === "stopped" ? progress : last;
    const { found, personId, password } = state;
    if (!can_retry) discard();
    else if (found && personId && password)
      go({ at: "confirm", busy: false, trouble: null });
    else return check(begin());
  }

  /** A restore that ended before Hum opened: signs in its browser, unseen. */
  async function claim(setup: "new" | "ready"): Promise<Resumed> {
    let answer = await api.finish();
    for (let tries = 1; !answer.ok && lost(answer.error); tries++) {
      if (tries === CLAIM_TRIES) return "no_connection";
      await pause();
      answer = await api.finish();
    }
    finished = true;
    // Hum called itself new just before the restore ended, so it is asked again.
    if (!answer.ok && setup === "ready") return false;
    end(answer.ok);
    return "over";
  }

  async function reopen(setup: "new" | "ready"): Promise<Resumed> {
    if (finished) return false;
    const now = await api.progress();
    const unknown = now.ok ? null : unsure(now.error);
    if (unknown) return unknown;
    const progress: RestoreProgress = now.ok ? now.value : { state: "idle" };
    if (progress.state === "complete") return claim(setup);
    if (progress.state === "restoring") {
      void follow(progress);
      return true;
    }
    if (setup === "ready") return false;
    if (progress.state === "stopped") {
      void follow(progress);
      return true;
    }
    const kept = await api.upload();
    if (!kept.ok) return unsure(kept.error) ?? false;
    const mine = begin();
    if (kept.value.state === "accepting") go(CHOOSE);
    else void check(mine);
    return true;
  }

  return {
    snapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    /** As Hum opens: whether this browser has a restore to go back to. */
    resume(setup: "new" | "ready"): Promise<Resumed> {
      resuming ??= reopen(setup).finally(() => {
        resuming = null;
      });
      return resuming;
    },

    choose: (chosen: File) => void send(chosen),
    /** `Stop`, `Change` and `Choose another file`: the server deletes it. */
    discard: () => discard(),

    pickPerson: (personId: string) =>
      update({ personId, step: { at: "admin", problem: null } }),
    typePassword: (password: string) =>
      update({ password, step: { at: "admin", problem: null } }),

    /** The filled button of steps 1 to 3. */
    next() {
      const { step, personId, password } = state;
      if (step.at === "checked") go({ at: "admin", problem: null });
      else if (step.at === "admin") {
        const wrong = password === "" ? "blank" : passwordProblem(password);
        if (personId === "")
          go({ ...step, problem: { field: "person", problem: "blank" } });
        else if (wrong)
          go({ ...step, problem: { field: "password", problem: wrong } });
        else go({ at: "confirm", busy: false, trouble: null });
      } else if (step.at === "confirm" && !step.busy) void confirm();
    },
    back() {
      const { step } = state;
      if (step.at === "admin") go({ at: "checked" });
      else if (step.at === "confirm" && !step.busy)
        go({ at: "admin", problem: null });
    },

    /** `Try again`, for an upload, a check or a restore that stopped. */
    retry() {
      const { step } = state;
      if (step.at === "uploading" && file) void send(file);
      else if (step.at === "checking") void check(begin());
      else if (step.at === "stopped") void again(step.stopped);
    },

    /** The browser is back online. */
    wake: () => waking?.(),
  };
}

function lastPart({ received, partBytes }: RestoreUpload): number {
  return received === 0
    ? 0
    : Math.floor((received - 1) / partBytes) * partBytes;
}

export type RestoreFlow = ReturnType<typeof createRestoreFlow>;
