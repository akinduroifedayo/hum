import type { ToastMessage } from "../shell/Toast.tsx";

/**
 * What a guest's press was for: Start work, their timer, and on Hum's draft
 * Confirm all, Dismiss or Try again. `confirm` is their own close-out on a job
 * already complete, and `complete` the job.
 */
export type Wanted =
  | "work"
  | "start"
  | "stop"
  | "draft"
  | "dismiss"
  | "retry"
  | "confirm"
  | "complete";

/** What a read says of a job. The list on Today only knows the status. */
export interface Seen {
  status: string;
  running?: boolean;
  /** Hum's draft of the close-out; null when there is none. */
  draft?: string | null;
  confirmed?: boolean;
}

/** What a notice is about, on its job. */
type Thing = Wanted | "save" | "count" | "openCount" | `photo:${string}`;

/** What is on screen. */
export interface GuestNotice extends ToastMessage {
  /** Retire the extra copy of an inline result when these actions return. */
  recoveryAction?: string;
  /** The work order it may name, so it goes when that one can't show. */
  job?: string;
}

/** What a page says of something the guest did. */
export interface Told {
  recoveryAction?: string;
  /** When the guest did it. */
  at: number;
  about?: Thing;
  /** The page shows it too, so this needn't wait its turn. */
  shows?: boolean;
  /** A failure in words that name no job, for when it can't be said at once. */
  late?: string;
  /** The page says it beside the form, once the guest can see that. */
  inline?: boolean;
  /** The close-out was confirmed before the guest did it. */
  confirmed?: boolean;
  /** Hum answered no, so what became of it is known. */
  refused?: boolean;
}

/** One thing the guest did, still on its way or told of by a notice. */
interface Deed {
  at: number;
  job: string;
  about: Thing | null;
  /** Set: a read of the close-out as confirmed says nothing new. */
  confirmed?: boolean;
  /** Hum answered no. Unset: it gave no answer, and a read may tell. */
  refused?: boolean;
  /** A read showed it done before Hum answered, which counts if it never does. */
  met?: boolean;
}

interface Held {
  message: GuestNotice;
  deeds: Deed[];
  late?: string;
  inline?: boolean;
}

const TIMER: Thing[] = ["start", "stop"];
const DRAFT: Thing[] = ["dismiss", "retry"];
const CONFIRM: Thing[] = ["draft", "confirm"];
const PRESSES: Thing[] = ["work", ...TIMER, ...DRAFT, ...CONFIRM, "save"];

/**
 * The older notices on the same job that a result makes untrue or pointless,
 * beside those about the very same thing. All others are unrelated.
 */
const OK_ENDS: Partial<Record<Thing, Thing[]>> = {
  start: TIMER,
  stop: TIMER,
  retry: DRAFT,
  dismiss: [...DRAFT, "draft"],
  draft: [...CONFIRM, ...DRAFT],
  confirm: [...CONFIRM, ...DRAFT],
  complete: PRESSES,
};
/** A newer failure speaks only for an older try at the same. */
const FAILED_ENDS: Partial<Record<Thing, Thing[]>> = {
  start: TIMER,
  stop: TIMER,
  retry: DRAFT,
  dismiss: DRAFT,
  draft: CONFIRM,
  confirm: CONFIRM,
};

/** Complete stops every timer, so nothing is left to say of one. */
const finished = (status: string) =>
  status === "complete" || status === "closed";

function met(deed: Deed, seen: Seen): boolean {
  const { status, running, draft } = seen;
  const confirmed = seen.confirmed === true && !deed.confirmed;
  const decided = draft === "confirmed" || draft === "dismissed" || confirmed;
  switch (deed.about) {
    case "work":
      return status === "in_progress" || finished(status);
    case "start":
    case "stop":
      return finished(status) || running === (deed.about === "start");
    case "draft":
      return draft === "confirmed" || confirmed;
    case "dismiss":
      return decided;
    case "retry":
      return decided || draft === "drafting" || draft === "ready";
    case "confirm":
      return confirmed;
    case "complete":
      return finished(status);
    default:
      return false;
  }
}

/**
 * The one notice a signed-in guest sees, and those that wait for it.
 *
 * A notice stays until it is dismissed, its time ends, a result supersedes it
 * or its job can't be shown. It gives way only to the open page's news of
 * something the guest did while it was up; a failure then comes back after.
 * Any other failure waits, the newest deed first, and a wait uses up none of
 * its time. The same words are said once.
 */
export function createNotices({
  now,
  show,
  reread,
}: {
  /** The next moment, on the clock that orders all the guest does. */
  now: () => number;
  show: (notice: GuestNotice | null) => void;
  /** Reads the job again if it is the one open now. */
  reread: (job: string) => Promise<unknown> | null;
}) {
  let up: Held | null = null;
  /** When it came up. */
  let since = 0;
  let waiting: Held[] = [];
  /** Presses on their way. */
  let flying: Deed[] = [];
  let signedIn = false;
  /** Jobs out of sight while Hum is asked whether they may show. */
  const hidden = new Set<string>();

  const newest = (held: Held) => Math.max(...held.deeds.map(({ at }) => at));
  /** Puts this up, or else the next one that may show. */
  const set = (next: Held | null, rest: Held[]) => {
    const [first] = next
      ? [next]
      : rest
          .filter((h) => !h.inline && !hidden.has(h.message.job ?? ""))
          .sort((a, b) => newest(b) - newest(a));
    waiting = rest.filter((held) => held !== first);
    if ((first ?? null) === up) return;
    up = first ?? null;
    since = now();
    show(up?.message ?? null);
  };
  const add = (held: Held, takes: boolean) => {
    const { message } = held;
    const twin = [up, ...waiting].find(
      (other) =>
        other &&
        !other.inline &&
        (takes || other.message.job === message.job) &&
        other.message.text === message.text &&
        other.message.done === message.done,
    );
    if (twin && !takes) {
      twin.deeds.push(...held.deeds);
      return;
    }
    if (twin) held.deeds.push(...twin.deeds);
    const rest = waiting.filter((other) => other !== twin);
    if (!takes) set(up, [...rest, held]);
    else
      set(held, up && up !== twin && !up.message.done ? [...rest, up] : rest);
  };
  /** In words that name no job, so any page may show it. */
  const generally = (held: Held): Held => ({
    message: { id: now(), text: held.late ?? "" },
    deeds: held.deeds,
  });
  /** Drops what no longer stands: a deed on its way, or told of. */
  const keep = (stands: (deed: Deed, held?: Held) => boolean | undefined) => {
    flying = flying.filter((deed) => stands(deed));
    const all = up ? [up, ...waiting] : waiting;
    for (const held of all)
      held.deeds = held.deeds.filter((deed) => stands(deed, held));
    const left = (held: Held | null) => held && held.deeds.length > 0;
    set(left(up) ? up : null, waiting.filter(left));
  };
  /** Whether this one's result says all there is to say of an older deed. */
  const settles = ({ job, about, at }: Deed, ok: boolean) => {
    const older = about
      ? [about, ...((ok ? OK_ENDS : FAILED_ENDS)[about] ?? [])]
      : [];
    return (deed: Deed, held?: Held | null) =>
      !held?.message.done &&
      deed.job === job &&
      deed.at < at &&
      older.includes(deed.about as Thing);
  };
  const ends = (deed: Deed, ok: boolean) => {
    const settled = settles(deed, ok);
    keep((other, held) => !settled(other, held));
  };

  return {
    now,
    /** The open page says something. `names`: the job it may name. */
    raise(
      job: string,
      text: string,
      done: boolean,
      names: string | undefined,
      told: Told,
    ) {
      if (!signedIn) return;
      const { at, about = null, confirmed, refused } = told;
      const deed: Deed = { at, job, about, confirmed, refused };
      const { late, inline } = told;
      const held: Held = {
        message: {
          id: now(),
          text,
          ...(done ? { done } : {}),
          ...(names ? { job: names } : {}),
          ...(told.recoveryAction && { recoveryAction: told.recoveryAction }),
        },
        deeds: [deed],
        ...(late ? { late } : {}),
        ...(inline ? { inline } : {}),
      };
      const settled = settles(deed, done);
      if (inline || hidden.has(names ?? "")) waiting.push(held);
      else if (
        !up ||
        at > since ||
        up.deeds.every((older) => settled(older, up))
      )
        add(held, true);
      else if (!told.shows) add(late ? generally(held) : held, false);
      if (!inline) ends(deed, done);
    },
    /** A press is on its way. `open` answers if its own page still is. */
    begin(
      job: string,
      wanted: Wanted,
      { at, confirmed }: Told,
      open: () => boolean,
    ) {
      const deed: Deed = { at, job, about: wanted, confirmed };
      if (signedIn) flying.push(deed);
      const land = () => {
        flying = flying.filter((other) => other !== deed);
      };
      const later = async (text: string) => {
        await reread(job);
        // A later press may have settled it, or a read if Hum gave no answer.
        if (!flying.includes(deed)) return;
        land();
        if (deed.met && !deed.refused) return;
        const message = { id: now(), text };
        add({ message, deeds: [deed] }, false);
        ends(deed, false);
      };
      return {
        /** Hum did it. */
        done() {
          land();
          ends(deed, true);
        },
        /** Over, with nothing to say. */
        end: land,
        /**
         * Answers whether its page is to say so, which it does then: with
         * `inline` beside the form, or else by `raise`.
         */
        failed(text: string, inline: boolean, refused: boolean): boolean {
          deed.refused = refused;
          if (!open()) {
            void later(text);
            return false;
          }
          land();
          if (inline) ends(deed, false);
          return true;
        },
      };
    },
    /** Something with no notice of its own went well. */
    done: (job: string, about: Thing, at: number) =>
      ends({ at, job, about }, true),
    /**
     * A read sent at `at` shows this. It tells what became of a press that had
     * no answer. A refusal was the answer, so no read ends it.
     */
    saw(job: string, seen: Seen, at: number) {
      const shows = (deed: Deed) =>
        deed.job === job && deed.at <= at && met(deed, seen);
      for (const deed of flying) if (shows(deed)) deed.met = true;
      keep(
        (deed, held) =>
          !held || held.message.done || deed.refused || !shows(deed),
      );
    },
    /** The guest has seen it, or its time ended. */
    dismiss(id: number) {
      if (up?.message.id === id) set(null, waiting);
    },
    /** The job is out of sight, so what may name it is too. */
    hide(job: string) {
      hidden.add(job);
      if (up?.message.job === job)
        set(null, up.message.done ? waiting : [...waiting, up]);
    },
    /** It is back, with what its page says beside the form. */
    reveal(job: string) {
      if (!hidden.delete(job)) return;
      set(
        up,
        waiting.filter((h) => !h.inline || h.message.job !== job),
      );
    },
    /** It was taken away, so nothing may name it. */
    withdraw(job: string) {
      hidden.delete(job);
      const other = (held: Held) => held.message.job !== job;
      set(up && other(up) ? up : null, waiting.filter(other));
    },
    /** The job page closed. A failure it didn't get to say is said for it. */
    leave() {
      hidden.clear();
      const named = waiting.filter((held) => held.message.job);
      waiting = waiting.filter((held) => !held.message.job);
      set(up?.message.job ? null : up, waiting);
      for (const held of named) if (held.late) add(generally(held), false);
    },
    signIn() {
      signedIn = true;
    },
    signOut() {
      signedIn = false;
      flying = [];
      hidden.clear();
      set(null, []);
    },
  };
}
