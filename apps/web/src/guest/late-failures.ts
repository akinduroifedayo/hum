import type { ToastMessage } from "../shell/Toast.tsx";

/** What a guest's press was for. `draft` is Confirm all. */
export type Wanted = "start" | "stop" | "draft" | "complete";

/** What a read says of a job. The list on Today only knows the status. */
export interface Seen {
  status: string;
  running?: boolean;
  drafted?: boolean;
}

interface Press {
  order: number;
  job: string;
  wanted: Wanted;
  /** What to say, once it failed and its page couldn't. */
  message: ToastMessage | null;
}

const kindOf = (wanted: Wanted) =>
  wanted === "start" || wanted === "stop" ? "timer" : wanted;

/** Complete stops every timer, so nothing is left to say of one. */
const finished = (status: string) =>
  status === "complete" || status === "closed";

function met(wanted: Wanted, { status, running, drafted }: Seen): boolean {
  if (wanted === "draft") return drafted === true;
  return (
    finished(status) ||
    (wanted !== "complete" && running === (wanted === "start"))
  );
}

/**
 * Failures of what a signed-in guest started on a job page they have since
 * left. That page can't speak any more, so these are said outside it, in words
 * that name no job. Each waits until no other notice is up, and goes unsaid
 * once Hum is known to have done what was wanted. The same words are said once.
 */
export function createLateFailures({
  show,
  reread,
}: {
  show: (messages: readonly ToastMessage[]) => void;
  /** Reads the job again if it is the one open now. */
  reread: (job: string) => Promise<unknown> | null;
}) {
  let presses: readonly Press[] = [];
  let signedIn = false;
  let count = 0;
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
        press.order >= by.order ||
        (!all && kindOf(press.wanted) !== kindOf(by.wanted)),
    );

  return {
    /** Now, to tell a read sent before a press from one sent after. */
    now: () => ++count,
    /** A press is on its way. `told` says if its own page is still open. */
    begin(job: string, wanted: Wanted, told: () => boolean) {
      const press: Press = { order: ++count, job, wanted, message: null };
      if (signedIn) presses = [...presses, press];
      const end = () => keep((other) => other !== press);
      return {
        /** Hum did it. */
        done() {
          end();
          replace(press, wanted === "complete");
        },
        /** Over, with nothing to say. */
        end,
        async failed(text: string) {
          if (!presses.includes(press)) return;
          if (told()) {
            end();
            replace(press, false);
            return;
          }
          await reread(job);
          // The read, or a later press, may have settled it.
          if (!presses.includes(press)) return;
          press.message = presses.find((other) => other.message?.text === text)
            ?.message ?? {
            // Never the id of a notice a page raised.
            id: -++count,
            text,
          };
          replace(press, false);
        },
      };
    },
    /** A read sent at `since` shows this. */
    saw(job: string, seen: Seen, since: number) {
      keep(
        (press) =>
          press.job !== job || press.order > since || !met(press.wanted, seen),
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
