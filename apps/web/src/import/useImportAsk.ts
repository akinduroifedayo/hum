import type { ImportAskRead, ImportReport } from "@hum/session";
import { useEffect, useRef, useState } from "react";
import type { ImportApi } from "../import-api.ts";
import type { AskedReview } from "../import-ask-model.ts";
import type { Disclosure } from "../import-proposals-model.ts";

/** One question about the files on the page. `read` is null while it is asked. */
export interface ImportAskTurn {
  id: number;
  question: string;
  /** The review it was asked about. An answer about any other is hidden. */
  about: string;
  read: ImportAskRead | null;
}

export type ImportAskView = "closed" | "open" | "minimized";

/** What a call came to. Null when the person may not import here any more, or stopped it. */
function settled(
  result: Awaited<ReturnType<ImportApi["ask"]>>,
  onLost: (error: string) => void,
): ImportAskRead | null {
  if (result.ok) return result.value;
  const { error } = result.error;
  if (
    error === "role_refused" ||
    error === "not_found" ||
    error === "signed_out" ||
    error === "session_ended"
  ) {
    onLost(error);
    return null;
  }
  return { outcome: "try_again", why: "unreachable" };
}

/**
 * The conversation about the files on the page. It asks only when the person
 * does, once each time and one question at a time, and it changes nothing.
 */
export function useImportAsk({
  api,
  siteId,
  onLost,
}: {
  api: ImportApi;
  siteId: string;
  onLost: (error: string) => void;
}) {
  const [view, setView] = useState<ImportAskView>("closed");
  const [turns, setTurns] = useState<readonly ImportAskTurn[]>([]);
  const running = useRef<AbortController | null>(null);
  const count = useRef(0);
  useEffect(() => () => running.current?.abort(), []);

  const clear = () => {
    running.current?.abort();
    running.current = null;
    setTurns([]);
  };
  return {
    view,
    setView,
    turns,
    waiting: turns.some(({ read }) => read === null),
    clear,
    end: () => {
      clear();
      setView("closed");
    },
    /** Asks once. `instead` is the turn it takes the place of. */
    ask(
      question: string,
      review: AskedReview,
      disclosure: string,
      instead?: number,
    ): boolean {
      if (running.current || !question.trim()) return false;
      const stop = new AbortController();
      running.current = stop;
      const id = ++count.current;
      const turn = { id, question, about: review.key, read: null };
      setTurns((all) => [...all.filter((t) => t.id !== instead), turn]);
      void api
        .ask(siteId, { ...review.request, question, disclosure }, stop.signal)
        .then((result) => {
          if (stop.signal.aborted) return;
          running.current = null;
          const read = settled(result, onLost);
          setTurns((all) =>
            read
              ? all.map((t) => (t.id === id ? { ...t, read } : t))
              : all.filter((t) => t.id !== id),
          );
        });
      return true;
    },
  };
}
export type ImportAsk = ReturnType<typeof useImportAsk>;

/**
 * The summary of the import that just ran here. It asks once when it is told
 * to, and again only when the person does.
 */
export function useImportSummary({
  api,
  siteId,
  onLost,
}: {
  api: ImportApi;
  siteId: string;
  onLost: (error: string) => void;
}) {
  const [summary, setSummary] = useState<{
    id: string;
    disclosed: Pick<Disclosure, "id" | "provider">;
    /** Null while it is asked. */
    read: ImportAskRead | null;
  } | null>(null);
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);
  const ask = (
    { id }: Pick<ImportReport, "id">,
    disclosed: Pick<Disclosure, "id" | "provider">,
  ) => {
    if (running.current) return;
    const stop = new AbortController();
    running.current = stop;
    setSummary({ id, disclosed, read: null });
    void api.summary(siteId, id, disclosed.id, stop.signal).then((result) => {
      if (stop.signal.aborted) return;
      running.current = null;
      const read = settled(result, onLost);
      setSummary(read && { id, disclosed, read });
    });
  };
  return {
    summary,
    provider: summary?.disclosed.provider ?? "",
    ask,
    again: () => {
      if (summary) ask(summary, summary.disclosed);
    },
    clear: () => {
      running.current?.abort();
      running.current = null;
      setSummary(null);
    },
  };
}
