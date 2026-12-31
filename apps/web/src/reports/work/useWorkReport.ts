import type { BacklogFilters } from "@hum/session";
import { siteToday } from "@hum/session";
import type { WorkMovementKind } from "@hum/session/work-movement";
import {
  rowsOf,
  WORK_MOVES_PAGE,
  type WorkReportRead,
  wholeStretch,
  workMovesQuery,
  workReportQuery,
} from "@hum/session/work-report";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createWorkReportApi } from "../../work-report-api.ts";
import type { RecordPlace } from "../record-place.ts";
import {
  isNotStarted,
  openingWorkPlace,
  startedDates,
  type WorkPlace,
} from "./work-place.ts";
import {
  firstMoves,
  type MovesList,
  type MovesNotice,
  moreMoves,
  movesChanged,
  nothingRead,
  type ReadState,
  readRefused,
  readSignedOut,
  settleRead,
} from "./work-read.ts";

const BESIDE = "(min-width: 1200px)";
const subscribeBeside = (changed: () => void) => {
  const query = window.matchMedia(BESIDE);
  query.addEventListener("change", changed);
  return () => query.removeEventListener("change", changed);
};
const isBeside = () => window.matchMedia(BESIDE).matches;

/** The Work report's place, figures and jobs, kept while a work order is open. */
export function useWorkReport({
  may,
  siteId,
  timeZone,
  accessKey,
  active,
  online,
  onSignedOut,
}: {
  may: boolean;
  siteId: string;
  timeZone: string;
  /** Changes with the reader or their roles: nothing read before is shown after. */
  accessKey: string;
  active: boolean;
  online: boolean;
  onSignedOut: () => void;
}) {
  const api = useMemo(() => createWorkReportApi(), []);
  const visit = `${siteId}/${accessKey}`;
  const [chosen, setChosen] = useState({ siteId, place: openingWorkPlace });
  const asked = chosen.siteId === siteId ? chosen.place : openingWorkPlace;
  const show = useCallback(
    (next: WorkPlace) => {
      setRefusedAt(null);
      setChosen({ siteId, place: next });
    },
    [siteId],
  );
  /** A link to a site the reader can't open. */
  const [refusedAt, setRefusedAt] = useState<string | null>(null);
  const refuse = useCallback(() => setRefusedAt(visit), [visit]);
  const beside = useSyncExternalStore(subscribeBeside, isBeside);
  const [drawer, setDrawer] = useState(false);
  const recordPlace = useRef<RecordPlace | null>(null);
  const signedOut = useRef(onSignedOut);
  signedOut.current = onSignedOut;

  /* ------------------------------------------------------------- figures */

  const [readOf, setRead] = useState<{
    visit: string;
    read: ReadState<WorkReportRead>;
  }>({ visit, read: nothingRead });
  const read = readOf.visit === visit ? readOf.read : nothingRead;
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  // Hum's day once it has answered, whatever this computer's clock says.
  const today = siteToday(
    read.value ? new Date(read.value.as_of) : new Date(),
    timeZone,
  );
  const dates = startedDates(asked.dates, today);
  const place = dates === asked.dates ? asked : { ...asked, dates };
  const { filters } = place;
  /** Hum has no figures for days to come, so only what is true now is read. */
  const notStarted = isNotStarted(dates, today);
  const query = workReportQuery(
    { dates: notStarted ? "today" : dates, filters },
    today,
  );
  const reading = active && may && online;
  useEffect(() => {
    void attempt;
    if (!reading) return;
    let live = true;
    setBusy(true);
    void api.report(siteId, query).then((result) => {
      // A later choice of dates has its own answer coming.
      if (!live) return;
      setBusy(false);
      if (!result.ok && readSignedOut(result.error.error)) signedOut.current();
      setRead((was) => ({
        visit,
        read: settleRead(
          was.visit === visit ? was.read : nothingRead,
          query,
          result,
        ),
      }));
    });
    return () => {
      live = false;
    };
  }, [api, attempt, query, reading, siteId, visit]);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  /** The figures on screen answer what is asked now. */
  const settled = read.key === query && !busy;
  const failed = read.failed?.key === query && !busy ? read.failed.error : null;

  /* ---------------------------------------------------------------- jobs */

  const report = (!notStarted && read.value?.report) || null;
  const row =
    (report &&
      place.row &&
      rowsOf(report).find(({ from }) => from === place.row)) ||
    null;
  const stretch = report && (row ?? wholeStretch(report));
  const asOf = read.value?.as_of ?? null;
  const moves = useMoves({
    api,
    siteId,
    visit,
    // Jobs follow the figures on screen, never figures still on their way.
    ask:
      stretch && asOf && (beside || drawer) && reading
        ? { stretch, asOf, filters, kind: place.kind }
        : null,
    settled,
    onStale: reload,
    onSignedOut,
  });

  return {
    may: may && refusedAt !== visit && !readRefused(read.failed?.error),
    refuse,
    online,
    place,
    show,
    today,
    read: read.value,
    report,
    row,
    settled,
    busy,
    failed,
    reload,
    beside,
    drawer,
    setDrawer,
    moves,
    recordPlace,
  };
}

export type WorkReportControl = ReturnType<typeof useWorkReport>;

interface MovesAsk {
  stretch: { from: string; to: string; version: string };
  asOf: string;
  filters: BacklogFilters;
  kind: WorkMovementKind | null;
}

function useMoves({
  api,
  siteId,
  visit,
  ask,
  settled,
  onStale,
  onSignedOut,
}: {
  api: ReturnType<typeof createWorkReportApi>;
  siteId: string;
  visit: string;
  ask: MovesAsk | null;
  settled: boolean;
  /** The figures these jobs belong to have changed. */
  onStale: () => void;
  onSignedOut: () => void;
}) {
  const [list, setList] = useState<(MovesList & { visit: string }) | null>(
    null,
  );
  const [notice, setNotice] = useState<MovesNotice>(null);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // Each new reading takes the next number, so an older answer is let go.
  const turn = useRef(0);
  /** The report time a stale answer already sent back, so it is asked once. */
  const sentBack = useRef<string | null>(null);
  const latest = useRef({ ask, onStale, onSignedOut, list });
  latest.current = { ask, onStale, onSignedOut, list };

  const key =
    ask &&
    JSON.stringify([
      visit,
      ask.stretch.from,
      ask.stretch.to,
      ask.stretch.version,
      ask.filters,
      ask.kind,
    ]);
  const asOf = ask?.asOf ?? null;

  const refused = useCallback((error: string, at: string) => {
    setBusy(false);
    if (readSignedOut(error)) return latest.current.onSignedOut();
    if (readRefused(error)) {
      setList(null);
      return latest.current.onStale();
    }
    if (error === "figures_changed" && sentBack.current !== at) {
      sentBack.current = at;
      return latest.current.onStale();
    }
    setNotice(movesChanged(error) ? "changed" : "failed");
  }, []);

  useEffect(() => {
    void attempt;
    const now = latest.current.ask;
    if (!key || !asOf || !now || !settled) return;
    const mine = ++turn.current;
    const was = latest.current.list;
    // Back from a work order: read as far down as before, so its row is there.
    const wanted = was?.key === key ? was.rows.length : 0;
    setBusy(true);
    setNotice(null);
    void (async () => {
      let next: MovesList | null = null;
      do {
        const result = await api.moves(
          siteId,
          workMovesQuery({ ...now, cursor: next?.cursor ?? null }),
        );
        if (turn.current !== mine) return;
        if (!result.ok) return refused(result.error.error, now.asOf);
        next = next
          ? moreMoves(next, result.value)
          : firstMoves(key, now.asOf, result.value);
      } while (next.cursor && next.rows.length < wanted);
      setBusy(false);
      setList({ ...next, visit });
    })();
    return () => {
      turn.current += 1;
      setBusy(false);
    };
  }, [api, attempt, asOf, key, refused, settled, siteId, visit]);

  const more = () => {
    if (!ask || !list?.cursor || busy || list.key !== key) return;
    const mine = ++turn.current;
    setBusy(true);
    setNotice(null);
    void api
      .moves(
        siteId,
        workMovesQuery({ ...ask, asOf: list.asOf, cursor: list.cursor }),
      )
      .then((result) => {
        if (turn.current !== mine) return;
        if (!result.ok) return refused(result.error.error, list.asOf);
        setBusy(false);
        setList({ ...moreMoves(list, result.value), visit });
      });
  };

  return {
    list: list?.visit === visit ? list : null,
    /** The rows shown answer what is chosen now. */
    current: list !== null && list.key === key,
    notice,
    busy,
    more,
    pageSize: WORK_MOVES_PAGE,
    /** Reads the figures and the jobs again, so they agree. */
    refresh: () => {
      setNotice(null);
      sentBack.current = null;
      onStale();
    },
    retry: () => setAttempt((n) => n + 1),
  };
}
