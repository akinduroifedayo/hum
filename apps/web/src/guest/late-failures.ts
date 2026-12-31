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

/** A notice, and what it is about. */
export interface GuestNotice extends ToastMessage {
  /** The work order it may name, so it goes when that one can't show. */
  job?: string;
}

interface Press {
  order: number;
  /** When the guest did this, for a step of something longer too. */
  at: number;
  job: string;
  /** Null for a page's own notice, which only waits its turn here. */
  wanted: Wanted | null;
  /** What to say, once it failed and its page couldn't. */
  message: GuestNotice | null;
}

const KINDS: Partial<Record<Wanted, string>> = {
  start: "timer",
  stop: "timer",
  dismiss: "draft",
  retry: "draft",
};
const kindOf = (wanted: Wanted | null) => wanted && (KINDS[wanted] ?? wanted);

/** Complete stops every timer, so nothing is left to say of one. */
const finished = (status: string) =>
  status === "complete" || status === "closed";

function met(wanted: Wanted, seen: Seen): boolean {
  const { status, running, draft, confirmed } = seen;
  switch (wanted) {
    case "work":
      return status === "in_progress" || finished(status);
    case "start":
    case "stop":
      return finished(status) || running === (wanted === "start");
    case "draft":
      return draft === "confirmed";
    case "dismiss":
      return draft === "dismissed";
    case "retry":
      return draft === "drafting" || draft === "ready";
    case "confirm":
      return confirmed === true;
    case "complete":
      return finished(status);
  }
}

/**
 * What a signed-in guest is still to be told, each once no other notice is up.
 * Mostly failures of what they started on a job page that can't say so: they
 * have left it, or it shows a notice of something they did since. These name no
 * job, and go unsaid once Hum is known to have done what was wanted. The same
 * words are said once.
 */
export function createLateFailures({
  now,
  show,
  reread,
}: {
  /** The next moment, on the clock that orders all the guest does. */
  now: () => number;
  show: (messages: readonly GuestNotice[]) => void;
  /** Reads the job again if it is the one open now. */
  reread: (job: string) => Promise<unknown> | null;
}) {
  let presses: readonly Press[] = [];
  let signedIn = false;
  let shown = "";
  const keep = (which: (press: Press) => boolean) => {
    presses = presses.filter(which);
    const messages = new Set(presses.flatMap((press) => press.message ?? []));
    const ids = [...messages].map((message) => message.id).join();
    if (ids === shown) return;
    shown = ids;
    show([...messages]);
  };
  /** Earlier presses on the job that this one's answer speaks for. */
  const replace = (by: Press, all: boolean) =>
    keep(
      (press) =>
        press.job !== by.job ||
        press.wanted === null ||
        press.order >= by.order ||
        (!all && kindOf(press.wanted) !== kindOf(by.wanted)),
    );

  return {
    now,
    /** When the guest did what the first of these is about; null: none waits. */
    at(): number | null {
      const first = presses.find((press) => press.message)?.message;
      return first
        ? Math.max(...presses.flatMap((p) => (p.message === first ? p.at : [])))
        : null;
    },
    /** A page's own notice, kept until the newer one that is up is done. */
    wait(message: GuestNotice, at: number) {
      if (!signedIn || presses.some((p) => p.message?.text === message.text))
        return;
      const job = message.job ?? "";
      presses = [...presses, { order: at, at, job, wanted: null, message }];
      keep(() => true);
    },
    /** Its job can't be named any more; no `job`: none can. */
    retract(job?: string) {
      keep(
        ({ message }) =>
          !message?.job || (job !== undefined && message.job !== job),
      );
    },
    /**
     * A press is on its way. `told` answers if its own page can say how it
     * ended: with a notice, or `inline`.
     */
    begin(
      job: string,
      wanted: Wanted,
      at: number,
      told: (inline: boolean) => boolean,
    ) {
      const press: Press = { order: now(), at, job, wanted, message: null };
      if (signedIn) presses = [...presses, press];
      const end = () => keep((other) => other !== press);
      const later = async (text: string) => {
        if (!presses.includes(press)) return;
        await reread(job);
        // The read, or a later press, may have settled it.
        if (!presses.includes(press)) return;
        press.message = presses.find((other) => other.message?.text === text)
          ?.message ?? {
          // Never the id of a notice a page raised.
          id: -now(),
          text,
        };
        replace(press, false);
      };
      return {
        /** Hum did it. */
        done() {
          end();
          replace(press, wanted === "complete");
        },
        /** Over, with nothing to say. */
        end,
        /** Answers whether its page is to say so. */
        failed(text: string, inline: boolean): boolean {
          const page = told(inline);
          if (page) {
            if (presses.includes(press)) replace(press, false);
            end();
          } else void later(text);
          return page;
        },
      };
    },
    /** A read sent at `since` shows this. */
    saw(job: string, seen: Seen, since: number) {
      keep(
        (press) =>
          press.wanted === null ||
          press.job !== job ||
          press.order > since ||
          !met(press.wanted, seen),
      );
    },
    /** The guest has seen it. */
    dismiss(id: number) {
      keep((press) => press.message?.id !== id);
    },
    signIn() {
      signedIn = true;
    },
    signOut() {
      signedIn = false;
      keep(() => false);
    },
  };
}
