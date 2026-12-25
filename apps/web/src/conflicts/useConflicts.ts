import { useCallback, useEffect, useRef, useState } from "react";
import type {
  ConflictsApi,
  ConflictsView,
  InboxChange,
  InboxReceipt,
} from "../conflicts-api.ts";
import type { UndoAnswer } from "../conflicts-model.ts";

export type ConflictsLoad =
  | { kind: "loading" }
  | { kind: "failed" }
  | { kind: "loaded"; view: ConflictsView; at: number };

/** Hum's answer, `failed` when it could not take one, or null with no connection. */
export type SendAnswer = InboxReceipt | { outcome: "failed" } | null;

export interface Conflicts {
  load: ConflictsLoad;
  view: ConflictsView | null;
  reload: () => void;
  send: (change: InboxChange) => Promise<SendAnswer>;
  holdUndo: (
    conflictId: string,
    changeId: string,
    hold: boolean,
  ) => Promise<UndoAnswer>;
}

const POLL_MS = 15_000;

/**
 * The open site's conflicts for the shell: the Inbox, the status bar's
 * count and each record's Needs review banner read one copy. It reloads
 * after every choice and every 15 seconds while the page is visible.
 */
export function useConflicts({
  api,
  siteId,
  online,
  onSignedOut,
}: {
  api: ConflictsApi | undefined;
  siteId: string;
  online: boolean;
  onSignedOut: () => void;
}): Conflicts {
  const [load, setLoad] = useState<ConflictsLoad>({ kind: "loading" });
  const asked = useRef(0);
  const read = useCallback(
    (how: "list" | "poll") => {
      if (!api) return;
      const ask = ++asked.current;
      api[how](siteId).then((result) => {
        if (ask !== asked.current) return;
        if (result.ok)
          return setLoad({
            kind: "loaded",
            view: result.value,
            at: Date.now(),
          });
        const { error } = result.error;
        if (error === "signed_out" || error === "session_ended")
          return onSignedOut();
        if (error === "no_connection") return;
        setLoad((was) => (was.kind === "loaded" ? was : { kind: "failed" }));
      });
    },
    [api, siteId, onSignedOut],
  );
  const reload = useCallback(() => read("list"), [read]);

  useEffect(() => {
    setLoad({ kind: "loading" });
    reload();
  }, [reload]);

  useEffect(() => {
    if (!api || !online) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") read("poll");
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [api, online, read]);

  const send = useCallback(
    async (change: InboxChange): Promise<SendAnswer> => {
      if (!api) return null;
      const result = await api.send(change);
      reload();
      if (result.ok) return result.value;
      if (
        result.error.error === "signed_out" ||
        result.error.error === "session_ended"
      )
        onSignedOut();
      return result.error.error === "server_error"
        ? { outcome: "failed" }
        : null;
    },
    [api, reload, onSignedOut],
  );

  const holdUndo = useCallback(
    async (
      conflictId: string,
      changeId: string,
      hold: boolean,
    ): Promise<UndoAnswer> => {
      if (!api) return "no_answer";
      const result = await api.holdUndo(conflictId, changeId, hold);
      if (result.ok) return result.value;
      const { error } = result.error;
      if (error === "signed_out" || error === "session_ended") onSignedOut();
      return error === "undo_unavailable" || error === "not_found"
        ? "unavailable"
        : "no_answer";
    },
    [api, onSignedOut],
  );

  return {
    load,
    view: load.kind === "loaded" ? load.view : null,
    reload,
    send,
    holdUndo,
  };
}
