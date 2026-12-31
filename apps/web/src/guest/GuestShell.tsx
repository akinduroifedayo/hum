import { t } from "@hum/i18n/web";
import {
  type AssignedBinCount,
  type CloseOutChanges,
  type CloseOutCommand,
  creditedWords,
  currentSite,
  dayWithYear,
  type GuestWorkRow,
  recordedProblem,
  type Session,
  type WorkOrderDetail,
  type WorkOrderMove,
} from "@hum/session";
import {
  Activity,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Badge } from "@/badge.tsx";
import { draftOpen } from "../close-out-draft-model.ts";
import { closeOutTimeRows, savedSince } from "../close-out-model.ts";
import { GuestCommentActivity } from "../comments/Thread.tsx";
import { conflictsCopy } from "../conflicts-copy.ts";
import type { GuestsApi } from "../guest-api.ts";
import { guestCopy } from "../guest-copy.ts";
import {
  type GuestAction,
  guestActions,
  guestMinutes,
  guestStartHeld,
  guestToday,
} from "../guest-model.ts";
import { emailLink } from "../links.ts";
import { BinCountDialog } from "../parts/BinCountDialog.tsx";
import { partsCopy } from "../parts-copy.ts";
import { WordsBy } from "../people/WordsBy.tsx";
import { LeaveDialog } from "../priority/PrioritySettingsPage.tsx";
import { preparePhoto } from "../requests/photo.ts";
import { RequestRefused } from "../requests/RequestViewPage.tsx";
import type { DraftPhoto } from "../requests-model.ts";
import { GuestDock, type GuestPage } from "../shell/Dock.tsx";
import { Icon } from "../shell/Icon.tsx";
import { useLayout, useNav } from "../shell/Shell.tsx";
import { LoadFailed, OfflineNote } from "../shell/States.tsx";
import { StatusBar } from "../shell/StatusBar.tsx";
import { Toast, type ToastMessage } from "../shell/Toast.tsx";
import { ToastRegion } from "../shell/ToastRegion.tsx";
import { similarScopeOf } from "../similar-fixes-model.ts";
import { statesCopy } from "../states-copy.ts";
import { draftLeaveIntro, unsavedDraft } from "../unsaved-draft.ts";
import {
  CloseOutEditor,
  type CloseOutSettingState,
  CloseOutSummary,
} from "../work-orders/CloseOutSection.tsx";
import { SimilarFixes } from "../work-orders/SimilarFixes.tsx";
import { StatusPill } from "../work-orders/WorkOrderStatusPill.tsx";
import { Attachments, UploadCard } from "../work-orders/WorkOrdersPage.tsx";
import type { WorkOrdersApi } from "../work-orders-api.ts";
import { estimatedCostFact } from "../work-orders-model.ts";
import { useGuestOrder } from "./guest-order.ts";

type GuestSession = Session & { guest: { ends_on: string } };
/**
 * What the page may show. `held` keeps the job mounted out of sight, with what
 * is typed on it, while Hum is asked again whether it is still theirs.
 */
interface WorkPage {
  access: "checking" | "open" | "failed";
  held: boolean;
  value: WorkOrderDetail | null;
}
const OPENING: WorkPage = { access: "checking", held: false, value: null };
type Load<T> =
  | { kind: "loading" }
  | { kind: "failed" }
  | { kind: "ready"; value: T };

/**
 * The newest of each part of two answers. Hum's own counts say which is newer,
 * and each only goes up: a move or an edit, a close-out save, and a timer
 * entry. One read can hold a newer order and an older timer than another.
 */
const newest = (was: WorkOrderDetail | null, now: WorkOrderDetail) => {
  if (!was) return now;
  const moved = was.work_order.version - now.work_order.version;
  const saved = savedSince(was.closeout, now.closeout);
  const timed = was.time.length > now.time.length;
  return {
    ...(moved > 0 || (moved === 0 && (saved || timed)) ? was : now),
    closeout: saved ? was.closeout : now.closeout,
    time: timed ? was.time : now.time,
  };
};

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
  );
  const [pendingPhotos, setPendingPhotos] = useState(
    new Map<string, DraftPhoto>(),
  );
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastId = useRef(0);
  const layout = useLayout();
  const nav = useNav();
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine);
  const notify = useCallback((text: string, done?: boolean) => {
    toastId.current += 1;
    setToast({ id: toastId.current, text, ...(done ? { done } : {}) });
  }, []);
  const labels = { today: guestCopy.today, account: guestCopy.account };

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
            <Work
              key={open}
              id={open}
              pendingPhoto={pendingPhotos.get(open)}
              onPendingPhoto={(id, photo) => {
                setPendingPhotos((previous) => {
                  const next = new Map(previous);
                  if (photo) next.set(id, photo);
                  else next.delete(id);
                  return next;
                });
              }}
              session={session}
              personId={personId}
              guests={guests}
              works={works}
              online={online}
              notify={notify}
              onBack={() => setOpen(null)}
              onFollow={(id) => follow(open, id)}
            />
          ) : (
            <Today
              session={session}
              guests={guests}
              online={online}
              onOpen={setOpen}
            />
          )}
        </div>
      </main>
      {nav === "bar" ? null : statusBar}
      {leaving ? (
        <LeaveDialog
          intro={draftLeaveIntro(unsavedDraft() ?? "close-out")}
          onStay={leaving.stay}
          onLeave={leaving.go}
        />
      ) : null}
      <ToastRegion />
      <Toast message={toast} onDone={() => setToast(null)} />
    </div>
  );
}

function Retry({
  offline,
  onRetry,
}: {
  offline: boolean;
  onRetry: () => void;
}) {
  return (
    <LoadFailed
      title={guestCopy.loadFailedTitle}
      body={offline ? statesCopy.connectGuestWork : statesCopy.serverBody}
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
  onOpen,
}: {
  session: GuestSession;
  guests: GuestsApi;
  online: boolean;
  onOpen: (id: string) => void;
}) {
  const [rows, setRows] = useState<Load<GuestWorkRow[]>>({ kind: "loading" });
  const load = useCallback(async () => {
    setRows({ kind: "loading" });
    const got = await guests.work();
    setRows(
      got.ok
        ? { kind: "ready", value: got.value.work_orders }
        : { kind: "failed" },
    );
  }, [guests]);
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
  id,
  pendingPhoto,
  onPendingPhoto,
  session,
  personId,
  guests,
  works,
  online,
  notify,
  onBack,
  onFollow,
}: {
  id: string;
  pendingPhoto?: DraftPhoto;
  onPendingPhoto: (id: string, photo?: DraftPhoto) => void;
  session: GuestSession;
  personId: string;
  guests: GuestsApi;
  works: WorkOrdersApi;
  online: boolean;
  notify: (text: string, done?: boolean) => void;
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
  const [cancels, setCancels] = useState(0);
  const photoInput = useRef<HTMLInputElement>(null);
  const [countForm, setCountForm] = useState<AssignedBinCount | null>(null);
  const [openingCount, setOpeningCount] = useState(false);

  /**
   * The page as it stands now, and how many refusals and good answers have
   * arrived. Hum judges each request when it gets to it, so the order they
   * were sent in says nothing. Only a request sent after an answer arrived is
   * known to be judged after it.
   */
  const now = useRef({ page: OPENING, refusals: 0, answers: 0 });
  const show = useCallback((change: Partial<WorkPage>) => {
    now.current.page = { ...now.current.page, ...change };
    setPage(now.current.page);
  }, []);
  const take = useCallback(
    (value: WorkOrderDetail) => {
      if (now.current.page.access === "open") now.current.answers += 1;
      show({ value: newest(now.current.page.value, value) });
    },
    [show],
  );
  /**
   * Reads the work order, and answers with what the page now stands on, or
   * null. A refusal has no version. One that overlaps a good answer may be the
   * older or the newer, so the job goes out of sight and Hum is asked once
   * more. Each fresh read uses up a refusal, so a run of them ends.
   */
  const load = useCallback(async (): Promise<Awaited<
    ReturnType<WorkOrdersApi["detail"]>
  > | null> => {
    const { page: from, refusals, answers } = now.current;
    /** Sent to find out whether the job may show. */
    const asking = from.access !== "open";
    const askAgain = () => {
      show({ access: "checking" });
      return load();
    };
    const got = await works.detail(id);
    const open = now.current.page.access === "open";
    if (got.ok) {
      const current = now.current.refusals === refusals;
      take(got.value);
      if (open || (asking && current)) {
        now.current.answers += open ? 0 : 1;
        show({ access: "open", held: true });
        return current ? got : null;
      }
      return asking ? askAgain() : null;
    }
    if (got.error.error === "not_found") {
      now.current.refusals += 1;
      if (open && now.current.answers !== answers) return askAgain();
      if (!open && !asking) return null;
      setTyping(false);
      setCountForm(null);
      show({ access: "failed", held: false });
    }
    // A reload that couldn't be made leaves the page, and what is typed on it.
    else if (asking && !open) show({ access: "failed" });
    return got;
  }, [works, id, show, take]);
  /** A write's answer joins the page. A refused one asks Hum whether it may stay. */
  const answered = async (call: ReturnType<WorkOrdersApi["editCloseOut"]>) => {
    const got = await call;
    if (got.ok) take(got.value);
    else if (got.error.error === "not_found") {
      now.current.refusals += 1;
      if (now.current.page.access === "open") {
        show({ access: "checking" });
        void load();
      }
    }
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
      <Retry offline={!online} onRetry={() => void load()} />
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
  const startHeld = guestStartHeld(value);
  const heldId = `${order.id}-held`;
  const assignedCount = value.assigned_bin_count;
  const countState =
    assignedCount &&
    {
      ready: guestCopy.countReady,
      review: guestCopy.countReview,
      recorded: partsCopy.binCount.recorded,
      rejected: guestCopy.countRejected,
    }[assignedCount.state];
  const openCount = async () => {
    setOpeningCount(true);
    try {
      const got = await load();
      if (!got) return;
      if (!got.ok) {
        notify(
          got.error.error === "no_connection"
            ? guestCopy.reconnect
            : guestCopy.refused,
        );
        return;
      }
      const fresh = got.value.assigned_bin_count;
      if (fresh?.state === "ready") setCountForm(fresh);
    } finally {
      setOpeningCount(false);
    }
  };
  const closeCount = () => {
    setCountForm(null);
    if (online) void load();
  };
  const nowIso = new Date().toISOString();
  const act = async (action: GuestAction) => {
    if (!online || busy) return;
    setBusy(true);
    const got = await answered(
      action.kind === "move"
        ? works.move(order.id, action.move)
        : works.logTime(order.id, { kind: action.entry }),
    );
    setBusy(false);
    if (got.ok) return;
    if (got.error.error === "work_order_waiting_approval") {
      notify(guestCopy.startHeld);
      void load();
    } else
      notify(
        got.error.error === "no_connection"
          ? guestCopy.reconnect
          : guestCopy.refused,
      );
  };
  const uploadPhoto = async (photo: DraftPhoto) => {
    setBusy(true);
    onPendingPhoto(order.id, photo);
    const sent = await guests.addPhoto(site.id, order.id, photo);
    setBusy(false);
    if (sent.ok || sent.error.error === "refused") onPendingPhoto(order.id);
    if (sent.ok) notify(guestCopy.photoAdded, true);
    else
      notify(
        sent.error.error === "refused"
          ? sent.error.reason === "file_too_large"
            ? guestCopy.photoTooLarge
            : guestCopy.refused
          : guestCopy.reconnect,
      );
    void load();
  };
  const addPhoto = async (file: File) => {
    if (!online || busy) return;
    setBusy(true);
    const photo = await preparePhoto(file, crypto.randomUUID());
    if (photo) {
      await uploadPhoto(photo);
    } else {
      setBusy(false);
      notify(guestCopy.photoUnreadable);
    }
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
      editCloseOut: (id: string, changes: CloseOutChanges) =>
        answered(works.editCloseOut(id, changes)),
      confirmCloseOut: (id: string, command: CloseOutCommand) =>
        answered(works.confirmCloseOut(id, command)),
      move: (id: string, move: WorkOrderMove) => answered(works.move(id, move)),
      retryDraft: (id: string) => answered(works.retryDraft(id)),
    },
    notify,
    onRefused: () => void load(),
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
      saveForLater={order.status === "in_progress"}
      mayDecideDraft
      checklistReady
      onCancel={() => {
        setTyping(false);
        setCancels((count) => count + 1);
      }}
      onCompleted={afterSave}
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
        {order.status === "complete" ? (
          <p className="guest-note">{guestCopy.waiting}</p>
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
            {assignedCount.state === "ready" ? (
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                disabled={!online || openingCount}
                onClick={() => void openCount()}
              >
                {partsCopy.binCount.action}
              </button>
            ) : null}
            {countForm?.id === assignedCount.id ? (
              <BinCountDialog
                siteId={site.id}
                siteName={site.name}
                part={countForm.part_name}
                bin={{ ...countForm, id: countForm.bin_id }}
                balanceVersion={countForm.balance_version}
                assignmentId={countForm.id}
                online={online}
                onClose={closeCount}
                onSaved={closeCount}
                onSignedOut={closeCount}
              />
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
                disabled={!online || busy || startHeld}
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
              <p className="guest-note">{guestCopy.noPhotos}</p>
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
                  if (file) void addPhoto(file);
                }}
              />
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                disabled={!online || busy}
                onClick={() => {
                  if (pendingPhoto) void uploadPhoto(pendingPhoto);
                  else photoInput.current?.click();
                }}
              >
                {pendingPhoto ? guestCopy.retryPhoto : guestCopy.addPhoto}
              </button>
            </>
          ) : null}
        </section>

        {closeOut}
        {!online ? <OfflineNote body={statesCopy.connectGuestWork} /> : null}
      </Activity>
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
