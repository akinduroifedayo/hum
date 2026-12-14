import { t } from "@hum/i18n/web";
import {
  criticalityLevel,
  mainPhotoPath,
  type Session,
  type SiteRequest,
  siteClock,
  siteDayTime,
  type WorkOrder,
  workOrderStatusLabels,
} from "@hum/session";
import {
  createContext,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { Badge } from "@/badge.tsx";
import {
  type CrumbFirst,
  type RequestArrival,
  replayAssets,
  type SourceRef,
  sourceCrumb,
} from "../activity-return.ts";
import { landRequest } from "../activity-return-dom.ts";
import { requestMarkOf } from "../agent-grants-model.ts";
import type { AssetsApi } from "../assets-api.ts";
import {
  RecordActivity,
  type RecordActivityState,
  useRecordActivity,
} from "../audit/RecordActivity.tsx";
import { AssetPicture } from "../locations/AssetPicture.tsx";
import { useModalDialog } from "../modal-dialog.ts";
import type {
  NotificationsApi,
  NotificationView,
} from "../notifications-api.ts";
import { requestViewCopy as words } from "../request-view-copy.ts";
import {
  carryOver,
  crewsWith,
  crumbLabel,
  decidedLine,
  emailLine,
  emailOpenState,
  headNote,
  mentionTarget,
  photoCaption,
  placeLine,
  plannersHere,
  requestCard,
  requestHelper,
  requestRoute,
  requestViewState,
  sourceLine,
  stillFailingLine,
  subjectName,
} from "../request-view-model.ts";
import { requestsCopy } from "../requests-copy.ts";
import { Icon } from "../shell/Icon.tsx";
import { LoadFailed, LongWaitLoader } from "../shell/States.tsx";
import { useLoadingPhase } from "../shell/useLoadingPhase.ts";
import { type Layout, copy as shellCopy } from "../shell-model.ts";
import type { TriageApi } from "../triage-api.ts";
import { triageCopy } from "../triage-copy.ts";
import { ago, historyOn, openWorkOn, placeName } from "../triage-model.ts";
import { StoppedSignal } from "../work-orders/AssetDowntime.tsx";
import type { WorkAsset, WorkPlace } from "../work-orders/WorkOrderDialogs.tsx";
import {
  mediaContentPath,
  type SiteWorkOrdersView,
  type WorkOrdersApi,
} from "../work-orders-api.ts";
import { codeOf } from "../work-orders-model.ts";
import { RequestStatePill } from "./StatePill.tsx";
import { useTriage } from "./useTriage.ts";

/**
 * The read-only request page (DESIGN.md "Read-only request view (#706)"): a
 * site reader who doesn't triage reads a request and its internal thread.
 * It has no tray, no triage action and no primary button. The rules live in
 * `request-view-model.ts`.
 */

/** What the page opens: a request at the open site, or an email's notification still to look up. */
export type RequestViewOpen =
  | { kind: "request"; requestId: string; commentId: string | null }
  | { kind: "email"; notificationId: string };

export interface RequestViewPageProps {
  session: Session;
  personId: string;
  open: RequestViewOpen;
  notificationsApi?: NotificationsApi;
  /** An email's notification came back: the shell opens it as its row would. */
  onResolved: (row: NotificationView) => void;
  triage: TriageApi;
  workOrders: WorkOrdersApi;
  siteId: string;
  timeZone: string;
  online: boolean;
  layout: Layout;
  /** Below 768px and at 200% text: one column, Activity as a section. */
  narrow: boolean;
  assets: readonly WorkAsset[];
  assetTypes: ReadonlyMap<string, { drawing: string | null }>;
  places: readonly WorkPlace[];
  /** The crumb's `Notifications`: the full list. */
  onNotifications: () => void;
  /**
   * Opened from a work order or an asset (#764): the crumb's first word is
   * its code or name, in place of `Notifications`, and goes `Back`.
   */
  source?: string;
  /**
   * Opened from work order or asset Activity (#768): focus lands on the
   * heading, or where the reader left this request on a repeat visit.
   */
  arrival?: RequestArrival;
  /**
   * Opened again by Back or Forward (#768): the source by id, with no name.
   * The crumb names it only from what is read again (`sourceCrumb`).
   */
  replay?: SourceRef;
  /** A replay's own read of its asset source (#768), as Shell's rows were read before it. */
  readAsset: AssetsApi["detail"];
  /** S5's `Back`: the page the request was opened from. */
  onBack: () => void;
  onOpenMySite: () => void;
  onOpenOrder: (id: string) => void;
  /** An outside agent's proposal on the request (#575): the closed line once decided by hand. */
  proposals?: (request: SiteRequest, place: string) => ReactNode;
}

export function RequestViewPage(props: RequestViewPageProps) {
  const { open, session, source, replay } = props;
  if (open.kind === "email")
    return <EmailOpen {...props} notificationId={open.notificationId} />;
  // The site check on open: every link checks again, email links included.
  if (requestRoute(session, false) === "refused")
    return (
      <RequestRefused onBack={props.onBack} onOpenMySite={props.onOpenMySite} />
    );
  return (
    <RequestView
      {...props}
      {...(replay || source ? { onNotifications: props.onBack } : {})}
      requestId={open.requestId}
      commentId={open.commentId}
    />
  );
}

/** The crumb's first item: the source when a work order or an asset opened the view (#764). */
const CrumbSource = createContext<CrumbFirst>({ kind: "notifications" });

/**
 * S5, Foundation rule 3: #146's privacy refusal word for word and a plain
 * `Back`, which is the first focus stop. It names no site, asset, place or
 * request, so a link can't be probed.
 */
export function RequestRefused({
  onBack,
  onOpenMySite,
}: {
  onBack: () => void;
  onOpenMySite: () => void;
}) {
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => back.current?.focus(), []);
  return (
    <div className="rv-page rv-refused">
      <div className="rv-refused-body">
        <button
          ref={back}
          type="button"
          className="rv-crumb rv-back"
          onClick={onBack}
        >
          {words.back}
        </button>
        <section className="req-guard" aria-labelledby="rv-refused-title">
          <span className="req-guard-tile" aria-hidden="true">
            <Icon id="ban" size={24} />
          </span>
          <h1 id="rv-refused-title" className="req-guard-title">
            {requestsCopy.noAccessTitle}
          </h1>
          <p className="hum-type-body">{requestsCopy.noAccessBody}</p>
          {/* The page has no primary button, so #146's one button is secondary here. */}
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={onOpenMySite}
          >
            {requestsCopy.openMySite}
          </button>
        </section>
      </div>
    </div>
  );
}

/**
 * An email's link: its notification is looked up first. One that points to
 * nothing or that the person may not read is S5; no connection is S3's
 * nothing-loaded state, which tries again on reconnect; anything else is S2,
 * whose `Try again` repeats the whole open.
 */
function EmailOpen({
  notificationsApi,
  notificationId,
  onResolved,
  online,
  narrow,
  session,
  onNotifications,
  onBack,
  onOpenMySite,
  layout,
}: RequestViewPageProps & { notificationId: string }) {
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState<{
    state: "refused" | "offline" | "failed";
    count: number;
  } | null>(null);
  const resolved = useRef(onResolved);
  resolved.current = onResolved;
  useEffect(() => {
    void attempt;
    if (!notificationsApi) {
      setFailed({ state: "refused", count: 1 });
      return;
    }
    let live = true;
    void notificationsApi.get(notificationId).then((result) => {
      if (!live) return;
      if (result.ok) resolved.current(result.value);
      else
        setFailed((was) => ({
          state: emailOpenState(result.error),
          count: (was?.count ?? 0) + 1,
        }));
    });
    return () => {
      live = false;
    };
  }, [notificationsApi, notificationId, attempt]);

  if (failed?.state === "refused")
    return <RequestRefused onBack={onBack} onOpenMySite={onOpenMySite} />;
  return (
    <Sheet
      crumb={failed ? words.request : null}
      note={headNote(session)}
      onNotifications={onNotifications}
      focusCrumb
      rail={failed || layout !== "wide" ? null : <RailSkeleton />}
    >
      {failed ? (
        <LoadFailed
          level={1}
          title={words.failedTitle}
          body={online ? words.failedBody : words.connect}
          offline={!online}
          onRetry={() => setAttempt((n) => n + 1)}
          detail={<StillFailing failures={failed.count} narrow={narrow} />}
        />
      ) : (
        <SheetSkeleton />
      )}
    </Sheet>
  );
}

function StillFailing({
  failures,
  narrow,
}: {
  failures: number;
  narrow: boolean;
}) {
  const line = stillFailingLine(failures, narrow);
  return line ? <p className="at-help">{line}</p> : null;
}

/** The sheet's frame: the crumb, the head note, the body and, at ≥1280, the rail. */
function Sheet({
  crumb,
  note,
  onNotifications,
  focusCrumb,
  crumbRef,
  headAction,
  rail,
  children,
}: {
  /** The crumb after `Notifications /`; null is S1's skeleton bar. */
  crumb: string | null;
  note: string;
  onNotifications: () => void;
  /** Focus starts on the back link, except when landing on a mention. */
  focusCrumb: boolean;
  crumbRef?: RefObject<HTMLButtonElement | null>;
  headAction?: ReactNode;
  rail?: ReactNode;
  children: ReactNode;
}) {
  const own = useRef<HTMLButtonElement>(null);
  const ref = crumbRef ?? own;
  const first = useContext(CrumbSource);
  const source =
    first.kind === "name"
      ? first.name
      : first.kind === "back"
        ? words.back
        : null;
  const focusFirst = useRef(focusCrumb);
  useEffect(() => {
    if (focusFirst.current) ref.current?.focus();
  }, [ref]);
  return (
    <div className="rv-page">
      <main className="rv-sheet">
        <header className="sheet-head wo-head rv-head">
          <nav aria-label={shellCopy.breadcrumb}>
            <ol className="sheet-crumbs rv-crumbs">
              <li>
                {first.kind === "bar" ? (
                  <CrumbSkeleton />
                ) : (
                  <button
                    ref={ref}
                    type="button"
                    className="rv-crumb"
                    onClick={onNotifications}
                  >
                    {source ?? words.notifications}
                  </button>
                )}
              </li>
              <li aria-current="page">
                {crumb === null ? <CrumbSkeleton /> : crumb}
              </li>
            </ol>
          </nav>
          <div className="rv-head-end">
            <p className="rv-note">
              <Icon id="eye" size={14} />
              {note}
            </p>
            {headAction}
          </div>
        </header>
        <div className="wo-body rv-body">{children}</div>
      </main>
      {rail ? (
        <aside className="shell-rail rv-rail" aria-label={triageCopy.railLabel}>
          {rail}
        </aside>
      ) : null}
    </div>
  );
}

function CrumbSkeleton() {
  const phase = useLoadingPhase();
  return phase !== "frame" ? (
    <span className="hum-skeleton rv-skel-crumb" aria-hidden="true" />
  ) : null;
}

/** S1: static bars for the head, title, meta and a photo tile; no picture placeholder. */
function SheetSkeleton() {
  const phase = useLoadingPhase();
  return (
    <div className="state-loading wo-page" role="status" aria-busy="true">
      <h1 className="sr-only">{words.loading}</h1>
      {phase !== "frame" ? (
        <>
          <span className="hum-skeleton wo-skel-meta" aria-hidden="true" />
          <span className="hum-skeleton wo-skel-title" aria-hidden="true" />
          <span className="hum-skeleton wo-skel-meta" aria-hidden="true" />
          <span className="hum-skeleton rv-skel-photo" aria-hidden="true" />
        </>
      ) : null}
      {phase === "long-wait" ? <LongWaitLoader /> : null}
    </div>
  );
}

function RailSkeleton() {
  const phase = useLoadingPhase();
  if (phase === "frame") return null;
  return (
    <div className="rv-rail-skeleton" aria-hidden="true">
      <span className="hum-skeleton wo-skel-meta" />
      <span className="hum-skeleton wo-skel-block" />
      <span className="hum-skeleton wo-skel-block" />
    </div>
  );
}

type OrdersState =
  | { kind: "loading" }
  | { kind: "loaded"; view: SiteWorkOrdersView }
  | { kind: "failed"; view: SiteWorkOrdersView | null };

function RequestView({
  session,
  personId,
  requestId,
  commentId,
  triage,
  workOrders,
  siteId,
  timeZone,
  online,
  layout,
  narrow,
  assets,
  assetTypes,
  places,
  onNotifications,
  arrival,
  source,
  replay,
  readAsset,
  onBack,
  onOpenMySite,
  onOpenOrder,
  proposals,
}: RequestViewPageProps & { requestId: string; commentId: string | null }) {
  const [stopped, setStopped] = useState(false);
  const { list, reload } = useTriage({
    api: triage,
    siteId,
    online,
    active: !stopped,
  });
  const [failures, setFailures] = useState(0);
  useEffect(() => {
    if (list.kind === "failed") setFailures((n) => n + 1);
    else if (list.kind === "loaded") setFailures(0);
  }, [list]);
  const view = requestViewState({
    list:
      list.kind === "loading" || list.requests === null || list.at === null
        ? null
        : { requests: list.requests, at: list.at },
    failure: list.kind === "failed" ? list.failure : null,
    online,
    requestId,
  });
  const refused = view.kind === "refused";
  useEffect(() => {
    if (refused) setStopped(true);
  }, [refused]);

  // The composer's draft outlives S2: the request it belongs to stays mounted,
  // out of sight, and the S2 body says the draft is kept.
  const [draft, setDraft] = useState(false);
  const kept =
    view.kind === "shown"
      ? { request: view.request, at: view.at, stale: view.stale }
      : view.kind === "failed" && view.kept
        ? { ...view.kept, stale: false }
        : null;
  const shown = kept?.request ?? null;
  const [orders, setOrders] = useState<OrdersState>({ kind: "loading" });
  const decision = shown ? `${shown.state}:${shown.work_order_id ?? ""}` : null;
  useEffect(() => {
    if (decision === null) return;
    let live = true;
    void workOrders.list(siteId).then((result) => {
      if (!live) return;
      setOrders((was) =>
        result.ok
          ? { kind: "loaded", view: result.value }
          : { kind: "failed", view: was.kind === "loading" ? null : was.view },
      );
    });
    return () => {
      live = false;
    };
  }, [workOrders, siteId, decision, online]);

  // A replay reads its asset source again: Shell's rows outlive the Back or
  // Forward, so they could name it before access is checked (#768).
  const [freshAsset, setFreshAsset] = useState<WorkAsset | null>();
  useEffect(() => {
    if (replay?.table !== "asset") return;
    let live = true;
    void online;
    void readAsset(replay.recordId).then((result) => {
      if (live) setFreshAsset(result.ok ? result.value : null);
    });
    return () => {
      live = false;
    };
  }, [readAsset, replay?.table, replay?.recordId, online]);
  const replayed = useMemo(
    () => replayAssets(assets, replay, freshAsset),
    [assets, replay, freshAsset],
  );
  const assetById = useMemo(
    () => new Map(replayed.rows.map((a) => [a.id, a])),
    [replayed.rows],
  );
  const placeById = useMemo(
    () => new Map(places.map((p) => [p.id, p])),
    [places],
  );
  // A replay names its source only from what this view has read (#768).
  const named = (): string | null | undefined => {
    if (replay === undefined) return undefined;
    if (replay.table === "asset") return replayed.name;
    if (orders.kind === "loading") return undefined;
    const order = orders.view?.work_orders.find(
      (w) => w.id === replay.recordId,
    );
    return order ? codeOf(order) : null;
  };
  const first = sourceCrumb({
    live: source ?? null,
    replay: replay !== undefined,
    shown: kept !== null,
    loading: view.kind === "loading",
    fresh: named(),
  });
  const crumbRef = useRef<HTMLButtonElement>(null);
  const note = headNote(session);
  // Opened from Activity (#768): S1's `Loading request`, then the request's
  // own heading or its place on a repeat visit. S2 and S3 keep the crumb,
  // S5 its `Back`.
  const phase = !arrival
    ? null
    : view.kind === "loading"
      ? "loading"
      : view.kind === "shown"
        ? "shown"
        : null;
  useEffect(() => {
    if (!arrival || phase === null) return;
    return landRequest(arrival, phase === "shown");
  }, [arrival, phase]);

  if (refused)
    return <RequestRefused onBack={onBack} onOpenMySite={onOpenMySite} />;
  if (view.kind === "loading")
    return (
      <CrumbSource.Provider value={first}>
        <Sheet
          crumb={null}
          note={note}
          onNotifications={onNotifications}
          focusCrumb={!commentId && !arrival}
          crumbRef={crumbRef}
          rail={layout === "wide" ? <RailSkeleton /> : null}
        >
          <SheetSkeleton />
        </Sheet>
      </CrumbSource.Provider>
    );
  const errorSheet =
    view.kind === "offline" || view.kind === "failed" ? (
      <Sheet
        crumb={words.request}
        note={note}
        onNotifications={onNotifications}
        focusCrumb
        crumbRef={kept ? undefined : crumbRef}
      >
        <LoadFailed
          level={1}
          title={words.failedTitle}
          body={view.kind === "offline" ? words.connect : words.failedBody}
          offline={view.kind === "offline"}
          onRetry={reload}
          detail={
            <>
              {draft && kept ? <p>{words.draftKept}</p> : null}
              <StillFailing failures={failures} narrow={narrow} />
            </>
          }
        />
      </Sheet>
    ) : null;
  if (!kept)
    return (
      <CrumbSource.Provider value={first}>{errorSheet}</CrumbSource.Provider>
    );
  const shownRequest = (
    <ShownRequest
      key={kept.request.id}
      request={kept.request}
      at={kept.at}
      stale={kept.stale}
      onDraft={setDraft}
      orders={orders}
      session={session}
      personId={personId}
      commentId={commentId}
      focusCrumb={!commentId && !arrival}
      timeZone={timeZone}
      online={online}
      layout={layout}
      narrow={narrow}
      assetById={assetById}
      placeById={placeById}
      assetTypes={assetTypes}
      crumbRef={crumbRef}
      onNotifications={onNotifications}
      onOpenOrder={onOpenOrder}
      proposals={proposals?.(
        kept.request,
        placeName(kept.request, assetById, placeById),
      )}
    />
  );
  // One tree either way, so the request (and its draft) never remounts.
  return (
    <CrumbSource.Provider value={first}>
      {errorSheet}
      <div
        hidden={errorSheet !== null}
        className={errorSheet ? undefined : "rv-kept"}
      >
        {shownRequest}
      </div>
    </CrumbSource.Provider>
  );
}

function ShownRequest({
  request,
  at,
  stale,
  onDraft,
  orders,
  session,
  personId,
  commentId,
  focusCrumb,
  timeZone,
  online,
  layout,
  narrow,
  assetById,
  placeById,
  assetTypes,
  crumbRef,
  onNotifications,
  onOpenOrder,
  proposals,
}: {
  request: SiteRequest;
  at: string;
  stale: boolean;
  /** Whether words are typed, so S2 can say the draft is kept. */
  onDraft: (typed: boolean) => void;
  orders: OrdersState;
  session: Session;
  personId: string;
  commentId: string | null;
  /** Focus starts on the crumb: not for a mention or an open from Activity (#768). */
  focusCrumb: boolean;
  timeZone: string;
  online: boolean;
  layout: Layout;
  narrow: boolean;
  assetById: ReadonlyMap<string, WorkAsset>;
  placeById: ReadonlyMap<string, WorkPlace>;
  assetTypes: ReadonlyMap<string, { drawing: string | null }>;
  crumbRef: RefObject<HTMLButtonElement | null>;
  onNotifications: () => void;
  onOpenOrder: (id: string) => void;
  proposals?: ReactNode;
}) {
  const where = narrow ? "section" : layout === "wide" ? "rail" : "sheet";
  const subject = subjectName(request, assetById, placeById);
  const activity = useRecordActivity("request", request.id, subject);
  const [tab, setTab] = useState<"detail" | "activity">("activity");
  const [sideOpen, setSideOpen] = useState(false);
  const [draft, setDraftHere] = useState(false);
  const setDraft = useCallback(
    (typed: boolean) => {
      setDraftHere(typed);
      onDraft(typed);
    },
    [onDraft],
  );
  const [landing, setLanding] = useState<{
    id: string;
    tinted: boolean;
  } | null>(null);
  const [heard, setHeard] = useState("");
  const activityButton = useRef<HTMLButtonElement>(null);
  const sideId = useId();

  const workOrders =
    orders.kind === "loading" ? [] : (orders.view?.work_orders ?? []);
  const people = orders.kind === "loading" ? [] : (orders.view?.people ?? []);
  const crewIds = useMemo(
    () =>
      crewsWith(
        orders.kind === "loading" ? [] : (orders.view?.crews ?? []),
        personId,
      ),
    [orders, personId],
  );

  // Landing on a mention: once the thread and the reader's crews are known,
  // the thread opens on `All` at the comment, tinted, with focus on it.
  const decided = useRef(false);
  const thread = activity?.thread ?? null;
  const threadReady = thread?.rows != null;
  const setKind = activity?.setKind;
  useEffect(() => {
    if (
      decided.current ||
      !commentId ||
      !threadReady ||
      !thread ||
      orders.kind === "loading"
    )
      return;
    decided.current = true;
    const target = mentionTarget(thread.comments, commentId, personId, crewIds);
    if (!target) {
      crumbRef.current?.focus();
      return;
    }
    setKind?.(null);
    setTab("activity");
    if (where === "sheet") setSideOpen(true);
    setLanding({ id: target.id, tinted: true });
    setHeard(words.mentionLanded(target.author.name));
  }, [
    commentId,
    threadReady,
    thread,
    orders.kind,
    personId,
    crewIds,
    setKind,
    where,
    crumbRef,
  ]);
  // A mention whose thread can't load opens at the top, focus on the back link.
  const threadMissing =
    commentId !== null &&
    (thread === null || (thread.rows === null && thread.failed));
  useEffect(() => {
    if (threadMissing && !decided.current) {
      decided.current = true;
      crumbRef.current?.focus();
    }
  }, [threadMissing, crumbRef]);

  const landedId = landing?.id ?? null;
  useEffect(() => {
    if (!landedId) return;
    const frame = requestAnimationFrame(() => {
      const row = document.getElementById(`comment-${landedId}`);
      if (!row) return;
      const still = window.matchMedia(
        "(prefers-reduced-motion: reduce)",
      ).matches;
      row.scrollIntoView({
        block: "center",
        behavior: still ? "auto" : "smooth",
      });
      row.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [landedId]);
  // The tint stays until the person scrolls or 10 s pass. The landing's own
  // scroll doesn't count: scroll events count only once it has settled.
  const tinted = landing?.tinted ?? false;
  useEffect(() => {
    if (!tinted) return;
    const clear = () =>
      setLanding((was) => (was ? { ...was, tinted: false } : was));
    let settled = false;
    const settle = setTimeout(() => {
      settled = true;
    }, 1_000);
    const timer = setTimeout(clear, 10_000);
    const onScroll = () => {
      if (settled) clear();
    };
    window.addEventListener("wheel", clear, { passive: true });
    window.addEventListener("touchmove", clear, { passive: true });
    document.addEventListener("scroll", onScroll, {
      capture: true,
      passive: true,
    });
    return () => {
      clearTimeout(settle);
      clearTimeout(timer);
      window.removeEventListener("wheel", clear);
      window.removeEventListener("touchmove", clear);
      document.removeEventListener("scroll", onScroll, { capture: true });
    };
  }, [tinted]);

  const card = requestCard(request, workOrders, assetById, placeById);
  const code = card.kind === "went" && card.order ? card.code : null;
  const helper = requestHelper(request, code, subject);
  const total = activity?.total ?? null;
  const activityLabel =
    total === null
      ? t("web.comments.activity")
      : `${t("web.comments.activity")} · ${total}`;
  const closeSide = () => {
    setSideOpen(false);
    requestAnimationFrame(() => activityButton.current?.focus());
  };

  const activityBody = activity ? (
    <RecordActivity
      activity={activity}
      helper={helper}
      landing={landing}
      onDraftChange={setDraft}
    />
  ) : null;
  const details = (
    <RequestDetails
      request={request}
      orders={workOrders}
      asset={request.asset_id ? assetById.get(request.asset_id) : undefined}
      place={placeLine(request.location_id, placeById)}
      timeZone={timeZone}
      onOpenOrder={onOpenOrder}
    />
  );

  return (
    <Sheet
      crumb={crumbLabel(request, assetById, placeById, timeZone)}
      note={headNote(session)}
      onNotifications={onNotifications}
      focusCrumb={focusCrumb}
      crumbRef={crumbRef}
      headAction={
        where === "sheet" && activity ? (
          <button
            ref={activityButton}
            type="button"
            className="hum-btn hum-btn--secondary"
            aria-expanded={sideOpen}
            aria-controls={sideOpen ? sideId : undefined}
            onClick={() => setSideOpen(true)}
          >
            {activityLabel}
          </button>
        ) : null
      }
      rail={
        where === "rail" ? (
          <RailTabs
            activity={activity}
            tab={tab}
            onTab={setTab}
            label={activityLabel}
          >
            {tab === "activity" && activityBody ? activityBody : details}
          </RailTabs>
        ) : null
      }
    >
      <p className="sr-only" aria-live="polite">
        {heard}
      </p>
      {stale ? (
        <div className="auth-note tone-neutral state-offline rv-offline">
          <Icon id="wifi-off" size={16} />
          <div role="status">
            <p>{words.offlineShowing(siteClock(at, timeZone))}</p>
            {draft ? <p>{words.offlineDraft}</p> : null}
          </div>
        </div>
      ) : null}
      <RequestSheet
        request={request}
        card={card}
        stale={stale}
        at={at}
        orders={workOrders}
        planners={orders.kind === "loading" ? null : plannersHere(people)}
        hasComments={(thread?.comments.length ?? 0) > 0}
        asset={request.asset_id ? assetById.get(request.asset_id) : undefined}
        assetTypes={assetTypes}
        placeById={placeById}
        assetById={assetById}
        timeZone={timeZone}
        narrow={narrow}
        onOpenOrder={onOpenOrder}
        proposals={proposals}
      />
      {where === "section" && activityBody ? (
        <section className="rv-activity" aria-labelledby={`${sideId}-title`}>
          <h2 id={`${sideId}-title`} className="hum-type-title-section">
            {activityLabel}
          </h2>
          {activityBody}
        </section>
      ) : null}
      {where === "sheet" && sideOpen && activityBody ? (
        <ActivitySheet id={sideId} label={activityLabel} onClose={closeSide}>
          {activityBody}
        </ActivitySheet>
      ) : null}
    </Sheet>
  );
}

/** The ≥1280 rail: `Details | Activity · N`, Activity first. */
function RailTabs({
  activity,
  tab,
  onTab,
  label,
  children,
}: {
  activity: RecordActivityState | null;
  tab: "detail" | "activity";
  onTab: (tab: "detail" | "activity") => void;
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="wo-rail-inner">
      {activity ? (
        <div className="comment-mode rail-head">
          <button
            type="button"
            aria-pressed={tab === "detail"}
            onClick={() => onTab("detail")}
          >
            {t("web.comments.details")}
          </button>
          <button
            type="button"
            aria-pressed={tab === "activity"}
            onClick={() => onTab("activity")}
          >
            {label}
          </button>
        </div>
      ) : null}
      <div className="rail-body">{children}</div>
    </div>
  );
}

/** 768–1279: the rail as a side sheet from `Activity · N`, the composer at its foot. */
function ActivitySheet({
  id,
  label,
  onClose,
  children,
}: {
  id: string;
  label: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useModalDialog(ref);
  return (
    <dialog
      ref={ref}
      id={id}
      className="rv-side"
      aria-labelledby={`${id}-side-title`}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="rv-side-head">
        <h2 id={`${id}-side-title`} className="hum-type-title-section">
          {label}
        </h2>
        <button
          type="button"
          className="hum-btn hum-btn--ghost rv-side-close"
          aria-label={words.closeActivity}
          onClick={onClose}
        >
          <Icon id="close" size={16} />
        </button>
      </div>
      <div className="rv-side-body">{children}</div>
    </dialog>
  );
}

function OrderLinks({
  rows,
  onOpenOrder,
}: {
  rows: readonly WorkOrder[];
  onOpenOrder: (id: string) => void;
}) {
  if (rows.length === 0)
    return <span className="rv-muted">{words.noOtherOpenWork}</span>;
  return (
    <ul className="triage-rail-list">
      {rows.map((w) => (
        <li key={w.id}>
          <button
            type="button"
            className="wo-link"
            onClick={() => onOpenOrder(w.id)}
          >
            {`${codeOf(w)} · ${w.title}`}
          </button>
        </li>
      ))}
    </ul>
  );
}

function RequestSheet({
  request,
  card,
  stale,
  at,
  orders,
  planners,
  hasComments,
  asset,
  assetTypes,
  assetById,
  placeById,
  timeZone,
  narrow,
  onOpenOrder,
  proposals,
}: {
  request: SiteRequest;
  card: ReturnType<typeof requestCard>;
  stale: boolean;
  at: string;
  orders: readonly WorkOrder[];
  /** Null until the site's people are known. */
  planners: string[] | null;
  hasComments: boolean;
  asset: WorkAsset | undefined;
  assetTypes: ReadonlyMap<string, { drawing: string | null }>;
  assetById: ReadonlyMap<string, WorkAsset>;
  placeById: ReadonlyMap<string, WorkPlace>;
  timeZone: string;
  narrow: boolean;
  onOpenOrder: (id: string) => void;
  proposals?: ReactNode;
}) {
  const now = new Date();
  const agentMark = requestMarkOf(request, now, timeZone);
  const stateLine = stale
    ? triageCopy.lastUpdated(siteClock(at, timeZone))
    : (decidedLine(request, orders, timeZone) ??
      triageCopy.waitingSince(
        siteDayTime(request.created_at, timeZone),
        ago(request.created_at, now),
      ));
  const caption = photoCaption(request.photos, narrow);
  const level = asset ? criticalityLevel(asset.criticality) : null;
  const carried = carryOver(request.photos, hasComments);
  const email = emailLine(request.email_updates);
  return (
    <article className="wo-page rv-request">
      <div className="wo-title-block">
        <p className="wo-meta">
          <RequestStatePill
            state={request.state}
            label={triageCopy.states[request.state]}
          />
        </p>
        <h1 className="hum-type-title-page rv-title">{request.description}</h1>
        <p className="hum-type-meta at-help">
          {sourceLine(request, assetById, placeById)}
        </p>
        <p className="hum-type-meta at-help">{stateLine}</p>
        {agentMark ? (
          <p className="wo-plan-sub ap-provenance">
            {agentMark.text}
            {agentMark.time ? (
              <span className="agent-mono">{agentMark.time}</span>
            ) : null}
          </p>
        ) : null}
      </div>
      {asset ? (
        <div className="triage-title-row rv-asset">
          <AssetPicture
            src={
              asset.main_photo
                ? mainPhotoPath(asset.id, asset.main_photo)
                : null
            }
            name={asset.name}
            type={assetTypes.get(asset.asset_type_id ?? "") ?? null}
            slot="work"
          />
          <p className="triage-asset-meta rv-asset-meta">
            <span className="rv-asset-name">{asset.name}</span>
            {asset.code ? (
              <span className="hum-tag-id">{asset.code}</span>
            ) : null}
            <span>{placeLine(asset.location_id, placeById)}</span>
            {level ? (
              <span className="hum-tag-id">
                {t("web.requests.TriagePage.RequestAssetMeta", { level })}
              </span>
            ) : (
              <Badge color="amber">
                {t("web.requests.TriagePage.RequestAssetMeta.2")}
              </Badge>
            )}
            {asset.downtime?.restarted_at === null ? <StoppedSignal /> : null}
          </p>
        </div>
      ) : (
        <p className="triage-asset-meta">
          {placeLine(request.location_id, placeById)}
        </p>
      )}
      {email ? <p className="hum-type-meta at-help">{email}</p> : null}
      {proposals}
      {request.photos.length > 0 ? (
        <div className="rv-photos">
          <ul className="wo-photos">
            {request.photos.map((photo, i) => (
              <li key={photo.id} className="wo-photo">
                {photo.verified_at ? (
                  <a
                    className="wo-photo-tile"
                    href={mediaContentPath(photo.id)}
                    target="_blank"
                    rel="noopener"
                    aria-label={triageCopy.openPhoto(i + 1)}
                  >
                    <img
                      src={mediaContentPath(photo.id)}
                      alt={triageCopy.photo(i + 1)}
                      loading="lazy"
                    />
                  </a>
                ) : (
                  <span className="wo-photo-tile is-waiting">
                    <Icon id="clock" size={16} />
                    <span className="sr-only">{triageCopy.photoWaiting}</span>
                  </span>
                )}
              </li>
            ))}
          </ul>
          {caption ? <p className="at-help">{caption}</p> : null}
        </div>
      ) : null}
      {card.kind === "rejected" ? (
        <section className="rv-card" aria-labelledby="rv-card-title">
          <h2 id="rv-card-title" className="hum-type-title-section">
            {triageCopy.reasonLabel}
          </h2>
          <p className="wo-problem-text">{card.reason}</p>
        </section>
      ) : card.kind === "stands" ? (
        <section className="rv-card" aria-labelledby="rv-card-title">
          <h2 id="rv-card-title" className="hum-type-title-section">
            {words.whereItStands}
          </h2>
          <dl className="rv-card-rows">
            <div>
              <dt>{words.nextStep}</dt>
              <dd>
                {words.nextStepBody}
                {planners && planners.length > 0
                  ? ` ${words.plannersHere(planners.join(", "))}`
                  : null}
              </dd>
            </div>
            <div>
              <dt>{words.openWorkOn(card.place)}</dt>
              <dd>
                <OrderLinks rows={card.open} onOpenOrder={onOpenOrder} />
              </dd>
            </div>
          </dl>
        </section>
      ) : (
        <section className="rv-card" aria-labelledby="rv-card-title">
          <h2 id="rv-card-title" className="hum-type-title-section">
            {words.whereItWent}
          </h2>
          <dl className="rv-card-rows">
            <div>
              <dt>{words.workOrder}</dt>
              <dd className="rv-went">
                <span>
                  {card.order
                    ? `${card.code} · ${card.order.title}`
                    : card.code}
                </span>
                {card.order ? (
                  <button
                    type="button"
                    className="hum-btn hum-btn--secondary"
                    onClick={() => card.order && onOpenOrder(card.order.id)}
                  >
                    {words.openOrder(card.code)}
                  </button>
                ) : null}
              </dd>
            </div>
            {carried ? <p className="rv-carried">{carried}</p> : null}
            <div>
              <dt>{words.alsoOpenOn(card.place)}</dt>
              <dd>
                <OrderLinks rows={card.also} onOpenOrder={onOpenOrder} />
              </dd>
            </div>
          </dl>
        </section>
      )}
    </article>
  );
}

/** The rail's Details: the asset or place, its open work and its history. */
function RequestDetails({
  request,
  orders,
  asset,
  place,
  timeZone,
  onOpenOrder,
}: {
  request: SiteRequest;
  orders: readonly WorkOrder[];
  asset: WorkAsset | undefined;
  place: string;
  timeZone: string;
  onOpenOrder: (id: string) => void;
}) {
  const now = new Date();
  const list = (rows: readonly WorkOrder[]) =>
    rows.length === 0 ? (
      triageCopy.railNone
    ) : (
      <ul className="triage-rail-list">
        {rows.map((w) => (
          <li key={w.id} className="triage-rail-item">
            <button
              type="button"
              className="wo-link"
              onClick={() => onOpenOrder(w.id)}
            >
              {`${codeOf(w)} · ${w.title}`}
            </button>
            <span className="at-help">{`${workOrderStatusLabels[w.status]} · ${siteDayTime(w.created_at, timeZone)}`}</span>
          </li>
        ))}
      </ul>
    );
  return (
    <dl className="asset-rail-items">
      {asset ? (
        <div>
          <dt>{triageCopy.railAsset}</dt>
          <dd>{asset.name}</dd>
        </div>
      ) : null}
      <div>
        <dt>{triageCopy.railPlace}</dt>
        <dd>{place}</dd>
      </div>
      {asset ? (
        <>
          <div>
            <dt>{triageCopy.railOpenWork}</dt>
            <dd>{list(openWorkOn(orders, request.asset_id))}</dd>
          </div>
          <div>
            <dt>{triageCopy.railHistory}</dt>
            <dd>{list(historyOn(orders, request.asset_id, now))}</dd>
          </div>
        </>
      ) : null}
    </dl>
  );
}
