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
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { flushSync } from "react-dom";
import type { Result } from "../../api-call.ts";
import { setAddress } from "../../order-address.ts";
import { createWorkReportApi } from "../../work-report-api.ts";
import type { OpenerPlace } from "../record-place.ts";
import {
  isNotStarted,
  openingWorkPlace,
  startedDates,
  type WorkPlace,
  withWorkDates,
  workReportAddress,
} from "./work-place.ts";
import {
  accessLost,
  endedAt,
  firstMoves,
  type MovesList,
  type MovesNotice,
  mayBeSame,
  moreMoves,
  movesChanged,
  nothingRead,
  type ReadState,
  readRefused,
  readSignedOut,
  readsOn,
  sameRows,
  settleRead,
  staleAnswer,
} from "./work-read.ts";
import {
  hasReturn,
  readReturn,
  type WorkReturn,
  withReturn,
} from "./work-return.ts";

const BESIDE = "(min-width: 1200px)";
const subscribeBeside = (changed: () => void) => {
  const query = window.matchMedia(BESIDE);
  query.addEventListener("change", changed);
  return () => query.removeEventListener("change", changed);
};
const isBeside = () => window.matchMedia(BESIDE).matches;

/** Takes the row out of the tab's own history entry, if one is there. */
function dropReturn() {
  const { state } = window.history;
  if (hasReturn(state)) setAddress(undefined, withReturn(state, null));
}

/** The start of the browser's next frame, once it has told of any scroll. */
const nextFrame = () =>
  new Promise<number>((done) => requestAnimationFrame(done));

/**
 * What each answer says of this reader's access to this site. That is the same
 * for every read here, whatever its dates, so a refusal counts even when its
 * read is no longer waited for. It doesn't when a read asked for later has
 * already succeeded, or once the page is another site's, reader's or role's.
 */
function useAccess(visit: string) {
  const now = useRef({ asked: 0, allowed: 0 });
  useLayoutEffect(() => {
    void visit;
    return () => {
      now.current = { asked: 0, allowed: 0 };
    };
  }, [visit]);
  /** Call it as a read is asked for, and what it gives with the answer. */
  return useCallback(() => {
    const here = now.current;
    const mine = ++here.asked;
    return (
      result: Result<unknown, { error: string }>,
    ): "lost" | "past" | null => {
      if (here !== now.current) return "past";
      if (result.ok) here.allowed = Math.max(here.allowed, mine);
      else if (accessLost(result.error.error))
        return mine < here.allowed ? "past" : "lost";
      return null;
    };
  }, []);
}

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
  /**
   * Someone back from a job has scrolled its list, or the new one would move
   * the jobs they see. From then on they keep the rows they have, until they
   * ask for the new ones or for another list.
   */
  const keepsRows = useRef(false);
  /**
   * Looks where the page is, and holds the rows if it has moved unheard. It is
   * asked just before rows are replaced, in the same turn.
   */
  const lookAtPage = useRef(() => {});
  /**
   * Whether a list just read can take the rows' place with every job that
   * shows where it is. It is asked at the same moment.
   */
  const mayLetIn = useRef<(next: MovesList) => boolean>(() => true);
  /**
   * Whether these figures can take the place of those on screen with every
   * part that shows where it is. It is asked just before they would.
   */
  const mayShow = useRef<(next: WorkReportRead) => boolean>(() => true);
  /**
   * The person asked for what is being read: another choice, `Refresh list` or
   * `Try again`. It comes in however much it moves. What Hum reads by itself
   * comes in only if it moves nothing that shows (Ife, 2027-01-01, #1786).
   */
  const own = useRef(true);
  /** Newer figures were read and are kept back, with the jobs they have. */
  const [held, setHeld] = useState(false);
  const heldNow = useRef(held);
  heldNow.current = held;
  const [attempt, setAttempt] = useState(0);
  /** `Try again` was pressed, so what it is under stays until that is read. */
  const [again, setAgain] = useState(false);
  /**
   * With nothing read before, as after a reload, the report waits for the row
   * it goes back to, so that both show at their place at once.
   */
  const [awaits, setAwaits] = useState(false);
  const show = useCallback(
    (next: WorkPlace) => {
      moveTo(null);
      // The same choice again reads its list again too.
      if (keepsRows.current || heldNow.current) setAttempt((n) => n + 1);
      keepsRows.current = false;
      own.current = true;
      setHeld(false);
      setAgain(false);
      setAwaits(false);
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
  /** The row this visit goes back to, until it is there. */
  const recordPlace = useRef<WorkReturn | null>(null);
  /** Whose place it is, and the address of the report it was left from. */
  const whereOf = useCallback(
    (address: string) => JSON.stringify([accessKey, address]),
    [accessKey],
  );
  /** The figure the drawer was opened from, kept while a job is open. */
  const opener = useRef<OpenerPlace | null>(null);
  /**
   * Puts the page behind the drawer back, once: in its own frame, or before
   * that with a refusal, so nothing moves after one. Null once done or ended.
   */
  const restore = useRef<(() => void) | null>(null);
  /** Each arrival at the report starts its page anew. */
  const [arrivals, setArrivals] = useState(0);
  /** How many readings of the jobs had ended by then. */
  const ended = useRef({ now: 0, atArrival: 0 });
  const isBlank = useRef(true);
  /** The person has done something, so the report shows where they are. */
  const stopAwaiting = useCallback(() => {
    recordPlace.current = null;
    opener.current = null;
    setDrawer(false);
    setAwaits(false);
  }, []);
  /**
   * Shows the report the tab's history entry names, at the row it was left
   * from, unless a link opened it.
   */
  const arrive = useCallback(
    (next: WorkPlace, returning = true) => {
      show(next);
      own.current = false;
      const back = returning
        ? readReturn(
            window.history.state,
            whereOf(workReportAddress(siteId, next)),
          )
        : null;
      // Another reader's, or other choices': it is no use to this entry now.
      if (returning && !back) dropReturn();
      recordPlace.current = back;
      opener.current = back?.opener ?? null;
      const inDrawer = Boolean(back?.opener) && !isBeside();
      setDrawer(inDrawer);
      // A window too narrow for the jobs shows none to go back to.
      setAwaits(back !== null && isBlank.current && (inDrawer || isBeside()));
      ended.current.atArrival = ended.current.now;
      setArrivals((n) => n + 1);
    },
    [show, siteId, whereOf],
  );
  /** The last job opened, for a browser whose history Hum can't go back in. */
  const lastOpened = useRef<WorkReturn | null>(null);
  /** Keeps where a job was opened from in the report's own history entry. */
  const leave = useCallback((place: WorkReturn) => {
    lastOpened.current = place;
    setAddress(undefined, withReturn(window.history.state, place));
  }, []);
  /** What a person may no longer see is no place to go back to. */
  const forgetPlace = useCallback(() => {
    recordPlace.current = null;
    lastOpened.current = null;
    dropReturn();
  }, []);
  const signedOut = useRef(onSignedOut);
  signedOut.current = onSignedOut;
  const askAccess = useAccess(visit);
  /** The jobs as they are, for the figures' answer, which is read before. */
  const latestList = useRef<{ where: string } | null>(null);
  const holdJobs = useRef(() => {});

  /* ------------------------------------------------------------- figures */

  const [readOf, setRead] = useState<{
    visit: string;
    read: ReadState<WorkReportRead>;
  }>({ visit, read: nothingRead });
  const read = readOf.visit === visit ? readOf.read : nothingRead;
  isBlank.current = read.value === null;
  const [busy, setBusy] = useState(false);
  // Hum's day once it has answered, whatever this computer's clock says.
  const today = siteToday(
    read.value ? new Date(read.value.as_of) : new Date(),
    timeZone,
  );
  const dates = startedDates(asked.dates, today);
  const place = dates === asked.dates ? asked : { ...asked, dates };
  const { filters } = place;
  /**
   * What the tab's address says. Until Hum has said what day it is, that is
   * what was asked: this computer's day could be wrong, and would change it.
   */
  const addressed = read.value ? place : asked;
  const address = workReportAddress(siteId, addressed);
  // A job is gone back to by the address its own entry has, and no other.
  const where = whereOf(address);
  const comeBack = useCallback(() => {
    setAddress(undefined, withReturn(window.history.state, lastOpened.current));
    arrive(addressed);
  }, [arrive, addressed]);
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
    // Hum reads it again by itself once the connection is back.
    if (!online) own.current = false;
  }, [online]);
  /** What is on screen, for an answer to be judged against. */
  const onScreen = useRef<(next: WorkReportRead) => boolean>(() => false);
  onScreen.current = (next) => {
    if (own.current || read.value === null || read.key !== query) return true;
    const today = siteToday(new Date(next.as_of), timeZone);
    // Another day has begun, so the dates and their words would change.
    const same = workReportQuery(
      { dates: notStarted ? "today" : dates, filters },
      today,
    );
    const jobs = latestList.current;
    // Jobs for another choice can't stay, so neither do the figures.
    if ((beside || drawer) && jobs?.where !== where) return true;
    return same === query && mayShow.current(next);
  };
  // Another reader, role or site: what was kept for the last one goes, here
  // and in history, unless this entry's place is the new one's own.
  const visited = useRef(visit);
  useEffect(() => {
    if (visited.current === visit) return;
    visited.current = visit;
    if (!keepsRows.current) return;
    keepsRows.current = false;
    lastOpened.current = null;
    if (!readReturn(window.history.state, where)) {
      recordPlace.current = null;
      dropReturn();
    }
  }, [visit, where]);
  useEffect(() => {
    void attempt;
    if (!reading) return;
    let live = true;
    setBusy(true);
    const accessOf = askAccess();
    void api.report(siteId, query).then((result) => {
      const access = accessOf(result);
      // A later choice of dates has its own answer coming.
      if (!live && access !== "lost") return;
      // Jobs asked for later were given, so Hum is asked which is true now.
      if (access === "past") return setAttempt((n) => n + 1);
      if (live) {
        setBusy(false);
        setAgain(false);
        if (result.ok && !onScreen.current(result.value)) {
          setHeld(true);
          return holdJobs.current();
        }
        // After a failure what was kept back before still is.
        if (result.ok || access === "lost") setHeld(false);
        if (!shown.current) own.current = false;
      }
      if (!result.ok && access === "lost") {
        if (readSignedOut(result.error.error)) signedOut.current();
        forgetPlace();
      }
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
  }, [api, askAccess, attempt, forgetPlace, query, reading, siteId, visit]);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  /** Jobs show too, and their own answer comes after the figures. */
  const shown = useRef(false);
  shown.current = beside || drawer;
  const failedNow = useRef(false);
  const tryAgain = useCallback(() => {
    // Its own answer says where focus goes, with no row to go to after that.
    if (isBlank.current && failedNow.current) recordPlace.current = null;
    own.current = true;
    setAgain(true);
    reload();
  }, [reload]);
  /** The figures on screen answer what is asked now. */
  const settled = read.key === query && !busy;
  const failed =
    read.failed?.key === query && (!busy || again) ? read.failed.error : null;
  failedNow.current = failed !== null;
  /** A refusal took the figures away, and the jobs with them. */
  const gone = read.failed !== null && accessLost(read.failed.error);
  // No frame runs in a hidden tab, so one can wait long after what it was for.
  useLayoutEffect(
    () => () => {
      restore.current = null;
    },
    [visit, active, arrivals, drawer, gone],
  );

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
    settled: settled && !held,
    own,
    gone,
    askAccess,
    back: recordPlace,
    keepsRows,
    lookAtPage,
    mayLetIn,
    where,
    onStale: reload,
    onRefused: () => {
      restore.current?.();
      forgetPlace();
    },
    onSignedOut,
  });
  ended.current.now = moves.ended;
  holdJobs.current = moves.hold;
  latestList.current = moves.list;
  const awaiting =
    awaits &&
    online &&
    failed === null &&
    !gone &&
    (read.value === null || report !== null) &&
    moves.list === null &&
    moves.notice === null;
  // Once it shows, it doesn't wait again.
  if (awaits && !awaiting && online) setAwaits(false);

  return {
    gone,
    awaiting,
    stopAwaiting,
    endedAtArrival: ended.current.atArrival,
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
    tryAgain,
    beside,
    drawer,
    setDrawer,
    moves,
    recordPlace,
    keepsRows,
    lookAtPage,
    mayLetIn,
    mayShow,
    own,
    held,
    where,
    address,
    leave,
    arrive,
    arrivals,
    comeBack,
    opener,
    restore,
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
  own,
  gone,
  askAccess,
  back,
  keepsRows,
  lookAtPage,
  mayLetIn,
  where,
  onStale,
  onRefused,
  onSignedOut,
}: {
  api: ReturnType<typeof createWorkReportApi>;
  siteId: string;
  visit: string;
  ask: MovesAsk | null;
  settled: boolean;
  /** The person asked for what is being read. */
  own: RefObject<boolean>;
  /** The reader may not read the report at all, or is signed out. */
  gone: boolean;
  askAccess: ReturnType<typeof useAccess>;
  back: RefObject<WorkReturn | null>;
  keepsRows: RefObject<boolean>;
  lookAtPage: RefObject<() => void>;
  mayLetIn: RefObject<(next: MovesList) => boolean>;
  /** The choices on the page now, as `WorkReturn.where` has them. */
  where: string;
  /** The figures these jobs belong to have changed. */
  onStale: () => void;
  onRefused: () => void;
  onSignedOut: () => void;
}) {
  const [list, setList] = useState<
    (MovesList & { visit: string; where: string }) | null
  >(null);
  /**
   * The rows just read, built unseen among those from before. Letting them in
   * then adds and removes nothing, so little time is left to scroll unheard.
   */
  const [swap, setSwap] = useState<MovesList | null>(null);
  const [notice, setNotice] = useState<MovesNotice>(null);
  /** The list has been read again and differs from the rows that stay. */
  const [differs, setDiffers] = useState(false);
  /** `Show more` found what the notice says, so it shows in that place. */
  const [foundByMore, setFoundByMore] = useState(false);
  /** How many times the list failed to load, so each is said. */
  const [failures, setFailures] = useState(0);
  /** `Try again` was pressed, so it stays until its answer is in. */
  const again = useRef(false);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  /** How many times a reading has ended, so a kept list is known from a new one. */
  const [ended, setEnded] = useState(0);
  /** How many times access was refused, each clearing the jobs. */
  const [refusals, setRefusals] = useState(0);
  // Each new reading takes the next number, so an older answer is let go.
  const turn = useRef(0);
  /** Whether this selection has had its one new reading without being asked. */
  const readAgain = useRef(false);
  const latest = useRef({ ask, onStale, onRefused, onSignedOut, list, where });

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
    onRefused,
    onSignedOut,
    list,
    where,
  };
  useEffect(() => {
    readAgain.current = false;
    again.current = false;
  }, [selection]);
  useEffect(() => {
    if (!gone) return;
    keepsRows.current = false;
    setList(null);
  }, [gone, keepsRows]);

  /** Access has gone, so the jobs do at once. What is still read goes on. */
  const lose = useCallback(
    (error: string) => {
      // A scroll not heard of yet counts, and can't be seen once rows have gone.
      lookAtPage.current();
      keepsRows.current = false;
      setList(null);
      setRefusals((n) => n + 1);
      latest.current.onRefused();
      if (readSignedOut(error)) latest.current.onSignedOut();
    },
    [keepsRows, lookAtPage],
  );

  const refused = useCallback(
    (error: string, by: "more" | "back" | null = null) => {
      setBusy(false);
      setSwap(null);
      const gone = accessLost(error);
      if (gone) lose(error);
      if (readSignedOut(error)) return;
      // What it says can take room above the rows, or end the return.
      lookAtPage.current();
      const stale =
        staleAnswer(error) || (by === "back" && error === "records_changed");
      if (stale && !readAgain.current) {
        readAgain.current = true;
        return latest.current.onStale();
      }
      again.current = false;
      setFoundByMore(by === "more");
      setFailures((n) => n + 1);
      setNotice(movesChanged(error) ? "changed" : "failed");
      // After any other failure Try again goes on looking for the job's row.
      if (by !== "more" && (gone || movesChanged(error)))
        setEnded((n) => n + 1);
    },
    [lookAtPage, lose],
  );

  useEffect(() => {
    void attempt;
    const now = latest.current.ask;
    if (!key || !asOf || !now || !settled) return;
    const mine = ++turn.current;
    const { list: kept, where } = latest.current;
    // Another reader's rows are never these.
    const was = kept?.visit === visit ? kept : null;
    // Another choice since is not where the job was opened from.
    if (back.current?.where !== where) back.current = null;
    const place = back.current;
    setBusy(true);
    // A notice beside rows that stay does too: it is still true.
    if (!keepsRows.current) {
      if (!again.current) setNotice(null);
      setDiffers(false);
    }
    void (async () => {
      let next: MovesList | null = null;
      const asked = new Set<string>();
      const byItself = () => !own.current && was?.where === where;
      const goesOn = (list: MovesList) =>
        keepsRows.current && was
          ? mayBeSame(was, list)
          : readsOn(list, was, place);
      do {
        if (next?.cursor) asked.add(next.cursor);
        const accessOf = askAccess();
        const result = await api.moves(
          siteId,
          workMovesQuery({ ...now, cursor: next?.cursor ?? null }),
        );
        const access = accessOf(result);
        if (turn.current !== mine) {
          if (!result.ok && access === "lost") lose(result.error.error);
          return;
        }
        if (access === "past") return;
        if (!result.ok) return refused(result.error.error, place && "back");
        next = next
          ? moreMoves(next, result.value)
          : firstMoves(key, now.asOf, result.value);
        next = endedAt(next, asked, result.value.moves.length);
        if (goesOn(next) || !was) continue;
        if (!place && !keepsRows.current && !byItself()) continue;
        // The new rows are built and laid out first, which is the slow part. A
        // person can start to scroll meanwhile and be heard.
        const built = next;
        // For rows that stay it is only the counts, which can take more lines.
        const stays = keepsRows.current ? latest.current.list : null;
        if (!stays || sameRows(stays, built)) flushSync(() => setSwap(built));
        // A frame tells only what came before it began, and one can have begun
        // before those were built. So this takes one that began since.
        const since = performance.now();
        let began: number;
        do {
          began = await nextFrame();
          if (turn.current !== mine) return;
        } while (!keepsRows.current && began < since);
        // In one turn from here to the new rows: an input can be told of late,
        // so it is the page itself that says whether it has moved.
        lookAtPage.current();
      } while (goesOn(next));
      const fresh = { ...next, visit, where };
      const held = keepsRows.current ? latest.current.list : null;
      let lets = held === null || sameRows(held, fresh);
      if (lets && (held || byItself() || (place && was?.where === where)))
        lets = mayLetIn.current(next);
      if (!lets) keepsRows.current = true;
      again.current = false;
      own.current = false;
      flushSync(() => {
        const rows = lets ? null : latest.current.list;
        const keeps = rows !== null;
        if (!keeps) keepsRows.current = false;
        setNotice(null);
        setEnded((n) => n + 1);
        setDiffers(keeps);
        setList(keeps ? rows : fresh);
      });
      // Drawn after that: each of these has the whole page styled again.
      setBusy(false);
      setSwap(null);
    })();
    return () => {
      turn.current += 1;
      setBusy(false);
      setSwap(null);
    };
  }, [
    api,
    askAccess,
    attempt,
    asOf,
    back,
    keepsRows,
    key,
    lookAtPage,
    lose,
    mayLetIn,
    refused,
    settled,
    siteId,
    visit,
  ]);

  const more = () => {
    if (!ask || !list?.cursor || busy || list.key !== key) return;
    const mine = ++turn.current;
    setBusy(true);
    // Under `Try again` it stays until this is answered.
    if (notice !== "failed") setNotice(null);
    const accessOf = askAccess();
    void api
      .moves(
        siteId,
        workMovesQuery({ ...ask, asOf: list.asOf, cursor: list.cursor }),
      )
      .then((result) => {
        const access = accessOf(result);
        if (turn.current !== mine) {
          if (!result.ok && access === "lost") lose(result.error.error);
          return;
        }
        if (access === "past") return;
        if (!result.ok) return refused(result.error.error, "more");
        setBusy(false);
        setNotice(null);
        // Rows that have gone since stay gone.
        setList((was) => was && { ...list, ...moreMoves(list, result.value) });
      });
  };

  return {
    list: list?.visit === visit ? list : null,
    swap,
    /** The rows shown answer what is chosen now. */
    current: list !== null && list.key === key && !differs,
    /** These rows stay, though a newer list has been read. */
    differs: differs && keepsRows.current,
    ended,
    refusals,
    notice,
    foundByMore,
    failures,
    busy,
    more,
    pageSize: WORK_MOVES_PAGE,
    /** These rows stay with the figures they agree with, which are held. */
    hold: () => {
      if (latest.current.list === null) return;
      // A scroll not heard of yet counts.
      lookAtPage.current();
      keepsRows.current = true;
      again.current = false;
      setNotice(null);
      setDiffers(true);
      setEnded((n) => n + 1);
    },
    /** Reads the figures and the jobs again, so they agree. */
    refresh: () => {
      keepsRows.current = false;
      again.current = false;
      setDiffers(false);
      setNotice(null);
      readAgain.current = false;
      own.current = true;
      onStale();
    },
    retry: () => {
      readAgain.current = false;
      again.current = true;
      own.current = true;
      setAttempt((n) => n + 1);
    },
  };
}
