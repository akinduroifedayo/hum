import { t } from "@hum/i18n/web";
import {
  type CloseOutChanges,
  type CloseOutCommand,
  type CloseOutValues,
  creditedWords,
  currentSite,
  dayWithYear,
  type GuestWorkRow,
  recordedProblem,
  type Session,
  type WorkOrder,
  type WorkOrderDetail,
  type WorkOrderMove,
} from "@hum/session";
import {
  Activity,
  Fragment,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Badge } from "@/badge.tsx";
import { draftOpen } from "../close-out-draft-model.ts";
import {
  closeOutTimeRows,
  unansweredSave as isUnanswered,
  type PartOrigins,
  savedSince,
} from "../close-out-model.ts";
import { GuestCommentActivity } from "../comments/Thread.tsx";
import { conflictsCopy } from "../conflicts-copy.ts";
import type { GuestsApi } from "../guest-api.ts";
import { guestCopy } from "../guest-copy.ts";
import {
  type GuestAction,
  guestActions,
  guestMinutes,
  guestRunning,
  guestStartHeld,
  guestToday,
} from "../guest-model.ts";
import { emailLink } from "../links.ts";
import { openModal } from "../modal-dialog.ts";
import { BinCountDialog } from "../parts/BinCountDialog.tsx";
import { partsCopy } from "../parts-copy.ts";
import { WordsBy } from "../people/WordsBy.tsx";
import { LeaveDialog } from "../priority/PrioritySettingsPage.tsx";
import { preparePhoto } from "../requests/photo.ts";
import { RequestRefused } from "../requests/RequestViewPage.tsx";
import { GuestDock, type GuestPage } from "../shell/Dock.tsx";
import { Icon } from "../shell/Icon.tsx";
import { useLayout, useNav } from "../shell/Shell.tsx";
import { LoadFailed, OfflineNote } from "../shell/States.tsx";
import { StatusBar } from "../shell/StatusBar.tsx";
import { Toast } from "../shell/Toast.tsx";
import { ToastRegion } from "../shell/ToastRegion.tsx";
import { similarScopeOf } from "../similar-fixes-model.ts";
import { statesCopy } from "../states-copy.ts";
import { draftLeaveIntro } from "../unsaved-draft.ts";
import {
  CloseOutEditor,
  type CloseOutSettingState,
  CloseOutSummary,
} from "../work-orders/CloseOutSection.tsx";
import { SimilarFixes } from "../work-orders/SimilarFixes.tsx";
import { StatusPill } from "../work-orders/WorkOrderStatusPill.tsx";
import { Attachments, UploadCard } from "../work-orders/WorkOrdersPage.tsx";
import type { WorkOrdersApi } from "../work-orders-api.ts";
import { estimatedCostFact, refusalReloads } from "../work-orders-model.ts";
import {
  type CountWindow,
  countToMake,
  windowLeft,
  windowMayAct,
} from "./assigned-count.ts";
import { watchRecoveryActions } from "./check-result.ts";
import {
  type GuestSaves,
  guestSaves,
  type PriorSubmission,
} from "./close-out-saves.ts";
import { useGuestOrder } from "./guest-order.ts";
import {
  createNotices,
  type GuestNotice,
  type Told,
  type Wanted,
} from "./notices.ts";
import { createUnsentPhotos, type UnsentPhoto } from "./unsent-photos.ts";

const unanswered = (): DetailAnswer => ({
  ok: false,
  error: { error: "no_connection" },
});
const accessDenied = (error: string) =>
  ["not_found", "work_order_not_assigned", "role_refused"].includes(error);
type JobReader = {
  job: string;
  read: (saved?: DetailAnswer) => Promise<unknown>;
};
type DetailAnswer = Awaited<ReturnType<WorkOrdersApi["detail"]>>;
/** A press that is answered later. */
interface Act extends Told {
  /** What the close-out's steps are for; null: Save for later. */
  wanted?: Wanted | null;
  origins?: PartOrigins;
  expected?: CloseOutValues;
  prior?: PriorSubmission[] | undefined;
  /** Hum took a step of it. */
  partly?: boolean;
}
type Sending = ReturnType<ReturnType<typeof createUnsentPhotos>["add"]>;
type Notices = ReturnType<typeof createNotices>;
type GuestSession = Session & { guest: { ends_on: string } };
/**
 * What the page may show. `held` keeps the job mounted out of sight, with what
 * is typed on it, while Hum is asked again whether it is still theirs.
 */
interface WorkPage {
  access: "checking" | "open" | "failed";
  denied: boolean;
  held: boolean;
  value: WorkOrderDetail | null;
  /** Identity of the last failed PATCH when this detail GET started. */
  readAfterPatch?: CloseOutValues | undefined;
  /** Parts two overlapping answers differ on, until a fresh read settles them. */
  doubt: readonly string[];
  counting: CountWindow | null;
}
const OPENING: WorkPage = {
  denied: false,
  access: "checking",
  held: false,
  value: null,
  doubt: [],
  counting: null,
};
/** A request on its way, and the answers that arrived since it was sent. */
interface Flight {
  refusals: number;
  met: { value: WorkOrderDetail; stale: boolean }[];
}
type Load<T> =
  | { kind: "loading" }
  | { kind: "failed" }
  | { kind: "ready"; value: T };

/**
 * Whether `a` holds something `b` was read too early for. Hum counts three
 * parts of the answer, and each count only goes up: the order's own row, the
 * close-out, and the timer's entries.
 */
const ahead = (a: WorkOrderDetail, b: WorkOrderDetail): boolean =>
  a.work_order.version > b.work_order.version ||
  savedSince(a.closeout, b.closeout) ||
  a.time.length > b.time.length;

const COUNTED = ["work_order", "closeout", "time"];
const alike = (a: unknown, b: unknown) =>
  (JSON.stringify(a) ?? "null") === (JSON.stringify(b) ?? "null");

/**
 * What `was` says of the row that its count doesn't cover: its approval, and
 * who wrote words that are still the same.
 */
const readWith = (was: WorkOrder, now: WorkOrder) => ({
  approval: was.approval,
  ...(was.title === now.title && { title_by: was.title_by }),
  ...(was.description === now.description && {
    request_raised_by: was.request_raised_by,
  }),
});

/**
 * The parts no count covers that two answers differ on. All else on the answer
 * comes from other tables, so a new part is in doubt until it is counted.
 */
function differs(a: WorkOrderDetail, b: WorkOrderDetail): string[] {
  const [x, y] = [a, b] as unknown as Record<string, unknown>[];
  const parts = Object.keys({ ...x, ...y }).filter(
    (key) => !COUNTED.includes(key) && !alike(x?.[key], y?.[key]),
  );
  const [was, now] = [a.work_order, b.work_order];
  if (!alike(was.approval, now.approval)) parts.push("approval");
  if (!alike({ ...now, ...readWith(was, now) }, now)) parts.push("credit");
  if (was.version === now.version && !alike(was, now)) parts.push("work_order");
  return parts;
}

/**
 * The page once an answer joins it: the newest of each counted part. The rest
 * is the answer's when it is `sure`, known to be read after what the page
 * shows, and stays as it was when it isn't.
 */
function joined(
  was: WorkOrderDetail | null,
  now: WorkOrderDetail,
  sure: boolean,
): WorkOrderDetail {
  if (!was) return now;
  const moved = now.work_order.version - was.work_order.version;
  const order =
    moved < 0 || (moved === 0 && !sure)
      ? was.work_order
      : sure
        ? now.work_order
        : { ...now.work_order, ...readWith(was.work_order, now.work_order) };
  return {
    ...(sure ? now : was),
    work_order: order,
    closeout: savedSince(was.closeout, now.closeout)
      ? was.closeout
      : now.closeout,
    time: was.time.length > now.time.length ? was.time : now.time,
  };
}

/**
 * A window over the job, put out of sight with what is typed in it. Unlike a
 * hidden `Activity` it stays live, so an answer to what it sent still lands.
 * A modal left open unseen would block the page, so it shuts and opens again.
 */
function KeptWindow({
  mode,
  children,
}: {
  mode: "visible" | "hidden";
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const shut = useRef<HTMLDialogElement[]>([]);
  useLayoutEffect(() => {
    if (mode === "visible") {
      for (const dialog of shut.current.splice(0))
        if (dialog.isConnected) openModal(dialog, { current: null });
      return;
    }
    shut.current = [
      ...(box.current?.querySelectorAll<HTMLDialogElement>("dialog[open]") ??
        []),
    ];
    for (const dialog of shut.current) dialog.close();
  }, [mode]);
  return (
    <div
      ref={box}
      style={{ display: mode === "visible" ? "contents" : "none" }}
    >
      {children}
    </div>
  );
}

type Refusal = Extract<DetailAnswer, { ok: false }>["error"];

/** Hum refused a timer press because the timer already stands as wanted. */
const alreadySo = (wanted: Wanted, { error }: Refusal) =>
  (wanted === "start" && error === "work_order_timer_running") ||
  (wanted === "stop" && error === "work_order_timer_not_running");

/**
 * What to say of a failed press once its page can't; null: nothing. `partly`:
 * Hum took a step of it before.
 */
function lateText(
  wanted: Wanted,
  refusal: Refusal,
  partly: boolean,
): string | null {
  if (alreadySo(wanted, refusal)) return null;
  const unanswered = isUnanswered(refusal);
  if (wanted === "work")
    return unanswered ? guestCopy.startUnanswered : guestCopy.startRefused;
  if (wanted === "start" || wanted === "stop")
    return unanswered ? guestCopy.timerUnanswered : guestCopy.timerRefused;
  if (wanted === "dismiss" || wanted === "retry")
    return unanswered ? guestCopy.draftUnanswered : guestCopy.draftRefused;
  if (unanswered) return guestCopy.closeOutUnanswered;
  return partly ? guestCopy.closeOutPartly : guestCopy.closeOutRefused;
}

/**
 * Whether the page says it beside the close-out, with no notice: it raises one
 * only for a refusal that makes it read again, and an open form (`typing`)
 * only for one of Hum's draft.
 */
const saidInline = (wanted: Wanted, refusal: Refusal, typing: boolean) =>
  !["work", "start", "stop"].includes(wanted) &&
  (!refusalReloads(refusal) ||
    (typing && !refusal.error.startsWith("work_order_closeout_draft_")));

const subscribeOnline = (onChange: () => void) => {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
};

/**
 * A contractor guest's web (#152 boards 09–14 and 26, #176): the approved
 * dock and status bar with two destinations, Today and Your account. Today
 * explains guest access above the work orders assigned to them; one opens
 * to start it, run their own timer, add photos and enter the close-out
 * (Mark Complete or Save for later). The web needs a connection; the phone
 * works without one.
 */
export function GuestShell({
  session,
  personId,
  guests,
  works,
  onSignOut,
}: {
  session: GuestSession;
  personId: string;
  guests: GuestsApi;
  works: WorkOrdersApi;
  onSignOut: () => void;
}) {
  const [page, setPage] = useState<GuestPage>("today");
  // A request's email link (#706): a Guest reads only the work orders assigned
  // to them (Roles rule 8), so it shows S5 and is never looked up. Its Back
  // and its button open Today, a Guest's only page behind it.
  const [requestLink, setRequestLink] = useState(() => {
    const link = emailLink(window.location.search);
    return link?.kind === "notification" && link.request !== undefined;
  });
  useEffect(() => {
    if (requestLink) window.history.replaceState(null, "", "/");
  }, [requestLink]);
  const site = currentSite(session);
  const { open, setOpen, follow, leaving } = useGuestOrder(
    site.id,
    page !== "today" || requestLink,
    useCallback(() => {
      setPage("today");
      setRequestLink(false);
    }, []),
    () => given.saves,
  );
  /** Orders all that the guest does, and what is read of it. */
  const clock = useRef(0);
  const tick = useCallback(() => ++clock.current, []);
  const [unsent, setUnsent] = useState<readonly UnsentPhoto[]>([]);
  const photos = useMemo(
    () =>
      createUnsentPhotos({
        now: tick,
        prepare: preparePhoto,
        send: (...photo) => guests.addPhoto(...photo),
        show: setUnsent,
      }),
    [guests, tick],
  );
  // They end with this person's sign-in, not with a job page.
  useLayoutEffect(() => () => photos.end(), [photos, personId]);
  const saves = useMemo(guestSaves, [personId, site.id]);
  useLayoutEffect(() => saves.end, [saves]);
  const [notice, setNotice] = useState<GuestNotice | null>(null);
  /** Reads the job open now again. */
  const reader = useRef<JobReader | null>(null);
  // Each person has their own.
  const notices = useMemo(
    () =>
      createNotices({
        now: tick,
        show: setNotice,
        reread: (job) =>
          reader.current?.job === job ? reader.current.read() : null,
      }),
    [personId, tick],
  );
  useLayoutEffect(() => {
    notices.signIn();
    return () => notices.signOut();
  }, [notices]);
  useLayoutEffect(() => {
    if (!notice?.recoveryAction) return;
    const row = document.getElementById?.(notice.recoveryAction)?.parentElement;
    if (row) return watchRecoveryActions(row, () => notices.dismiss(notice.id));
  }, [notice, notices]);
  const layout = useLayout();
  const nav = useNav();
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine);
  /** One opening of a job by one person. Opening it again is another visit. */
  const job = page === "today" && !requestLink ? open : null;
  const [visit, setVisit] = useState({ job, personId, siteId: site.id });
  if (
    visit.job !== job ||
    visit.personId !== personId ||
    visit.siteId !== site.id
  ) {
    setVisit({ job, personId, siteId: site.id });
  }
  const live = useRef<typeof visit | null>(null);
  useLayoutEffect(() => {
    live.current = visit;
    return () => {
      live.current = null;
      notices.leave();
    };
  }, [visit, notices]);
  /**
   * All that a job page can do outside itself. Its requests outlive it, and a
   * closed page can't know what the page open now has learned, so what it was
   * given stops working once its visit ends. What the guest started there goes
   * on: `photos` owns a photo already picked, and `notices` hears how a press
   * ended, so `begin` works even for a step sent after the page closed.
   */
  const given = useMemo(() => {
    const whileOpen =
      <Args extends unknown[], Got>(run: (...args: Args) => Got) =>
      (...args: Args) =>
        live.current === visit ? run(...args) : undefined;
    return {
      saves: saves.visit(
        visit.job ?? "",
        () => live.current === visit,
        (saved) => {
          if (reader.current?.job === visit.job)
            void reader.current.read(saved);
        },
      ),
      /** `names`: the job, if the words may name it. */
      notify: whileOpen(
        (text: string, done?: boolean, names?: string, told?: Told) =>
          notices.raise(
            visit.job ?? "",
            text,
            !!done,
            names,
            told ?? { at: tick() },
          ),
      ),
      /** The job is out of sight, back, or taken away. */
      hide: whileOpen(notices.hide),
      reveal: whileOpen(notices.reveal),
      retract: whileOpen(notices.withdraw),
      settled: whileOpen(notices.done),
      onStanding: whileOpen(photos.standing),
      addPhoto: whileOpen(photos.add),
      retryPhoto: whileOpen(photos.retry),
      dropPhoto: whileOpen(photos.drop),
      onBack: whileOpen(() => setOpen(null)),
      onFollow: whileOpen((id: string) => {
        if (visit.job) follow(visit.job, id);
      }),
      onRead: whileOpen(notices.saw),
      begin: (id: string, wanted: Wanted, act: Told) =>
        notices.begin(id, wanted, act, () => live.current === visit),
    };
  }, [visit, tick, saves, photos, notices, setOpen, follow]);
  const labels = { today: guestCopy.today, account: guestCopy.account };
  const discardStatus = useSyncExternalStore(
    saves.subscribePending,
    () => leaving?.scope.status() ?? null,
  );

  const recovery = !!notice?.recoveryAction && leaving?.owner !== given.saves;
  const statusBar = (
    <StatusBar
      sync={{ kind: "synced" }}
      online={online}
      siteName={site.name}
      siteId={site.id}
      personName={session.person.name}
      layout={layout}
      narrow={nav === "bar"}
    />
  );

  return (
    <div
      className={`shell is-compact guest-shell${nav === "bar" ? " is-narrow" : ""}`}
    >
      <GuestDock
        session={session}
        nav={nav}
        page={page}
        labels={labels}
        narrowStatus={nav === "bar" ? statusBar : undefined}
        onPage={(next) => {
          setPage(next);
          setOpen(null);
          setRequestLink(false);
        }}
      />
      <div className={recovery ? "guest-page has-recovery" : "guest-page"}>
        <div className="guest-window">
          <main className="shell-sheet is-washed guest-sheet">
            <div className="guest-main">
              {page === "account" ? (
                <Account session={session} onSignOut={onSignOut} />
              ) : requestLink ? (
                <RequestRefused
                  onBack={() => setRequestLink(false)}
                  onOpenMySite={() => setRequestLink(false)}
                />
              ) : open ? (
                <Fragment key={`${site.id}:${personId}`}>
                  <Work
                    key={open}
                    id={open}
                    photos={unsent.filter((photo) => photo.job === open)}
                    session={session}
                    personId={personId}
                    guests={guests}
                    works={works}
                    online={online}
                    reader={reader}
                    now={tick}
                    {...given}
                  />
                </Fragment>
              ) : (
                <Today
                  session={session}
                  guests={guests}
                  online={online}
                  notices={notices}
                  onOpen={setOpen}
                />
              )}
            </div>
          </main>
        </div>
        <ToastRegion inFlow={recovery} />
      </div>
      {nav === "bar" ? null : statusBar}
      {leaving?.owner === given.saves ? (
        <LeaveDialog
          announceIntro={discardStatus !== null}
          intro={
            discardStatus === "pending"
              ? t("web.guest.leaveSending")
              : discardStatus === "failed"
                ? t("web.guest.leaveFailed")
                : discardStatus === "saved"
                  ? t("web.guest.leaveFinishedSave")
                  : discardStatus === "ended"
                    ? t("web.guest.leaveEnded")
                    : draftLeaveIntro(leaving.draft)
          }
          onStay={leaving.stay}
          onLeave={leaving.go}
        />
      ) : null}
      <Toast
        // The compact sheet owns the bottom edge until the guest decides.
        message={leaving?.owner === given.saves ? null : notice}
        onDone={() => {
          if (notice) notices.dismiss(notice.id);
        }}
      />
    </div>
  );
}

function Retry({
  denied,
  offline,
  onRetry,
}: {
  offline: boolean;
  denied?: boolean;
  onRetry: () => void;
}) {
  return (
    <LoadFailed
      title={
        denied ? t("web.guestChoice.unavailable") : guestCopy.loadFailedTitle
      }
      body={
        denied
          ? t("web.guestChoice.noAccess")
          : offline
            ? statesCopy.connectGuestWork
            : statesCopy.serverBody
      }
      offline={offline}
      onRetry={onRetry}
      className="guest-panel"
    />
  );
}

function Today({
  session,
  guests,
  online,
  notices,
  onOpen,
}: {
  session: GuestSession;
  guests: GuestsApi;
  online: boolean;
  notices: Notices;
  onOpen: (id: string) => void;
}) {
  const [rows, setRows] = useState<Load<GuestWorkRow[]>>({ kind: "loading" });
  const load = useCallback(async () => {
    setRows({ kind: "loading" });
    const since = notices.now();
    const got = await guests.work();
    if (got.ok)
      for (const { id, status } of got.value.work_orders)
        notices.saw(id, { status }, since);
    setRows(
      got.ok
        ? { kind: "ready", value: got.value.work_orders }
        : { kind: "failed" },
    );
  }, [guests, notices]);
  useEffect(() => {
    void load();
  }, [load]);

  const access = (
    <section
      className="guest-panel is-plain"
      aria-label={guestCopy.accessTitle}
    >
      <h2 className="guest-group-title">{guestCopy.accessTitle}</h2>
      <p className="guest-body">
        {guestCopy.accessBody(dayWithYear(session.guest.ends_on))}
      </p>
    </section>
  );
  const title = <h1 className="guest-title">{guestCopy.today}</h1>;

  if (rows.kind === "loading")
    return (
      <>
        {title}
        {access}
        <ul
          className="guest-list"
          aria-busy="true"
          aria-label={guestCopy.loading}
        >
          {[0, 1, 2].map((i) => (
            <li key={i} className="guest-row is-skeleton">
              <span className="hum-skeleton" />
              <span className="hum-skeleton" />
            </li>
          ))}
        </ul>
      </>
    );
  if (rows.kind === "failed")
    return (
      <>
        {title}
        {access}
        <Retry offline={!online} onRetry={() => void load()} />
      </>
    );
  const today = guestToday(rows.value);
  const groups = [
    [guestCopy.working, today.working],
    [guestCopy.upNext, today.upNext],
    [guestCopy.waiting, today.waiting],
  ] as const;
  return (
    <>
      {title}
      {access}
      {groups.every(([, list]) => list.length === 0) ? (
        <p className="guest-panel is-plain guest-note">{guestCopy.none}</p>
      ) : (
        groups.map(([heading, list]) =>
          list.length === 0 ? null : (
            <section key={heading} className="guest-group" aria-label={heading}>
              <h2 className="guest-group-title">{heading}</h2>
              <ul className="guest-list">
                {list.map((row) => (
                  <li key={row.id}>
                    <button
                      type="button"
                      className="guest-row"
                      onClick={() => onOpen(row.id)}
                    >
                      <span className="guest-row-title">{row.title}</span>
                      <span className="guest-row-meta">
                        {row.code ? (
                          <span className="hum-tag-id">{row.code}</span>
                        ) : null}
                        {row.place ? <span>{row.place}</span> : null}
                        <WordsBy by={row.title_by} />
                      </span>
                      <StatusPill status={row.status} />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ),
        )
      )}
    </>
  );
}

function Work({
  saves,
  id,
  photos,
  onStanding,
  reader,
  now: sentAt,
  onRead,
  begin,
  addPhoto,
  retryPhoto,
  dropPhoto,
  session,
  personId,
  guests,
  works,
  online,
  notify,
  hide,
  reveal,
  retract,
  settled,
  onBack,
  onFollow,
}: {
  id: string;
  saves: GuestSaves;
  /** This job's photos that no read has shown yet. */
  photos: readonly UnsentPhoto[];
  onStanding: (
    id: string,
    held: readonly string[] | null,
  ) => readonly string[] | undefined;
  /** Where the shell finds how to read this job again. */
  reader: { current: JobReader | null };
  /** Now, to tell what was done or sent before something from after. */
  now: () => number;
  onRead: Notices["saw"];
  begin: (
    id: string,
    wanted: Wanted,
    act: Told,
  ) => ReturnType<Notices["begin"]>;
  addPhoto: (site: string, id: string, file: File) => Sending | undefined;
  retryPhoto: (photo: string) => Sending | undefined;
  dropPhoto: (photo: string) => void;
  session: GuestSession;
  personId: string;
  guests: GuestsApi;
  works: WorkOrdersApi;
  online: boolean;
  notify: (
    text: string,
    done: boolean | undefined,
    names: string | undefined,
    told: Told,
  ) => void;
  hide: Notices["hide"];
  reveal: Notices["reveal"];
  retract: Notices["withdraw"];
  settled: Notices["done"];
  onBack: () => void;
  onFollow: (id: string) => void;
}) {
  const site = currentSite(session);
  const [page, setPage] = useState<WorkPage>(OPENING);
  const [setting, setSetting] = useState<CloseOutSettingState>({
    kind: "loading",
  });
  const [busy, setBusy] = useState(false);
  const [typing, setTyping] = useState(false);
  const completion = useSyncExternalStore(saves.subscribe, saves.completion);
  const completeStatus = useRef<HTMLParagraphElement>(null);
  const focusComplete = useRef(false);
  useLayoutEffect(() => {
    if (
      page.access === "open" &&
      focusComplete.current &&
      completeStatus.current
    ) {
      focusComplete.current = false;
      if (document.activeElement === document.body)
        completeStatus.current.focus();
    }
  }, [page]);
  const [recovery, setRecovery] = useState<ReturnType<GuestSaves["recover"]>>();
  const [cancels, setCancels] = useState(0);
  const photoInput = useRef<HTMLInputElement>(null);
  const [openingCount, setOpeningCount] = useState(false);

  /**
   * The page as it stands now, the refusals so far, and what is on its way.
   * Hum judges each request when it gets to it, so the order they were sent in
   * says nothing. Only a request sent after an answer arrived is known to be
   * judged after it.
   */
  const now = useRef({
    page: OPENING,
    lastFailedPatch: undefined as CloseOutValues | undefined,
    saved: null as WorkOrderDetail["closeout"],
    refusals: 0,
    flights: new Set<Flight>(),
    settling: null as Promise<DetailAnswer | null> | null,
  });
  const show = useCallback(
    (change: Partial<WorkPage>) => {
      const next = { ...now.current.page, ...change };
      const counting = windowLeft(next);
      now.current.page = { ...next, counting };
      setPage(now.current.page);
      // Its window can no longer say that its save was refused.
      if (next.counting?.refusal && !counting)
        notify(next.counting.refusal, false, id, {
          at: next.counting.at,
          about: "count",
          late: next.counting.refusal,
        });
    },
    [notify, id],
  );
  const countKey = useRef(0);
  /** Uploads seen under way: this page's own, and any it found when it opened. */
  const uploads = useRef(
    new Map<string, { own: boolean; asked: boolean; at: number }>(),
  );
  const latestPhotos = useRef(photos);
  /** The close-out's press under way, through all its steps. */
  const closing = useRef<Act | null>(null);
  /** What the close-out heard from last, so what it says next is about. */
  const heard = useRef<Act | null>(null);
  /** Says what may name the job, so only once it is known to be theirs. */
  const tell = useCallback(
    (text: string, done?: boolean, recoveryAction?: string) => {
      const act = heard.current ?? { at: sentAt() };
      if (closing.current === act) closing.current = null;
      const { access, held } = now.current.page;
      if (access === "open" || held)
        notify(
          text,
          done,
          id,
          recoveryAction ? { ...act, recoveryAction } : act,
        );
    },
    [notify, sentAt, id],
  );
  const tellRecovery = useCallback(
    (text: string, actionId: string) => tell(text, false, actionId),
    [tell],
  );
  /** Puts the job out of sight, with its notice, while Hum is asked again. */
  const conceal = useCallback(() => {
    show({ access: "checking" });
    hide(id);
  }, [show, hide, id]);
  const send = useCallback((): Flight => {
    const flight = { refusals: now.current.refusals, met: [] };
    now.current.flights.add(flight);
    return flight;
  }, []);
  /** Tells the rest on their way of an answer. Stale: sent before a refusal. */
  const land = useCallback((flight: Flight, got: DetailAnswer) => {
    const { flights, refusals } = now.current;
    flights.delete(flight);
    const stale = flight.refusals !== refusals;
    if (got.ok)
      for (const other of flights) other.met.push({ value: got.value, stale });
    else if (accessDenied(got.error.error)) now.current.refusals += 1;
    return stale;
  }, []);
  /**
   * Joins an answer to the page, or opens the page with it, and says whether
   * Hum must be asked again. An answer that overlaps another can't change a
   * part no count covers: where they differ, that part is in doubt.
   */
  const join = useCallback(
    (
      value: WorkOrderDetail,
      { met }: Flight,
      readAfterPatch?: CloseOutValues,
    ): boolean => {
      const { page: was } = now.current;
      const rivals = met.filter((m) => !m.stale).map((m) => m.value);
      const unsure = rivals.flatMap((rival) => differs(rival, value));
      const sure = unsure.length === 0;
      const opens = was.access !== "open" || !was.value;
      const next = joined(was.value, value, sure || opens);
      // A save may have landed while this visit was still checking access.
      if (savedSince(now.current.saved, next.closeout))
        next.closeout = now.current.saved;
      now.current.saved = null;
      const doubt = sure
        ? []
        : [
            ...was.doubt,
            ...(opens || !was.value ? unsure : differs(was.value, value)),
          ];
      if (
        (next.work_order.status === "complete" ||
          next.work_order.status === "cancelled") &&
        (saves.completion() || was.value?.work_order.status === "in_progress")
      )
        focusComplete.current = true;
      setRecovery(saves.recover(next));
      show({
        access: "open",
        denied: false,
        held: true,
        value: next,
        doubt,
        readAfterPatch,
      });
      const landed = onStanding(
        id,
        next.media.flatMap((media) => (media.verified_at ? media.id : [])),
      );
      // One this page sent was said when its answer came.
      for (const photo of landed ?? []) {
        const upload = uploads.current.get(photo);
        if (!upload) continue;
        const told = { at: upload.at, about: `photo:${photo}` as const };
        // Its own failure too: the answer was lost.
        settled(id, told.about, told.at + 1);
        if (!upload.own)
          notify(guestCopy.photoAdded, true, undefined, {
            ...told,
            shows: true,
          });
      }
      reveal(id);
      return doubt.length > 0 || met.some((m) => ahead(m.value, next));
    },
    [show, saves, notify, settled, reveal, onStanding, id],
  );
  /**
   * Reads the work order, and answers with what the page now stands on, or
   * null. A refusal has no version. One that overlaps a good answer may be the
   * older or the newer, so the job goes out of sight and Hum is asked once
   * more. Each fresh read uses up a refusal or an answer that arrived while
   * the last one was out, so a run of them ends.
   */
  const load = useCallback(
    async (
      settles = false,
      mode?: "observeParts",
    ): Promise<DetailAnswer | null> => {
      /** Sent to find out whether the job may show. */
      const asking = now.current.page.access !== "open";
      const flight = send();
      const since = sentAt();
      const sent = latestPhotos.current.filter((photo) => photo.sent);
      // A first look may catch the saved parts before staff change them.
      // An unchanged list can also precede the commit. Keep its row origins.
      const readAfterPatch =
        mode === "observeParts" ? undefined : now.current.lastFailedPatch;
      const move = saves.completion();
      const got = await works.detail(id).catch(unanswered);
      if (settles) now.current.settling = null;
      const stale = land(flight, got);
      const { value, access } = now.current.page;
      const open = access === "open";
      const settle = () => {
        now.current.settling ??= load(true);
        return now.current.settling;
      };
      const askAgain = () => {
        conceal();
        return load();
      };
      if (got.ok) {
        // Access was lost since it was sent, so it shows nothing. It can only
        // say there is something newer to ask for.
        if (stale) {
          if (open && value && ahead(got.value, value)) void settle();
          return asking && !open ? askAgain() : null;
        }
        onRead(
          id,
          {
            status: got.value.work_order.status,
            running: guestRunning(
              got.value,
              personId,
              new Date().toISOString(),
            ),
            draft: got.value.closeout_draft?.state ?? null,
            confirmed: !!got.value.closeout?.confirmed_at,
          },
          since,
        );
        const again = join(got.value, flight, readAfterPatch);
        saves.checked(move);
        // Hum took these before it was asked. One it doesn't list is gone.
        const listed = got.value.media.map((media) => media.id);
        for (const { id, photo } of sent)
          if (photo && !listed.includes(photo.id)) dropPhoto(id);
        return again ? settle() : got;
      }
      if (accessDenied(got.error.error)) {
        if (open && flight.met.length > 0) return askAgain();
        if (!open && !asking) return null;
        setTyping(false);
        now.current.saved = null;
        saves.invalidate();
        retract(id);
        onStanding(id, null);
        show({ ...OPENING, access: "failed", denied: true });
      }
      // A reload that couldn't be made leaves the page, and what is typed on it.
      else if (asking && !open) show({ access: "failed", denied: false });
      else if (open && value) setRecovery(saves.recover(value));
      return got;
    },
    [
      saves,
      works,
      id,
      personId,
      show,
      conceal,
      retract,
      onStanding,
      onRead,
      sentAt,
      dropPhoto,
      send,
      land,
      join,
    ],
  );
  // An upload that ends well while this page is open is read back once.
  useLayoutEffect(() => {
    latestPhotos.current = photos;
    let ended = false;
    for (const photo of photos) {
      const seen = uploads.current.get(photo.id);
      if (photo.busy && !seen)
        uploads.current.set(photo.id, {
          own: false,
          asked: false,
          at: photo.at,
        });
      else if (photo.sent && seen && !seen.asked) {
        seen.asked = true;
        ended = true;
      }
    }
    if (ended) void load();
  }, [photos, load]);
  useLayoutEffect(() => {
    const mine: JobReader = {
      job: id,
      read: (saved) => {
        // A failed reread must not strand a reopened save or roll its answer back.
        const { access, value } = now.current.page;
        if (saved?.ok) {
          if (access !== "open" || !value)
            now.current.saved = saved.value.closeout;
          else {
            if (savedSince(saved.value.closeout, value.closeout))
              show({ value: { ...value, closeout: saved.value.closeout } });
            setRecovery(undefined);
          }
        } else if (saved && accessDenied(saved.error.error)) {
          now.current.refusals++;
          setRecovery(undefined);
          conceal();
        } else if (saved && access === "open" && value) {
          // The PATCH settled. Recover against the verified page now, then
          // let the normal read merge newer values or withdraw access.
          const failed = saves.recover(value);
          if (failed?.failure) now.current.lastFailedPatch = failed.expected;
          setRecovery(failed);
        }
        return load();
      },
    };
    reader.current = mine;
    return () => {
      if (reader.current === mine) reader.current = null;
    };
  }, [reader, id, load, show, conceal, saves]);
  /** A write's answer joins the page. A refused one asks Hum whether it may stay. */
  const answered = async (call: Promise<DetailAnswer>) => {
    const flight = send();
    const got = await call;
    const stale = land(flight, got);
    const { value, access } = now.current.page;
    if (access !== "open") return got;
    if (got.ok) {
      const ask = stale
        ? value !== null && ahead(got.value, value)
        : join(got.value, flight);
      if (ask) now.current.settling ??= load(true);
    } else if (got.error.error === "not_found") {
      conceal();
      void load();
    }
    return got;
  };
  /**
   * Says what the guest wanted of a press, so that they hear of a failure even
   * after they left, or once a notice of something newer is done.
   */
  const pressed = async (
    wanted: Wanted,
    act: Act,
    call: Promise<DetailAnswer>,
    lastStep = true,
  ): Promise<DetailAnswer> => {
    act.about = wanted;
    act.confirmed = !!now.current.page.value?.closeout?.confirmed_at;
    const press = begin(id, wanted, act);
    const got = await call;
    const text = got.ok ? null : lateText(wanted, got.error, !!act.partly);
    if (got.ok) act.partly = true;
    else act.refused = !isUnanswered(got.error);
    if (text && !got.ok) {
      const { access, held } = now.current.page;
      const unseen = access !== "open" ? held : got.error.error === "not_found";
      const inline = saidInline(wanted, got.error, editing);
      if (press.failed(text, inline, !!act.refused)) {
        act.late = text;
        if (unseen && inline) notify(text, false, id, { ...act, inline: true });
      }
    } else if (lastStep && (got.ok || alreadySo(wanted, got.error)))
      press.done();
    else press.end();
    return got;
  };
  /** A step of the close-out. The first one starts its press. */
  const step = async (
    run: (act: Act) => Promise<DetailAnswer>,
    alone = false,
  ) => {
    const act = (!alone && closing.current) || {
      at: sentAt(),
      about: "save",
    };
    if (!alone) closing.current = act;
    const got = await answered(run(act));
    heard.current = act;
    if (!got.ok && closing.current === act) closing.current = null;
    return got;
  };
  // A window left open over the job would keep Retry out of reach unseen. It
  // opens again, with what was typed, when the job comes back.
  const unseen = page.access !== "open";
  useLayoutEffect(() => {
    if (!unseen) return;
    for (const dialog of document.querySelectorAll<HTMLDialogElement>(
      ".guest-main dialog[open]",
    ))
      dialog.close();
  }, [unseen]);
  const loadSetting = useCallback(async () => {
    setSetting({ kind: "loading" });
    const got = await guests.closeOutSetting(id);
    setSetting(
      got.ok ? { kind: "loaded", setting: got.value } : { kind: "failed" },
    );
  }, [guests, id]);
  useEffect(() => {
    void load();
    void loadSetting();
  }, [load, loadSetting]);

  const back = (
    <button type="button" className="guest-link" onClick={onBack}>
      {guestCopy.back}
    </button>
  );
  const instead =
    page.access === "checking" ? (
      <p className="guest-panel is-plain guest-note" aria-busy="true">
        {guestCopy.loading}
      </p>
    ) : page.access === "failed" ? (
      <Retry
        denied={page.denied}
        offline={!online}
        onRetry={() => void load()}
      />
    ) : null;
  const value = page.value;
  if (!page.held || !value)
    return (
      <>
        {back}
        {instead}
      </>
    );

  const order = value.work_order;
  const sendingPhoto = photos.some((photo) => photo.busy);
  const failedPhoto = photos.find((photo) => photo.failed);
  const startHeld = guestStartHeld(value);
  const inDoubt = (part: string) => page.doubt.includes(part);
  const heldId = `${order.id}-held`;
  const assignedCount = value.assigned_bin_count;
  const { counting } = page;
  const countState =
    assignedCount &&
    {
      ready: guestCopy.countReady,
      review: guestCopy.countReview,
      recorded: partsCopy.binCount.recorded,
      rejected: guestCopy.countRejected,
    }[assignedCount.state];
  const openCount = async () => {
    const at = sentAt();
    setOpeningCount(true);
    try {
      const got = await load();
      if (!got) return;
      if (!got.ok) {
        notify(
          got.error.error === "no_connection"
            ? guestCopy.reconnect
            : guestCopy.refused,
          false,
          undefined,
          { at, about: "openCount" },
        );
        return;
      }
      settled(id, "openCount", at);
      const count = countToMake(now.current.page);
      if (count)
        show({
          counting: {
            key: ++countKey.current,
            count,
            sending: false,
            at,
            refusal: null,
          },
        });
    } finally {
      setOpeningCount(false);
    }
  };
  const closeCount = () => {
    show({ counting: null });
    if (online) void load();
  };
  /** Lets a count window send only while its count can be made, and hears how it went. */
  const countSend = (key: number) => ({
    begin: () => {
      const { page } = now.current;
      if (page.counting?.key !== key || !windowMayAct(page)) return false;
      show({ counting: { ...page.counting, sending: true, at: sentAt() } });
      return true;
    },
    end: (refusal: string | null) => {
      const { counting } = now.current.page;
      if (counting?.key === key)
        show({ counting: { ...counting, sending: false, refusal } });
    },
  });
  const nowIso = new Date().toISOString();
  const act = async (action: GuestAction) => {
    if (!online || busy) return;
    setBusy(true);
    const act: Act = { at: sentAt() };
    const got = await answered(
      action.kind === "move"
        ? pressed("work", act, works.move(order.id, action.move))
        : pressed(
            action.entry,
            act,
            works.logTime(order.id, { kind: action.entry }),
          ),
    );
    setBusy(false);
    if (got.ok) return;
    const held = got.error.error === "work_order_waiting_approval";
    notify(
      held
        ? guestCopy.startHeld
        : got.error.error === "no_connection"
          ? guestCopy.reconnect
          : guestCopy.refused,
      false,
      undefined,
      act,
    );
    if (held) void load();
  };
  const sendPhoto = async (start: () => Sending | undefined) => {
    if (!online || busy || sendingPhoto) return;
    setBusy(true);
    const at = sentAt();
    const sending = start();
    if (sending)
      uploads.current.set(sending.id, { own: true, asked: false, at });
    const outcome = await sending?.outcome;
    setBusy(false);
    if (!sending || !outcome) return;
    notify(
      {
        sent: guestCopy.photoAdded,
        unreachable: guestCopy.reconnect,
        no_access: guestCopy.refused,
        unreadable: guestCopy.photoUnreadable,
        too_large: guestCopy.photoTooLarge,
        refused: guestCopy.refused,
      }[outcome],
      outcome === "sent",
      undefined,
      { at, about: `photo:${sending.id}`, shows: outcome === "sent" },
    );
    // Told while the job is open: a photo that can't be used ends here.
    if (["unreadable", "too_large", "refused"].includes(outcome))
      dropPhoto(sending.id);
    if (outcome !== "unreadable" && outcome !== "sent") void load();
  };
  const label = (action: GuestAction) =>
    action.kind === "timer"
      ? action.entry === "start"
        ? guestCopy.startTimer
        : guestCopy.stopTimer
      : guestCopy.start;

  const shared = {
    detail: value,
    setting,
    siteName: site.name,
    siteCode: site.code,
    timeZone: site.time_zone,
    nowIso,
    viewer: { id: personId, name: session.person.name },
    people: [],
    timeRows: closeOutTimeRows({
      detail: value,
      viewerId: personId,
      downtime: null,
      timeZone: site.time_zone,
      nowIso,
    }),
    online,
    works: {
      // Part names typed on other work stay with the site's staff (#176).
      partSuggestions: async () => ({
        ok: true as const,
        value: [] as string[],
      }),
      editCloseOut: (
        id: string,
        changes: CloseOutChanges,
        seen?: CloseOutValues,
        submitted?: CloseOutValues | CloseOutValues[],
      ) =>
        step((act) => {
          const call = works
            .editCloseOut(id, changes, seen, submitted)
            .catch(unanswered)
            .then((answer) => {
              now.current.lastFailedPatch =
                !answer.ok && isUnanswered(answer.error)
                  ? act.expected
                  : undefined;
              return answer;
            });
          if (order.status === "in_progress")
            void saves.track(
              value.closeout,
              changes,
              call,
              !act.wanted,
              act.origins ?? [],
              seen,
              act.expected,
              act.prior,
            );
          return act.wanted ? pressed(act.wanted, act, call, false) : call;
        }),
      confirmCloseOut: (id: string, command: CloseOutCommand) =>
        step((act) => {
          const call = works.confirmCloseOut(id, command);
          return command.kind === "confirm_draft"
            ? pressed("draft", act, call)
            : command.kind === "dismiss_draft"
              ? pressed("dismiss", act, call)
              : act.wanted === "complete"
                ? // It goes on to its move.
                  pressed("complete", act, call, false)
                : pressed("confirm", act, call);
        }),
      // The close-out moves the job only to Complete.
      move: (id: string, move: WorkOrderMove) =>
        step((act) =>
          pressed(
            "complete",
            act,
            saves.move(act.expected, () =>
              works.move(id, move).catch(unanswered),
            ),
          ),
        ),
      // The one press that can be under way beside another.
      retryDraft: (id: string) =>
        step((act) => pressed("retry", act, works.retryDraft(id)), true),
    },
    notify: tell,
    onRefused: (mode?: "observeParts") => void load(false, mode),
    checklist: null,
    mayBuildChecklists: false,
  };
  const afterSave = () => {
    setTyping(false);
    void load();
  };
  const editing =
    order.status === "in_progress" || (order.status === "complete" && typing);
  const closeOut = editing ? (
    <CloseOutEditor
      key={`${order.id}-${cancels}`}
      {...shared}
      memory={order.status === "in_progress" ? saves : undefined}
      readAfterPatch={page.readAfterPatch}
      onRecoveryNotice={tellRecovery}
      onCheck={async () => {
        const got = await load();
        const current = now.current.page;
        return got?.ok && current.access === "open" ? current.value : null;
      }}
      recovery={recovery?.failure ? recovery : undefined}
      pendingSave={completion ?? recovery?.pending}
      finalMove={
        completion?.state === "pending"
          ? "pending"
          : completion
            ? "check"
            : undefined
      }
      canSubmit={() =>
        saves.canSubmit() &&
        now.current.page.access === "open" &&
        now.current.page.value?.work_order.status === order.status
      }
      guest
      saveForLater={order.status === "in_progress"}
      mayDecideDraft
      checklistReady
      onCancel={() => {
        saves.forget();
        setRecovery(undefined);
        setTyping(false);
        setCancels((count) => count + 1);
      }}
      onCompleted={afterSave}
      onPress={(press, origins, expected, form, prior) => {
        saves.begin(
          form,
          press === "complete" ? { values: expected, origins } : undefined,
        );
        setRecovery(undefined);
        closing.current = {
          origins,
          expected,
          prior,
          at: sentAt(),
          about: "save",
          wanted:
            press === "save"
              ? null
              : press === "confirm_draft"
                ? "draft"
                : order.status === "complete"
                  ? "confirm"
                  : "complete",
        };
      }}
      onChecklistBlocked={() => undefined}
      onRetryLists={() => void loadSetting()}
      onReconnect={() => {
        void loadSetting();
        void load();
      }}
    />
  ) : order.status === "complete" &&
    (value.closeout !== null ||
      value.late_closeout.length > 0 ||
      draftOpen(value)) ? (
    <CloseOutSummary
      key={`${order.id}-${cancels}`}
      {...shared}
      draftRole="edit"
      mayConfirmOwn
      mayKeepFollowUp={false}
      candidates={[]}
      onPanel={() => undefined}
      onTypeInstead={() => setTyping(true)}
    />
  ) : null;

  return (
    <>
      {back}
      {instead}
      <Activity mode={instead ? "hidden" : "visible"}>
        <header className="guest-work-head">
          <p className="guest-row-meta">
            {order.code ? (
              <span className="hum-tag-id">{order.code}</span>
            ) : null}
            <span>{site.name}</span>
            <WordsBy by={order.title_by} />
          </p>
          <h1 className="guest-title">{order.title}</h1>
          <StatusPill status={order.status} />
        </header>
        {order.status === "complete" || order.status === "cancelled" ? (
          <p
            className="guest-note"
            role="status"
            tabIndex={-1}
            ref={completeStatus}
          >
            {order.status === "complete"
              ? guestCopy.waiting
              : t("web.guestChoice.cancelled")}
          </p>
        ) : null}
        {value.guest_rejections?.length ? (
          <details className="wo-note is-redline">
            <summary className="guest-group-title">
              <Icon id="alert" size={16} />
              {conflictsCopy.needsReview}
            </summary>
            <ul>
              {value.guest_rejections.map(({ id, reason }) => (
                <li key={id}>{reason}</li>
              ))}
            </ul>
          </details>
        ) : null}
        {order.description ? (
          <p className="guest-body">
            {order.description} <WordsBy by={order.request_raised_by} />
          </p>
        ) : null}
        <dl className="nq-facts">
          <div>
            <dt>{t("web.estimatedCost.label")}</dt>
            <dd>{estimatedCostFact(order, site.currency)}</dd>
          </div>
        </dl>

        {assignedCount ? (
          <section
            className="guest-panel"
            aria-labelledby={`${order.id}-assigned-count`}
          >
            <h2 id={`${order.id}-assigned-count`} className="guest-group-title">
              {guestCopy.assignedBinCount}
            </h2>
            <p className="guest-body">
              {assignedCount.part_name} · {assignedCount.storeroom_name} ·{" "}
              {assignedCount.bin_name}
            </p>
            <p className="guest-note">{countState}</p>
            {countToMake(page) ? (
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                disabled={!online || openingCount}
                onClick={() => void openCount()}
              >
                {partsCopy.binCount.action}
              </button>
            ) : null}
          </section>
        ) : null}

        <section className="guest-panel" aria-labelledby={`${order.id}-time`}>
          <h2 id={`${order.id}-time`} className="guest-group-title">
            {guestCopy.timeWorked}
          </h2>
          <p className="guest-body">
            {guestCopy.yourTime(guestMinutes(value, personId, nowIso))}
          </p>
          {startHeld ? (
            <p id={heldId} className="guest-note">
              {guestCopy.startHeld}
            </p>
          ) : null}
          <div className="guest-actions">
            {guestActions(value, personId, nowIso).map((action) => (
              <button
                key={label(action)}
                type="button"
                className={
                  editing
                    ? "hum-btn hum-btn--secondary"
                    : "hum-btn hum-btn--primary"
                }
                disabled={
                  !online ||
                  busy ||
                  startHeld ||
                  (order.status === "scheduled" && inDoubt("approval"))
                }
                aria-describedby={startHeld ? heldId : undefined}
                onClick={() => void act(action)}
              >
                {label(action)}
              </button>
            ))}
          </div>
        </section>

        <SimilarFixes
          key={recordedProblem(value.closeout)}
          api={works}
          workOrderId={order.id}
          siteId={site.id}
          scope={similarScopeOf(order, undefined)}
          timeZone={site.time_zone}
          online={online}
          onOpen={onFollow}
        />

        <GuestCommentActivity
          record={order.id}
          personId={personId}
          name={session.person.name}
          label={order.code ?? creditedWords(order.title, order.title_by)}
          zone={site.time_zone}
          online={online}
        />

        <UploadCard detail={value} />
        <section className="guest-panel" aria-label={guestCopy.photos}>
          {value.media.length === 0 ? (
            <>
              <h2 className="guest-group-title">{guestCopy.photos}</h2>
              {photos.some((photo) => photo.sent) ? null : (
                <p className="guest-note">{guestCopy.noPhotos}</p>
              )}
            </>
          ) : (
            <Attachments
              detail={value}
              viewer={{ roles: [], personId, timeZone: site.time_zone }}
              onDelete={() => undefined}
              onMarkMissing={() => undefined}
            />
          )}
          {order.status !== "closed" && order.status !== "cancelled" ? (
            <>
              <input
                ref={photoInput}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) void sendPhoto(() => addPhoto(site.id, id, file));
                }}
              />
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                disabled={!online || busy || sendingPhoto}
                onClick={() => {
                  if (failedPhoto)
                    void sendPhoto(() => retryPhoto(failedPhoto.id));
                  else photoInput.current?.click();
                }}
              >
                {failedPhoto ? guestCopy.retryPhoto : guestCopy.addPhoto}
              </button>
            </>
          ) : null}
        </section>

        {closeOut}
        {!online ? <OfflineNote body={statesCopy.connectGuestWork} /> : null}
      </Activity>
      {counting ? (
        <KeptWindow
          key={counting.key}
          mode={windowMayAct(page) ? "visible" : "hidden"}
        >
          <BinCountDialog
            siteId={site.id}
            siteName={site.name}
            part={counting.count.part_name}
            bin={{ ...counting.count, id: counting.count.bin_id }}
            balanceVersion={counting.count.balance_version}
            assignmentId={counting.count.id}
            online={online}
            send={countSend(counting.key)}
            onClose={closeCount}
            onSaved={() => {
              settled(id, "count", counting.at);
              closeCount();
            }}
            onSignedOut={closeCount}
          />
        </KeptWindow>
      ) : null}
    </>
  );
}

function Account({
  session,
  onSignOut,
}: {
  session: GuestSession;
  onSignOut: () => void;
}) {
  return (
    <>
      <h1 className="guest-title">{guestCopy.account}</h1>
      <div className="guest-panel is-plain">
        <p className="guest-body">
          <span className="guest-row-title">{session.person.name}</span>{" "}
          <Badge>{guestCopy.badge}</Badge>
        </p>
        <p className="guest-body">
          {guestCopy.site(currentSite(session).name)}
        </p>
        <p className="guest-body">
          {guestCopy.endsOn(dayWithYear(session.guest.ends_on))}
        </p>
        <p className="guest-body">{guestCopy.boundary}</p>
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={onSignOut}
        >
          {guestCopy.signOut}
        </button>
      </div>
    </>
  );
}
