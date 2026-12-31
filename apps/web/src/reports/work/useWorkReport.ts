import type { BacklogFilters } from "@hum/session";
import { siteToday } from "@hum/session";
import type { ReportDays } from "@hum/session/report-period";
import type { WorkMovementKind } from "@hum/session/work-movement";
import {
  rowsOf,
  WORK_MOVES_PAGE,
  type WorkDates,
  type WorkReportRead,
  wholeStretch,
  workDays,
  workMovesQuery,
  workReportQuery,
} from "@hum/session/work-report";
import {
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createWorkReportApi } from "../../work-report-api.ts";
import type { OpenerPlace } from "../record-place.ts";
import {
  isNotStarted,
  openingWorkPlace,
  startedDates,
  type WorkPlace,
  withWorkDates,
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
  rowsWanted,
  settleRead,
  staleAnswer,
} from "./work-read.ts";
import type { WorkReturn } from "./work-return.ts";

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
  /** Changes with every choice, so what was still being typed or moved ends. */
  const [choices, setChoices] = useState(0);
  // Where an end of the dates is while it moves. Only `settle` asks for it.
  const [moving, setMoving] = useState<ReportDays | null>(null);
  const move = useRef<{
    dates: ReportDays | null;
    wait?: ReturnType<typeof setTimeout>;
  }>({ dates: null });
  const moveTo = useCallback((dates: ReportDays | null) => {
    clearTimeout(move.current.wait);
    move.current = { dates };
    setMoving(dates);
  }, []);
  // Another site or reader, or leaving the page, ends a move on its way.
  useEffect(() => () => moveTo(null), [visit, active, moveTo]);
  const show = useCallback(
    (next: WorkPlace) => {
      moveTo(null);
      setChoices((n) => n + 1);
      setRefusedAt(null);
      setChosen({ siteId, place: next });
    },
    [moveTo, siteId],
  );
  /** A link to a site the reader can't open. */
  const [refusedAt, setRefusedAt] = useState<string | null>(null);
  const refuse = useCallback(() => {
    moveTo(null);
    setRefusedAt(visit);
  }, [moveTo, visit]);
  const beside = useSyncExternalStore(subscribeBeside, isBeside);
  const [drawer, setDrawer] = useState(false);
  /** The job a person opened, until its row is back. */
  const recordPlace = useRef<WorkReturn | null>(null);
  /** The figure the drawer was opened from, kept while a job is open. */
  const opener = useRef<OpenerPlace | null>(null);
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
  // What a timer or a let go end acts on: the choices as they are by then.
  const now = useRef({ place, today });
  now.current = { place, today };
  const chooseDates = useCallback(
    (next: WorkDates) => {
      const { place, today } = now.current;
      const asked = workDays(place.dates, today);
      if (
        typeof next !== "string" &&
        next.from === asked.from &&
        next.to === asked.to
      )
        return moveTo(null);
      show(withWorkDates(place, next));
    },
    [moveTo, show],
  );
  /** Asks for the dates a moving end is on, `after` some rest. */
  const settle = useCallback(
    (after = 0) => {
      clearTimeout(move.current.wait);
      const ask = () => {
        if (move.current.dates) chooseDates(move.current.dates);
      };
      if (after === 0) ask();
      else move.current.wait = setTimeout(ask, after);
    },
    [chooseDates],
  );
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
    back: recordPlace,
    onStale: reload,
    onSignedOut,
  });

  return {
    may: may && refusedAt !== visit && !readRefused(read.failed?.error),
    refuse,
    online,
    place,
    show,
    chooseDates,
    choice: `${visit}/${choices}`,
    moving,
    moveTo,
    settle,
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
    opener,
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
  back,
  onStale,
  onSignedOut,
}: {
  api: ReturnType<typeof createWorkReportApi>;
  siteId: string;
  visit: string;
  ask: MovesAsk | null;
  settled: boolean;
  back: RefObject<WorkReturn | null>;
  /** The figures these jobs belong to have changed. */
  onStale: () => void;
  onSignedOut: () => void;
}) {
  const [list, setList] = useState<
    (MovesList & { visit: string; selection: string }) | null
  >(null);
  const [notice, setNotice] = useState<MovesNotice>(null);
  /** `Show more` found what the notice says, so it shows in that place. */
  const [foundByMore, setFoundByMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // Each new reading takes the next number, so an older answer is let go.
  const turn = useRef(0);
  /** Whether this selection has had its one new reading without being asked. */
  const readAgain = useRef(false);
  const latest = useRef({ ask, onStale, onSignedOut, list, selection: "" });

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
  // What the person chose, without the version Hum gives it at each reading.
  const selection =
    ask &&
    JSON.stringify([
      visit,
      ask.stretch.from,
      ask.stretch.to,
      ask.filters,
      ask.kind,
    ]);
  latest.current = {
    ask,
    onStale,
    onSignedOut,
    list,
    selection: selection ?? "",
  };
  useEffect(() => {
    readAgain.current = false;
  }, [selection]);

  const refused = useCallback((error: string, byMore = false) => {
    setBusy(false);
    if (readSignedOut(error)) return latest.current.onSignedOut();
    if (readRefused(error)) setList(null);
    if (staleAnswer(error) && !readAgain.current) {
      readAgain.current = true;
      return latest.current.onStale();
    }
    setFoundByMore(byMore);
    setNotice(movesChanged(error) ? "changed" : "failed");
  }, []);

  useEffect(() => {
    void attempt;
    const now = latest.current.ask;
    if (!key || !asOf || !now || !settled) return;
    const mine = ++turn.current;
    const { selection } = latest.current;
    const wanted = rowsWanted(
      latest.current.list,
      { key, selection },
      back.current !== null,
    );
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
        if (!result.ok) return refused(result.error.error);
        next = next
          ? moreMoves(next, result.value)
          : firstMoves(key, now.asOf, result.value);
      } while (next.cursor && next.rows.length < wanted);
      setBusy(false);
      setList({ ...next, visit, selection });
    })();
    return () => {
      turn.current += 1;
      setBusy(false);
    };
  }, [api, attempt, asOf, back, key, refused, settled, siteId, visit]);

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
        if (!result.ok) return refused(result.error.error, true);
        setBusy(false);
        setList({ ...list, ...moreMoves(list, result.value) });
      });
  };

  return {
    list: list?.visit === visit ? list : null,
    /** The rows shown answer what is chosen now. */
    current: list !== null && list.key === key,
    notice,
    foundByMore,
    busy,
    more,
    pageSize: WORK_MOVES_PAGE,
    /** Reads the figures and the jobs again, so they agree. */
    refresh: () => {
      setNotice(null);
      readAgain.current = false;
      onStale();
    },
    retry: () => {
      readAgain.current = false;
      setAttempt((n) => n + 1);
    },
  };
}
