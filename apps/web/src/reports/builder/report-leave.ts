import type { ReportAuthor } from "./report-author.ts";

interface Leaving {
  go: () => void;
  stay?: () => void;
}

/** Hands over words still being typed, which a field otherwise keeps until a pause. */
export function commitTyping() {
  const { activeElement } = document;
  if (
    activeElement instanceof HTMLInputElement ||
    activeElement instanceof HTMLTextAreaElement
  )
    activeElement.blur();
}

/** Saves until nothing newer is left, words typed during a save included. */
export async function saveBeforeLeaving(
  author: Pick<ReportAuthor, "finish" | "unsaved">,
  commit: () => void = commitTyping,
): Promise<boolean> {
  commit();
  while (author.unsaved()) {
    if (!(await author.finish())) return false;
    commit();
  }
  return true;
}

/**
 * Holds a move away from the report until `save` says nothing would be lost,
 * and asks the person when something would. Asking to leave again during a slow
 * save asks at once, so nobody is held there.
 */
export function createReportLeave({
  save,
  ask,
}: {
  save: () => Promise<boolean>;
  ask: (asking: boolean) => void;
}) {
  let pending: Leaving | null = null;

  function end(): Leaving | null {
    const was = pending;
    pending = null;
    ask(false);
    return was;
  }

  return {
    /** Returns what drops the question unanswered. */
    start(go: () => void, stay?: () => void): () => void {
      const mine: Leaving = { go, stay };
      const before = pending;
      pending = mine;
      if (before) {
        before.stay?.();
        ask(true);
      }
      void save().then((safe) => {
        if (pending !== mine) return;
        if (safe) end()?.go();
        else ask(true);
      });
      return () => {
        if (pending === mine) end();
      };
    },
    keep: () => end()?.stay?.(),
    discard: () => end()?.go(),
    cancel: () => {
      end();
    },
  };
}
