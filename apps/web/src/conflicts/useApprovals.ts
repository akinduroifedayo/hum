import type { ApprovalQueue } from "@hum/session";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ApprovalsApi } from "../approvals-api.ts";
import { withoutAnswered } from "../approvals-model.ts";

type Scope = ApprovalQueue["scope"];

export interface Approvals {
  /** The open site's queue, or null when it isn't read or isn't theirs. */
  queue: ApprovalQueue | null;
  /** The queue shows: this person can be asked, or still has typing to copy. */
  shown: boolean;
  failed: boolean;
  scope: Scope;
  setScope: (scope: Scope) => void;
  reload: () => void;
  /** Takes an answered approval out of the list and the count at once. */
  answered: (id: string) => void;
  /** Rejection reasons not sent yet, by approval. They outlast the Inbox page. */
  reasons: Readonly<Record<string, string>>;
  /** Null forgets it. */
  setReason: (id: string, reason: string | null) => void;
  /** Keeps the queue on screen while something typed there wasn't sent. */
  hold: (on: boolean) => void;
}

const POLL_MS = 15_000;

/**
 * The open site's approvals for the shell: the Inbox, its badge and `Waiting
 * for you` read one copy. It is asked again after every answer and every 15
 * seconds while the page is visible.
 */
export function useApprovals({
  api,
  siteId,
  online,
  onSignedOut,
}: {
  api: ApprovalsApi | undefined;
  siteId: string;
  online: boolean;
  onSignedOut: () => void;
}): Approvals {
  // One site's queue is never shown at another, not even for one render.
  const [read, setRead] = useState<{
    siteId: string;
    queue: ApprovalQueue | null;
    failed: boolean;
  } | null>(null);
  const [scope, setScope] = useState<Scope>("me");
  const [answeredIds, setAnswered] = useState<ReadonlySet<string>>(new Set());
  const [held, hold] = useState(false);
  const [reasons, setReasons] = useState<Readonly<Record<string, string>>>({});
  const asked = useRef(0);
  const signedOut = useRef(onSignedOut);
  signedOut.current = onSignedOut;

  const ask = useCallback(
    (automatic: boolean) => {
      if (!api) return;
      const mine = ++asked.current;
      void api.queue(siteId, scope, automatic).then((result) => {
        if (mine !== asked.current) return;
        if (result.ok)
          return setRead({ siteId, queue: result.value, failed: false });
        const { error } = result.error;
        if (error === "signed_out" || error === "session_ended")
          return signedOut.current();
        if (error === "role_refused" || error === "not_found")
          return setRead({ siteId, queue: null, failed: false });
        if (error !== "no_connection")
          setRead((was) =>
            was?.siteId === siteId && was.queue
              ? was
              : { siteId, queue: null, failed: true },
          );
      });
    },
    [api, siteId, scope],
  );
  const reload = useCallback(() => ask(false), [ask]);

  useEffect(() => {
    if (online) reload();
  }, [online, reload]);
  useEffect(() => {
    void siteId;
    setScope("me");
  }, [siteId]);
  useEffect(() => {
    if (!api || !online) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") ask(true);
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [api, online, ask]);

  const answered = useCallback(
    (id: string) => setAnswered((was) => new Set([...was, id])),
    [],
  );
  const setReason = useCallback(
    (id: string, reason: string | null) =>
      setReasons(({ [id]: _, ...rest }) =>
        reason === null ? rest : { ...rest, [id]: reason },
      ),
    [],
  );
  const here = read?.siteId === siteId ? read : null;
  const queue = useMemo(
    () =>
      here?.queue?.available ? withoutAnswered(here.queue, answeredIds) : null,
    [here, answeredIds],
  );
  return {
    queue,
    shown: queue !== null || held,
    failed: here?.failed ?? false,
    scope,
    setScope,
    reload,
    answered,
    reasons,
    setReason,
    hold,
  };
}
