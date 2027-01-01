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
  /** `lost`: access ended while it was out, and its form with it. */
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
  const life = useMemo<object>(() => {
    void [access, visit, online, losses];
    return {};
  }, [access, visit, online, losses]);

  // For what answers later. Null once the page is gone.
  const current = useRef<{
    siteId: string;
    life: object;
    access: object;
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
    current.current = { siteId, life, access, visit, active };
    return () => {
      current.current = null;
      settle(null);
    };
  }, [siteId, life, access, visit, active, settle]);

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
          lose(lost ? error : undefined);
          settle(null);
        }
        return answer;
      }
      const coverage = answer.value;
      const saved = landed.current;
      // A save landed while this was out, and it may have been read before it.
      if (
        wanted() &&
        current.current?.active &&
        saved &&
        saved !== before &&
        !pmCoverageHolds(coverage, saved)
      )
        continue;
      const value: Read = { coverage, life: asked ?? {}, turn };
      if (wanted()) {
        shown.current = value;
        settle(coverage);
      }
      return { ok: true as const, value };
    }
  }, [api, siteId, lose, settle]);
  const read = usePmRead(
    `${siteId}/${visit}`,
    active && may,
    online,
    load,
    onSignedOut,
  );
  const { saved, put, reload } = read;
  const view =
    online && saved?.value.life === life ? saved.value.coverage : null;

  const write = useCallback(
    async (request: PmExceptionRequest): Promise<PmExceptionResult> => {
      const asked = current.current;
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
        // Other roles since then: it only tells whether their own answer may
        // be from before it, and not even that once anything was denied.
        const moved = open.visit !== asked.visit;
        if (moved && refusedAt.current >= turn) return { ok: true, lost: true };
        const coverage = result.value;
        landed.current = coverage;
        const last =
          shown.current?.life === open.life ? shown.current : undefined;
        if (valid && (last?.turn ?? 0) < turn) {
          const value: Read = { coverage, life: open.life, turn };
          shown.current = value;
          put(value);
        } else if (last && !pmCoverageHolds(last.coverage, coverage)) {
          // The newer load on show is from before this save, so it is repeated.
          lose();
          reload();
        }
        return moved ? { ok: true, lost: true } : { ok: true };
      }
      const { error } = result;
      const refused = { ok: false as const, error, now: null };
      if (SIGNED_OUT.includes(error.error)) {
        refusedAt.current = sent.current;
        if (open) onSignedOut();
        if (valid) lose(error.error);
        return refused;
      }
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
    [api, siteId, put, reload, lose, onSignedOut],
  );

  return {
    siteId,
    accessKey,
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
