import type {
  PmCoverageAnswer,
  PmExceptionFailure,
  PmExceptionRequest,
} from "@hum/session";
import { pmCoverageHolds, pmExceptionRereads } from "@hum/session";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { pmComplianceRefused } from "../pm-compliance-model.ts";
import { createPmCoverageApi } from "../pm-coverage-api.ts";
import { SIGNED_OUT, usePmRead } from "../pms/usePms.ts";

export type PmExceptionResult =
  /** `lost`: the right to it ended while it was out, and its form with it. */
  | { ok: true; lost?: true }
  | {
      ok: false;
      error: PmExceptionFailure;
      /** Coverage read after the refusal; null when it wasn't or couldn't be. */
      now: PmCoverageAnswer | null;
    };

/** One answer, with when it was asked for. */
interface Read {
  coverage: PmCoverageAnswer;
  life: object;
  turn: number;
}

/**
 * Coverage is only ever about now. A lost connection, another site, other roles,
 * lost access or a failed read ends the view's life, and only an answer asked
 * for since then brings one back: never an earlier view, also while a retry
 * waits.
 */
export function usePmCoverage({
  may,
  siteId,
  personId,
  accessKey,
  mayExcept,
  active,
  online,
  onSignedOut,
}: {
  may: boolean;
  siteId: string;
  /** Who is asking: a save of theirs still counts after their roles change. */
  personId: string;
  /** Who is asking and the roles they hold, which decide what it answers. */
  accessKey: string;
  /** Whether those roles may document an exception. */
  mayExcept: boolean;
  active: boolean;
  online: boolean;
  onSignedOut: () => void;
}) {
  const api = useMemo(() => createPmCoverageApi(), []);
  const [losses, setLosses] = useState(0);
  const [denials, setDenials] = useState(0);
  /** New with each change of `accessKey`, also back to one held before. */
  const visits = useRef(0);
  const visit = useMemo(() => {
    void accessKey;
    visits.current += 1;
    return visits.current;
  }, [accessKey]);
  /** Outlives a lost connection, a failed read or other roles, not lost access. */
  const access = useMemo<object>(() => {
    void [siteId, personId, may, denials];
    return {};
  }, [siteId, personId, may, denials]);
  const unable = useRef(0);
  const lostRights = useMemo(() => {
    if (!mayExcept) unable.current += 1;
    return unable.current;
  }, [mayExcept]);
  /** Any answer can take the right away before the session does. */
  const [takenAway, setTakenAway] = useState(0);
  /** Who reads coverage, and where, whatever their roles. */
  const reader = useMemo<object>(() => {
    void [siteId, personId, may];
    return {};
  }, [siteId, personId, may]);
  /**
   * The right an exception form is opened with. It outlives other roles that
   * keep it, and a right that returns is a new one.
   */
  const grant = useMemo<object>(() => {
    void [reader, lostRights, takenAway];
    return {};
  }, [reader, lostRights, takenAway]);
  const life = useMemo<object>(() => {
    void [access, visit, online, losses];
    return {};
  }, [access, visit, online, losses]);

  // For what answers later. Null once the page is gone.
  const current = useRef<{
    siteId: string;
    life: object;
    access: object;
    grant: object;
    visit: number;
    active: boolean;
  } | null>(null);
  /** Why this visit's access was lost, until the next read asks again. */
  const [denied, setDenied] = useState<{ visit: number; error: string } | null>(
    null,
  );
  /**
   * The view stops being valid. It counts at once: an answer that comes before
   * the page is drawn again is from before it too.
   */
  const lose = useCallback(
    (error?: string) => {
      const open = current.current;
      if (open)
        current.current = {
          ...open,
          life: {},
          access: error === undefined ? open.access : {},
        };
      setLosses((n) => n + 1);
      if (error === undefined) return;
      setDenials((n) => n + 1);
      setDenied({ visit, error });
    },
    [visit],
  );
  /**
   * The right ends at once, before the page is drawn again: a save pressed in
   * between is not sent, and none sent before gives it back.
   */
  const deny = useCallback(() => {
    if (current.current) current.current = { ...current.current, grant: {} };
    setTakenAway((n) => n + 1);
  }, []);
  /** The last visit whose read failed: a form then works as after any other. */
  const [failedIn, setFailedIn] = useState(0);
  /** Loads and saves in the order they were sent. */
  const sent = useRef(0);
  const newest = useRef(0);
  /** What was sent when coverage was last denied, also by a late answer. */
  const refusedAt = useRef(0);
  /** The last answer shown, and the last save's own view. */
  const shown = useRef<Read | null>(null);
  const landed = useRef<PmCoverageAnswer | null>(null);
  /** Refused saves waiting for the next load. */
  const waiting = useRef<((now: PmCoverageAnswer | null) => void)[]>([]);
  const settle = useCallback((now: PmCoverageAnswer | null) => {
    for (const tell of waiting.current.splice(0)) tell(now);
  }, []);
  // Before the read's own effect, which asks in the new life.
  useLayoutEffect(() => {
    current.current = { siteId, life, access, grant, visit, active };
    return () => {
      current.current = null;
      settle(null);
    };
  }, [siteId, life, access, grant, visit, active, settle]);

  const again = useRef<() => void>(() => {});
  const load = useCallback(async () => {
    const asked = current.current?.life;
    sent.current += 1;
    const turn = sent.current;
    newest.current = turn;
    setDenied(null);
    const wanted = () =>
      asked !== undefined &&
      current.current?.life === asked &&
      newest.current === turn;
    for (;;) {
      const before = landed.current;
      const answer = await api.read(siteId);
      if (!answer.ok) {
        const { error } = answer.error;
        const lost = SIGNED_OUT.includes(error) || pmComplianceRefused(error);
        if (lost) refusedAt.current = sent.current;
        // A newer read speaks for one that failed, but not for lost access.
        if (wanted() || (lost && asked && current.current?.life === asked)) {
          if (pmComplianceRefused(error)) deny();
          lose(lost ? error : undefined);
          setFailedIn(visit);
          settle(null);
        }
        return answer;
      }
      const coverage = answer.value;
      const value: Read = { coverage, life: asked ?? {}, turn };
      if (!wanted()) return { ok: true as const, value };
      // First the right: it ends here whatever becomes of the rows.
      if (!coverage.may_except) deny();
      // Then the rows. A save landed while this was out, and it may have been
      // read before it; for a page that is away they are dropped.
      const active = current.current?.active;
      const saved = landed.current;
      const old =
        saved && saved !== before && !pmCoverageHolds(coverage, saved);
      if (!coverage.may_except && (old || !active)) {
        // What is on show still offers what was just denied.
        lose();
        if (active) again.current();
      } else {
        if (old && active) continue;
        if (active) shown.current = value;
        settle(coverage);
      }
      return { ok: true as const, value };
    }
  }, [api, siteId, visit, lose, deny, settle]);
  const read = usePmRead(
    `${siteId}/${visit}`,
    active && may,
    online,
    load,
    onSignedOut,
  );
  const { saved, put, reload } = read;
  again.current = reload;
  const view =
    online && saved?.value.life === life ? saved.value.coverage : null;

  const write = useCallback(
    async (
      request: PmExceptionRequest,
      /** Told of a refused role before the read that follows it. */
      onRefused?: () => void,
    ): Promise<PmExceptionResult> => {
      const asked = current.current;
      // The form is about to close with the right it was opened with.
      if (asked && asked.grant !== grant)
        return { ok: false, error: { error: "role_refused" }, now: null };
      sent.current += 1;
      const turn = sent.current;
      const result = await api.write(siteId, request);
      const open = current.current;
      const here = open?.siteId === siteId;
      const valid = here && open.life === asked?.life;
      if (result.ok) {
        // Access since then starts from its own read, and owes this nothing.
        if (!here || open.access !== asked?.access)
          return { ok: true, lost: true };
        const done: PmExceptionResult =
          open.grant === asked.grant ? { ok: true } : { ok: true, lost: true };
        // Other roles since then: it only tells whether their own answer may
        // be from before it, and not even that once anything was denied.
        if (open.visit !== asked.visit && refusedAt.current >= turn)
          return done;
        const coverage = result.value;
        landed.current = coverage;
        const last =
          shown.current?.life === open.life ? shown.current : undefined;
        // Once the right has ended, a reply to what was sent before is none to
        // whether it is back.
        if (valid && !done.lost && (last?.turn ?? 0) < turn) {
          if (!coverage.may_except) deny();
          const value: Read = { coverage, life: open.life, turn };
          shown.current = value;
          put(value);
        } else if (last && !pmCoverageHolds(last.coverage, coverage)) {
          // The newer load on show is from before this save, so it is repeated.
          lose();
          reload();
        }
        return done;
      }
      const { error } = result;
      const refused = { ok: false as const, error, now: null };
      if (SIGNED_OUT.includes(error.error)) {
        refusedAt.current = sent.current;
        if (open) onSignedOut();
        if (valid) lose(error.error);
        return refused;
      }
      if (error.error === "role_refused") onRefused?.();
      // Once its view is gone, the way back reads its own.
      if (!valid || !pmExceptionRereads(error)) return refused;
      if (error.error === "role_refused") {
        lose();
        reload();
        return refused;
      }
      const now = new Promise<PmCoverageAnswer | null>((tell) => {
        waiting.current.push(tell);
      });
      reload();
      return { ...refused, now: await now };
    },
    [api, siteId, grant, put, reload, lose, deny, onSignedOut],
  );

  return {
    siteId,
    reader,
    grant,
    /** Other roles, and no answer to them yet: nothing may be sent. */
    waiting: saved === undefined && failedIn !== visit,
    online,
    view,
    failed: view
      ? null
      : ((denied && denied.visit === visit ? denied.error : null) ??
        read.failed),
    busy: read.busy,
    reload,
    write,
  };
}

export type PmCoverage = ReturnType<typeof usePmCoverage>;
