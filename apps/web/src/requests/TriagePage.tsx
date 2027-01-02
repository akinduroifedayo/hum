import { t } from "@hum/i18n/web";
import {
  bySuggestedUrgency,
  decidedOn,
  nextRequest,
  type PrioritySetting,
  type RequestSuggestion,
  rejectStarters,
  type SiteRequest,
  siteClock,
  siteDayTime,
  siteStepTime,
  type TriageDecision,
  titleFromRequest,
  triageQueue,
  urgencies,
  urgencyLabels,
  urgencyLines,
  type WorkOrder,
  type WorkType,
  workOrderStatusLabels,
  workTypeLabels,
  workTypes,
} from "@hum/session";
import {
  createElement,
  type FormEvent,
  Fragment,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Checkbox } from "@/checkbox.tsx";
import { Radio, RadioGroup } from "@/radio.tsx";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { Select } from "@/select.tsx";
import { proposalsCopy } from "../agent-proposals-copy.ts";
import { Row } from "../asset-types/TypeDialogs.tsx";
import { useRecordActivity } from "../audit/RecordActivity.tsx";
import { WordsBy } from "../people/WordsBy.tsx";
import { requestViewCopy as viewWords } from "../request-view-copy.ts";
import {
  carryOver,
  emailLine,
  leftAddress,
  placeLine,
  requestCard,
  saysNothingSent,
  sourceLine,
  stateLine,
} from "../request-view-model.ts";
import { onChoice } from "../segments.ts";
import { Icon } from "../shell/Icon.tsx";
import { liftToast } from "../shell/lift-toast.ts";
import { LoadFailed, QuietLine, TryAgain } from "../shell/States.tsx";
import { useLoadingPhase } from "../shell/useLoadingPhase.ts";
import type { Layout } from "../shell-model.ts";
import type { TriageApi, TriageResult, TriageResultOf } from "../triage-api.ts";
import { triageCopy as words } from "../triage-copy.ts";
import {
  type ApproveDraft,
  age,
  approveErrors,
  decidedFirstText,
  decisionToast,
  failureReloads,
  failureText,
  keyAction,
  mergeTargets,
  type OpenedForm,
  openForm,
  openWorkOn,
  placeName,
  priorityLines,
  REASON_MAX,
  rejectError,
  searchRequests,
  suggestionWithdrawn,
  type TriageForm,
  type TriagePlace,
  withStarter,
} from "../triage-model.ts";
import {
  type ApprovalAsker,
  ApprovalAskLine,
  useApprovalAsk,
} from "../work-orders/ApprovalAsk.tsx";
import type { WorkAsset } from "../work-orders/WorkOrderDialogs.tsx";
import { codeOf } from "../work-orders-model.ts";
import { RaisedByRow } from "./RaisedBy.tsx";
import {
  RequestDetails,
  RequestOutcome,
  RequestRecord,
  RequestRowsSkeleton,
  RequestSide,
  RequestSideSkeleton,
  type RequestSideTab,
  RequestSkeleton,
} from "./RequestRecord.tsx";
import { RequestStatePill } from "./StatePill.tsx";
import { useSuggestions } from "./useSuggestions.ts";
import { useTriage } from "./useTriage.ts";

export type Board = "requests" | "work_orders" | "week";

/** The boards this person gets, with the open work orders counted when given. */
export function boardTabs({
  workOrders,
  showRequests,
}: {
  workOrders: number | null;
  showRequests: boolean;
}): { id: Board; label: string; count: number | null; spoken?: string }[] {
  const tabs: ReturnType<typeof boardTabs> = [
    { id: "work_orders", label: words.workOrders, count: workOrders },
    {
      id: "week",
      label: t("web.requests.TriagePage.BoardSwitch.label"),
      count: null,
      spoken: t("web.requests.TriagePage.BoardSwitch.aria-label"),
    },
  ];
  return showRequests
    ? [{ id: "requests", label: words.requests, count: null }, ...tabs]
    : tabs;
}

/** `Requests | Work orders | Week`, over the page each one opens. */
export function BoardSwitch({
  board,
  onBoard,
  ...counts
}: {
  board: Board;
  onBoard: (board: Board) => void;
} & Parameters<typeof boardTabs>[0]) {
  const row = useRef<HTMLDivElement>(null);
  const tabs = boardTabs(counts);
  const open = tabs.findIndex((tab) => tab.id === board);
  useLayoutEffect(() => {
    row.current?.children[open]?.scrollIntoView({
      block: "nearest",
      inline: "nearest",
    });
  }, [open]);
  return (
    <SegmentedControl
      ref={row}
      className="work-board-tabs"
      presentation="navigation"
      aria-label={words.switchLabel}
      selectedKeys={[board]}
      onSelectionChange={onChoice<Board>(onBoard)}
    >
      {tabs.map(({ id, label, count, spoken }) => {
        const shown = count?.toLocaleString("en-US");
        return (
          <SegmentedControlItem
            key={id}
            id={id}
            aria-label={spoken ?? (shown ? `${label} ${shown}` : label)}
          >
            {label}
            {shown ? <span className="work-board-count">{shown}</span> : null}
          </SegmentedControlItem>
        );
      })}
    </SegmentedControl>
  );
}

/** What a person wrote themselves, so it isn't lost when the choice can't be made. */
export function typedIn(
  decision: TriageDecision,
  request: SiteRequest,
): string | null {
  if (decision.kind === "reject") return decision.reason.trim();
  if (decision.kind !== "approve") return null;
  const title = decision.title.trim();
  return title === titleFromRequest(request.description) ? null : title;
}

type Panel = TriageForm | null;

export interface TriagePageProps {
  initialRequestId?: string | null;
  asker: ApprovalAsker;
  api: TriageApi;
  seesAddress?: boolean;
  siteId: string;
  siteName: string;
  timeZone: string;
  orders: readonly WorkOrder[];
  setting: PrioritySetting | null;
  assets: readonly WorkAsset[];
  assetTypes?: ReadonlyMap<string, { drawing: string | null }>;
  places: readonly TriagePlace[];
  online: boolean;
  layout: Layout;
  /** Below 768, where a photo is tapped, not clicked. */
  narrow: boolean;
  filterRef: RefObject<HTMLInputElement | null>;
  drawer: { open: boolean; onOpen: () => void; onClose: () => void };
  notify: (text: string, done?: boolean) => void;
  /** A decision made a work order, or touched one: reload the board's list. */
  onDecided: () => void;
  onOpenOrder: (id: string) => void;
  /** An outside agent's waiting proposals on the request (#575). */
  proposals?:
    | ((request: SiteRequest, place: string, refresh: () => void) => ReactNode)
    | undefined;
}

export function TriagePage({
  initialRequestId = null,
  asker,
  api,
  seesAddress = false,
  siteId,
  siteName,
  timeZone,
  orders,
  setting,
  assets,
  assetTypes,
  places,
  online,
  layout,
  narrow,
  filterRef,
  drawer,
  notify,
  onDecided,
  onOpenOrder,
  proposals,
}: TriagePageProps) {
  const compact = layout === "compact";
  const { list, reload, decide } = useTriage({
    api,
    siteId,
    online,
    active: true,
  });
  const requests = list.kind === "loading" ? null : list.requests;
  const readAddress = useMemo(() => {
    const email = api.email;
    return seesAddress && email ? (id: string) => email(siteId, id) : undefined;
  }, [api, seesAddress, siteId]);
  // A first load that failed has nothing to show but the error (DESIGN.md
  // "Empty, Loading, Error and Offline").
  const nothingLoaded = list.kind === "failed" && list.requests === null;
  const now = new Date();
  const queue = triageQueue(requests ?? [], now, timeZone);
  const { suggestions, doubt } = useSuggestions(
    api,
    siteId,
    queue.waiting,
    online,
    list,
  );
  const waiting = bySuggestedUrgency(queue.waiting, suggestions);
  const hasUrgency = waiting.some((r) => suggestions[r.id]?.urgency);
  const assetById = useMemo(
    () => new Map(assets.map((a) => [a.id, a])),
    [assets],
  );
  const placeById = useMemo(
    () => new Map(places.map((p) => [p.id, p])),
    [places],
  );

  const [query, setQuery] = useState("");
  const [likelyOnly, setLikelyOnly] = useState(false);
  const [selected, setSelected] = useState(initialRequestId);
  const [opened, setOpened] = useState<OpenedForm | null>(null);
  /** Someone else decided it first: what they chose, and what was typed here. */
  const [first, setFirst] = useState<{
    result: TriageResult;
    typed: string | null;
  } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  /** The last refusal of a value only Hum's suggestion filled in. */
  const [withdrawn, setWithdrawn] = useState<object | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  /** The request on screen, so a late answer can tell. Null once the page is gone. */
  const onScreen = useRef<string | null>(null);
  const searchRef = filterRef;
  const drawerId = useId();

  const activeOrders = new Map(
    orders
      .filter(
        (order) => order.status !== "closed" && order.status !== "cancelled",
      )
      .map((order) => [order.id, order]),
  );
  const likelyOrder = (id: string) =>
    activeOrders.get(suggestions[id]?.duplicate?.work_order_id ?? "");
  const likelyCount = waiting.filter((r) => likelyOrder(r.id)).length;
  const filtered =
    likelyOnly && likelyCount
      ? waiting.filter((r) => likelyOrder(r.id))
      : waiting;
  const shown = searchRequests(filtered, query, assetById, placeById);
  const request =
    (selected === null
      ? undefined
      : requests?.find((r) => r.id === selected)) ??
    (first || (initialRequestId !== null && selected === initialRequestId)
      ? undefined
      : shown[0]);
  const current = request ?? null;
  const currentId = current?.id ?? null;
  useLayoutEffect(() => {
    onScreen.current = currentId;
    return () => {
      onScreen.current = null;
    };
  }, [currentId]);
  // The form a choice was made in is gone after it, so focus goes on to the
  // next request, or to the page when none is left. The queue is in a closed
  // drawer when the page is narrow, and there the request itself takes it.
  const goOn = useRef(false);
  const sheet = useRef<HTMLElement>(null);
  const queueList = useRef<HTMLUListElement>(null);
  const firstNote = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!goOn.current) return;
    goOn.current = false;
    const row = compact
      ? null
      : queueList.current?.querySelector<HTMLElement>(
          `[data-request="${currentId}"]`,
        );
    (row ?? sheet.current)?.focus();
  }, [currentId, compact]);
  // Another request starts at its first words, not where the last one was.
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (currentId && body.current) body.current.scrollTop = 0;
  }, [currentId]);
  useEffect(() => {
    if (first) firstNote.current?.focus();
  }, [first]);
  const suggestion = current ? suggestions[current.id] : null;
  const pending = current?.state === "sent" && !first;
  const panel = openForm(opened, current);
  // An opened form comes into view with its heading in focus. Cancel or Esc
  // goes back to the button that opened it (`147`, Keyboard).
  const opener = useRef<Element | null>(null);
  const closed = useRef<TriageForm | null>(null);
  useEffect(() => {
    if (panel) {
      const form = sheet.current?.querySelector(".triage-panel");
      form?.querySelector("h2")?.focus({ preventScroll: true });
      form?.scrollIntoView({ block: "nearest" });
      return;
    }
    const form = closed.current;
    closed.current = null;
    if (!form) return;
    const from = opener.current;
    if (from instanceof HTMLButtonElement && from.isConnected) from.focus();
    else
      sheet.current
        ?.querySelector<HTMLElement>(`.triage-bar [data-form="${form}"]`)
        ?.focus();
  }, [panel]);

  // The send button is off while the answer is on its way, so a decision that
  // wasn't saved gives it focus back, beside the message.
  useEffect(() => {
    if (problem && document.activeElement === document.body)
      sheet.current
        ?.querySelector<HTMLElement>('.triage-panel [type="submit"]')
        ?.focus();
  }, [problem]);
  useEffect(() => {
    const form = sheet.current?.querySelector<HTMLElement>(".triage-panel");
    if (withdrawn && form && document.activeElement === document.body)
      toFirstProblem(form);
  }, [withdrawn]);

  useEffect(() => {
    if (selected === null && shown[0]) setSelected(shown[0].id);
  }, [selected, shown]);

  const choose = (id: string) => {
    setSelected(id);
    setOpened(null);
    setProblem(null);
    setFirst(null);
    if (compact) drawer.onClose();
  };

  const send = async (decision: TriageDecision, own: string | null) => {
    if (!current || sending.current || !online) return;
    sending.current = true;
    setBusy(true);
    setProblem(null);
    const following = nextRequest(waiting, current.id);
    const place = placeName(current, assetById, placeById);
    const result = await decide(
      current.id,
      decidedOn(decision, suggestion, own),
    );
    sending.current = false;
    setBusy(false);
    // The answer can come after the person opened another request or left the
    // page: what is on screen then stays theirs, and the toast names the
    // request it is about.
    const moved = onScreen.current !== current.id;
    if (result.ok) {
      notify(decisionToast(result.value, place), true);
      if (!moved) {
        goOn.current = true;
        setOpened(null);
        setSelected(following?.id ?? null);
      }
      onDecided();
      return;
    }
    if (moved)
      notify(
        result.error.error === "not_found"
          ? words.lateGone(place)
          : result.error.error === "role_refused"
            ? words.lateRoleChanged(place)
            : result.error.error === "no_connection"
              ? words.lateUnsure(place)
              : words.lateNotSaved(place),
      );
    else if (result.error.error === "request_decided") {
      setOpened(null);
      setFirst({
        result: result.error.current ?? {
          request: { ...current, decided_by_name: null },
          work_order: null,
        },
        typed: typedIn(decision, current),
      });
    } else if (suggestionWithdrawn(result.error)) {
      // Its field empties, and says what to pick.
      doubt();
      setWithdrawn(result.error);
    } else setProblem(failureText(result.error));
    if (failureReloads(result.error)) {
      reload();
      onDecided();
    }
  };

  const showPanel = (next: Panel) => {
    if (next === null) closed.current = panel;
    else if (panel === null) opener.current = document.activeElement;
    setOpened(next && current ? { form: next, request: current.id } : null);
    setProblem(null);
  };

  // Keys: J/K move, A/M/R open a decision, Esc closes it, `/` finds (`147`,
  // Keyboard).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (e.key === "Escape") {
        // A search with words in it clears them first.
        const clears =
          target instanceof HTMLInputElement &&
          target.type === "search" &&
          target.value !== "";
        const here =
          target === document.body || sheet.current?.contains(target);
        if (panel && here && !clears && !busy && !e.defaultPrevented)
          showPanel(null);
        return;
      }
      const typing =
        target !== null &&
        (target.isContentEditable ||
          ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
      const action = keyAction(
        e.key,
        typing,
        online,
        e.metaKey || e.ctrlKey || e.altKey,
      );
      if (!action) return;
      e.preventDefault();
      if (action === "search") {
        searchRef.current?.focus();
        return;
      }
      if (action === "next" || action === "previous") {
        const at = shown.findIndex((r) => r.id === current?.id);
        const to = shown[action === "next" ? at + 1 : at - 1];
        if (to) choose(to.id);
        return;
      }
      if (pending && action !== panel) showPanel(action);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  const tray = (
    <>
      <div className="tray-head">
        <h2 className="tray-title">
          <span className="hum-type-title-section">
            {words.requests}
            {requests === null ? (
              <span className="tray-count" aria-hidden="true">
                –
              </span>
            ) : (
              <span className="tray-count">{queue.waiting.length}</span>
            )}
          </span>
          {compact ? (
            <button
              type="button"
              className="hum-btn hum-btn--secondary tray-close"
              aria-label={words.closeQueue}
              onClick={drawer.onClose}
            >
              <Icon id="close" size={16} />
            </button>
          ) : null}
        </h2>
        <label className="tray-filter wo-search">
          <Icon id="search" size={14} />
          <span className="sr-only">{words.searchLabel}</span>
          <input
            ref={searchRef}
            type="search"
            className="hum-input"
            placeholder={words.search}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        {likelyCount ? (
          <fieldset className="triage-chips">
            <legend className="sr-only">{words.filtersLabel}</legend>
            <button
              type="button"
              className="triage-chip"
              aria-pressed={!likelyOnly}
              onClick={() => setLikelyOnly(false)}
            >
              {words.allFilter(waiting.length)}
            </button>
            <button
              type="button"
              className="triage-chip"
              aria-pressed={likelyOnly}
              onClick={() => setLikelyOnly(true)}
            >
              {words.likelyFilter(likelyCount)}
            </button>
          </fieldset>
        ) : null}
      </div>
      <ul
        ref={queueList}
        className="wo-queue"
        aria-label={words.queueLabel(siteName)}
      >
        {list.kind === "loading" ? (
          <AfterFrame>
            <RequestRowsSkeleton />
          </AfterFrame>
        ) : null}
        {(
          [
            [words.beforeToday, queue.before],
            [words.today, queue.today],
          ] as const
        ).map(([label, group]) => {
          const rows = shown.filter((r) => group.includes(r));
          if (rows.length === 0) return null;
          return (
            <li key={label}>
              <p className="triage-group">
                <span>
                  {label} <span className="row-quantity">{rows.length}</span>
                </span>
                <span>{words.oldest(age(rows[0]?.created_at ?? "", now))}</span>
              </p>
              <ul className="triage-group-rows">
                {rows.map((r) => (
                  <li key={r.id}>
                    <RequestCard
                      request={r}
                      suggestion={suggestions[r.id]}
                      duplicate={likelyOrder(r.id)?.code}
                      selected={r.id === current?.id}
                      place={
                        (r.asset_id ? assetById.get(r.asset_id)?.name : null) ??
                        placeById.get(r.location_id)?.name ??
                        "—"
                      }
                      openWork={openWorkOn(orders, r.asset_id)[0] ?? null}
                      time={(group === queue.today ? siteClock : siteStepTime)(
                        r.created_at,
                        timeZone,
                      )}
                      onOpen={() => choose(r.id)}
                    />
                  </li>
                ))}
              </ul>
            </li>
          );
        })}
        {shown.length === 0 && requests !== null ? (
          query.trim() ? (
            <li className="tray-empty" role="status">
              <p className="tray-empty-title">
                {words.noMatches(query.trim())}
              </p>
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                onClick={() => {
                  setQuery("");
                  searchRef.current?.focus();
                }}
              >
                {words.resetSearch}
              </button>
            </li>
          ) : (
            <li className="tray-empty-hint">{words.emptyTitle}</li>
          )
        ) : null}
      </ul>
      {requests === null ? null : (
        <p className="wo-queue-foot">
          {hasUrgency
            ? words.suggestedFooter(queue.waiting.length)
            : words.footer(queue.waiting.length)}
        </p>
      )}
    </>
  );

  const rail = current ? (
    <RequestRail
      key={`rail-${current.id}`}
      request={current}
      waiting={queue.waiting}
      orders={orders}
      asset={current.asset_id ? assetById.get(current.asset_id) : undefined}
      place={placeLine(current.location_id, placeById)}
      now={now}
      timeZone={timeZone}
      onOpenOrder={onOpenOrder}
      onOpenRequest={choose}
    />
  ) : list.kind === "loading" ? (
    <AfterFrame>
      <RequestSideSkeleton />
    </AfterFrame>
  ) : null;

  const showingRequest = list.kind !== "loading" && current !== null && !first;
  const problemNote = problem ? (
    <div className="wo-note is-redline" role="alert">
      <Icon id="alert" size={16} />
      <p>{problem}</p>
    </div>
  ) : null;
  const rejectAction = (
    <button
      type="button"
      className="hum-btn hum-btn--secondary"
      disabled={!online}
      aria-keyshortcuts="R"
      data-form="reject"
      onClick={() => showPanel("reject")}
    >
      <Icon id="close" size={16} />
      {words.reject}
    </button>
  );
  const mergeAction = (
    <button
      type="button"
      className="hum-btn hum-btn--secondary"
      disabled={!online}
      aria-keyshortcuts="M"
      data-form="merge"
      onClick={() => showPanel("merge")}
    >
      <Icon id="link" size={16} />
      {words.merge}
    </button>
  );

  return (
    <>
      {compact ? (
        <>
          <div
            className={`tray-scrim${drawer.open ? " is-open" : ""}`}
            aria-hidden="true"
            onClick={drawer.onClose}
          />
          <aside
            id={drawerId}
            className={`shell-tray wo-tray triage-tray is-drawer${drawer.open ? " is-open" : ""}`}
            role="dialog"
            aria-modal="true"
            aria-label={words.queueLabel(siteName)}
            inert={!drawer.open}
            onKeyDown={(e) => {
              if (e.key === "Escape") drawer.onClose();
            }}
          >
            {tray}
          </aside>
        </>
      ) : (
        <aside
          className="shell-tray wo-tray triage-tray"
          aria-label={words.queueLabel(siteName)}
        >
          {tray}
        </aside>
      )}
      <main ref={sheet} className="shell-sheet wo-sheet" tabIndex={-1}>
        {showingRequest ? null : <h1 className="sr-only">{words.requests}</h1>}
        {compact ? (
          <header className="sheet-head wo-head">
            <button
              type="button"
              className="hum-btn hum-btn--secondary sheet-tray-button"
              title={words.openQueue}
              aria-expanded={drawer.open}
              aria-controls={drawerId}
              onClick={drawer.onOpen}
            >
              <Icon id="doc" size={14} />
              {requests === null ? (
                <>
                  {words.requests} <span aria-hidden="true">–</span>
                </>
              ) : (
                words.queueButton(queue.waiting.length)
              )}
            </button>
          </header>
        ) : null}
        <div ref={body} className="wo-body triage-body">
          {!online && !nothingLoaded ? (
            <div className="wo-note" role="status">
              <Icon id="wifi-off" size={16} />
              <p>{words.noConnection}</p>
            </div>
          ) : null}
          {nothingLoaded ? (
            <LoadFailed
              title={words.loadFailedTitle}
              body={online ? words.loadFailedBody : words.loadOfflineBody}
              offline={!online}
              onRetry={reload}
            />
          ) : list.kind === "failed" && list.at ? (
            <div className="wo-note" role="alert">
              <Icon id="alert" size={16} />
              <div>
                <p className="wo-note-title">{words.loadFailedTitle}</p>
                <p>{words.lastUpdated(siteDayTime(list.at, timeZone))}</p>
              </div>
              {online ? <TryAgain onClick={reload} /> : null}
            </div>
          ) : null}
          {first ? (
            <div
              ref={firstNote}
              className="wo-note triage-first"
              role="status"
              tabIndex={-1}
            >
              <Icon id="history" size={16} />
              <div>
                <p className="wo-note-title">
                  {wholeCodes(decidedFirstText(first.result, timeZone))}
                </p>
                <p>{words.decidedNote}</p>
                {first.typed ? (
                  <dl className="triage-typed">
                    <dt>{words.youTyped}</dt>
                    <dd>{first.typed}</dd>
                  </dl>
                ) : null}
              </div>
              {queue.waiting.length > 0 ? (
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  onClick={() => {
                    goOn.current = true;
                    choose(
                      nextRequest(queue.waiting, first.result.request.id)?.id ??
                        queue.waiting[0]?.id ??
                        "",
                    );
                  }}
                >
                  {words.nextRequest}
                </button>
              ) : null}
            </div>
          ) : null}
          {panel ? null : problemNote}
          {list.kind === "loading" ? (
            <TriageLoading />
          ) : showingRequest ? (
            <RequestSheet
              key={current.id}
              asker={asker}
              request={current}
              suggestion={suggestion}
              related={waiting.find(
                (r) => r.id === suggestion?.related_request_id,
              )}
              onOpenOrder={onOpenOrder}
              asset={
                current.asset_id ? assetById.get(current.asset_id) : undefined
              }
              assetType={
                assetTypes?.get(
                  (current.asset_id
                    ? assetById.get(current.asset_id)?.asset_type_id
                    : null) ?? "",
                ) ?? null
              }
              place={placeLine(current.location_id, placeById)}
              source={sourceLine(current, assetById, placeById)}
              card={requestCard(current, orders, assetById, placeById)}
              narrow={narrow}
              readAddress={readAddress}
              problem={panel ? problemNote : null}
              placeShort={placeName(current, assetById, placeById)}
              proposals={proposals?.(
                current,
                placeName(current, assetById, placeById),
                () => {
                  reload();
                  onDecided();
                },
              )}
              orders={orders}
              setting={setting}
              panel={panel}
              online={online}
              busy={busy}
              now={now}
              timeZone={timeZone}
              onPanel={showPanel}
              onDecide={(d, own) => void send(d, own)}
            />
          ) : first || nothingLoaded ? null : (
            <QuietLine text={words.emptyTitle} />
          )}
          {compact ? rail : null}
        </div>
        {pending && panel === null ? (
          <div ref={liftToast} className="wo-bar triage-bar">
            <button
              type="button"
              className="hum-btn hum-btn--primary"
              disabled={!online}
              aria-keyshortcuts="A"
              data-form="approve"
              onClick={() => showPanel("approve")}
            >
              <Icon id="status-approved" size={16} />
              {words.approve}
            </button>
            <div className="wo-bar-row">
              {mergeAction}
              {rejectAction}
            </div>
          </div>
        ) : null}
      </main>
      {compact ? null : (
        <aside
          className="shell-rail wo-rail triage-rail"
          aria-label={words.railLabel}
        >
          {rail}
        </aside>
      )}
    </>
  );
}

/** Skeletons wait as long here as they do in the page beside them. */
function AfterFrame({ children }: { children: ReactNode }) {
  return useLoadingPhase() !== "frame" ? children : null;
}

function TriageLoading() {
  const phase = useLoadingPhase();
  return (
    <div className="state-loading wo-page" role="status" aria-busy="true">
      <span className="sr-only">{words.loading}</span>
      {phase !== "frame" ? <RequestSkeleton /> : null}
    </div>
  );
}

function RequestCard({
  request,
  suggestion,
  duplicate,
  selected,
  place,
  openWork,
  time,
  onOpen,
}: {
  request: SiteRequest;
  suggestion?: RequestSuggestion | null;
  duplicate?: string | null;
  selected: boolean;
  place: string;
  openWork: WorkOrder | null;
  /** The clock time, with the day before it when that isn't today. */
  time: string;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      className={`wo-card triage-card${selected ? " is-selected" : ""}`}
      aria-current={selected ? "true" : undefined}
      data-request={request.id}
      onClick={onOpen}
    >
      <span className="wo-card-line">
        <span className="triage-card-place">{place}</span>
        <span className="triage-card-time">{time}</span>
      </span>
      <span className="wo-card-title">{request.description}</span>
      {suggestion?.urgency || duplicate ? (
        <span className="triage-proposal-labels">
          {suggestion?.urgency ? (
            <span className="triage-ai">
              <Icon id="flag" size={14} />
              {t("web.requests.TriagePage.RequestCard", {
                urgencyLabels: urgencyLabels[suggestion.urgency.value],
              })}
            </span>
          ) : null}
          {duplicate ? (
            <span className="triage-ai">
              <Icon id="link" size={14} />
              {words.likelyDuplicate(duplicate)}
            </span>
          ) : null}
        </span>
      ) : null}
      {request.raised_by ? <RaisedByRow by={request.raised_by} /> : null}
      <span className="wo-card-meta">
        {request.agent_waiting ? (
          <span className="triage-agent-waiting">
            <Icon id="source-agent" size={12} />
            {proposalsCopy.proposalWaiting}
            {" · "}
          </span>
        ) : null}
        {request.photos.length > 0 ? <Icon id="image" size={14} /> : null}
        {[
          words.photos(request.photos.length),
          openWork && !duplicate ? words.openWork(codeOf(openWork)) : null,
        ]
          .filter(Boolean)
          .join(" · ")}
      </span>
    </button>
  );
}

/** Words with each code in them, such as `WO-0021`, kept on one line. */
export const wholeCodes = (text: string) =>
  createElement(
    Fragment,
    null,
    ...text
      .split(/([A-Z]+-\d+)/)
      .map((part, i) =>
        i % 2
          ? createElement("span", { className: "triage-code" }, part)
          : part,
      ),
  );

/** A decision that can't be sent yet: the first field to fix takes focus. */
function toFirstProblem(form: HTMLElement) {
  requestAnimationFrame(() => {
    const field = form.querySelector<HTMLElement>(
      'input[aria-invalid="true"],textarea[aria-invalid="true"],[role="radiogroup"][aria-invalid="true"] input',
    );
    field?.focus({ preventScroll: true });
    field?.scrollIntoView({ block: "center" });
  });
}

function RequestSheet({
  asker,
  request,
  suggestion,
  related,
  asset,
  assetType,
  place,
  source,
  card,
  narrow,
  readAddress,
  problem,
  placeShort,
  proposals,
  orders,
  setting,
  panel,
  online,
  busy,
  now,
  timeZone,
  onPanel,
  onDecide,
  onOpenOrder,
}: {
  asker: ApprovalAsker;
  request: SiteRequest;
  suggestion?: RequestSuggestion | null;
  related?: SiteRequest;
  asset: WorkAsset | undefined;
  assetType: { drawing: string | null } | null;
  place: string;
  source: string;
  card: ReturnType<typeof requestCard>;
  narrow: boolean;
  readAddress?: (requestId: string) => Promise<TriageResultOf<string | null>>;
  /** Why the open panel's choice wasn't saved. */
  problem: ReactNode;
  placeShort: string;
  proposals?: ReactNode;
  orders: readonly WorkOrder[];
  setting: PrioritySetting | null;
  panel: Panel;
  online: boolean;
  busy: boolean;
  now: Date;
  timeZone: string;
  onPanel: (panel: Panel) => void;
  /** `own` is the urgency or the work order the person picked themselves. */
  onDecide: (decision: TriageDecision, own: string | null) => void;
  onOpenOrder: (id: string) => void;
}) {
  const sourceId = useId();
  const [address, setAddress] = useState<string | null>(null);
  const emailUpdates = request.email_updates;
  useEffect(() => {
    if (!readAddress || !leftAddress(emailUpdates)) return;
    let live = true;
    readAddress(request.id).then((result) => {
      if (live && result.ok) setAddress(result.value);
    });
    return () => {
      live = false;
    };
  }, [readAddress, emailUpdates, request.id]);
  const email = emailLine(emailUpdates);
  const [draft, setDraft] = useState<ApproveDraft>(() => ({
    title: titleFromRequest(request.description),
    work_type: "corrective",
    urgency: null,
  }));
  const [workOrderId] = useState(() => crypto.randomUUID());
  const [triedApprove, setTriedApprove] = useState(false);
  const [target, setTarget] = useState<string | null>(null);
  const [mergeRelated, setMergeRelated] = useState(false);
  const [mergeQuery, setMergeQuery] = useState("");
  const [triedMerge, setTriedMerge] = useState(false);
  // The typed reason stays while there is no connection (`147-12`).
  const [reason, setReason] = useState("");
  const [triedReject, setTriedReject] = useState(false);
  const [existing] = openWorkOn(orders, request.asset_id);
  const decided = request.state !== "sent";
  const suggestedUrgency = suggestion?.urgency?.value ?? null;
  const urgency = draft.urgency ?? suggestedUrgency;
  const suggestedMatch = orders.find(
    (order) =>
      order.id === suggestion?.duplicate?.work_order_id &&
      order.status !== "closed" &&
      order.status !== "cancelled",
  );

  const asks = useApprovalAsk({
    asker,
    order: null,
    started: false,
    work: {
      work_type: draft.work_type,
      estimated_cost: null,
      asset_id: request.asset_id,
      location_id: request.location_id,
    },
    emergency: urgency === "emergency",
  });

  const approveProblems = triedApprove
    ? approveErrors({ ...draft, urgency })
    : {};
  const lines =
    setting && urgency
      ? priorityLines(
          setting,
          asset?.criticality ?? null,
          urgency,
          now,
          timeZone,
        )
      : null;
  const targets = mergeTargets(orders, request, mergeQuery);
  const mergeTarget = target ?? suggestedMatch?.id;
  const picked = orders.find(
    (w) =>
      w.id === mergeTarget && w.status !== "closed" && w.status !== "cancelled",
  );
  const alsoMerge = mergeRelated ? related?.id : undefined;
  const reasonProblem = triedReject ? rejectError(reason) : null;

  const chooseUrgency = (u: string) =>
    setDraft((was) => ({ ...was, urgency: u as (typeof urgencies)[number] }));

  const onApprove = (e: FormEvent) => {
    e.preventDefault();
    setTriedApprove(true);
    if (
      Object.keys(approveErrors({ ...draft, urgency })).length > 0 ||
      !urgency
    ) {
      toFirstProblem(e.currentTarget as HTMLFormElement);
      return;
    }
    onDecide(
      {
        kind: "approve",
        work_order_id: workOrderId,
        title: draft.title,
        work_type: draft.work_type,
        urgency,
      },
      draft.urgency,
    );
  };
  const onMerge = (e: FormEvent) => {
    e.preventDefault();
    setTriedMerge(true);
    if (!picked) {
      toFirstProblem(e.currentTarget as HTMLFormElement);
      return;
    }
    onDecide(
      {
        kind: "merge",
        work_order_id: picked.id,
        ...(alsoMerge ? { related_request_id: alsoMerge } : {}),
      },
      target,
    );
  };
  const onReject = (e: FormEvent) => {
    e.preventDefault();
    setTriedReject(true);
    if (rejectError(reason)) {
      toFirstProblem(e.currentTarget as HTMLFormElement);
      return;
    }
    onDecide({ kind: "reject", reason }, null);
  };
  const cancel = (
    <button
      type="button"
      className="hum-btn hum-btn--secondary"
      disabled={busy}
      onClick={() => onPanel(null)}
    >
      {words.cancel}
    </button>
  );

  return (
    <article
      className="wo-page triage-request"
      data-reviewing={panel !== null || undefined}
    >
      <RequestRecord
        request={request}
        asset={asset}
        assetType={assetType}
        place={place}
        source={source}
        since={stateLine(request, null, now, timeZone)}
        narrow={narrow}
        textId={sourceId}
        now={now}
        timeZone={timeZone}
      >
        {email ? (
          <p>{address ? viewWords.emailWithAddress(email, address) : email}</p>
        ) : null}
        {saysNothingSent(emailUpdates, request.raised_by) ? (
          <p>{words.requesterSees}</p>
        ) : null}
      </RequestRecord>
      {decided ? (
        <RequestOutcome
          request={request}
          card={card}
          carried={carryOver(request.photos, false)}
          planners={null}
          timeZone={timeZone}
          onOpenOrder={onOpenOrder}
        />
      ) : null}
      {proposals}

      {!decided && (suggestion?.urgency || suggestedMatch) ? (
        <section className="wo-plan triage-suggestion">
          <div className="triage-proposal-labels">
            <h2 className="hum-type-title-section">{words.suggestion}</h2>
            <span className="triage-ai">
              {t("web.requests.TriagePage.RequestSheet")}
            </span>
          </div>
          <p className="at-help">{words.suggestionHelp}</p>
          {suggestion?.urgency ? (
            <div>
              <strong>{urgencyLabels[suggestion.urgency.value]}</strong>
              <p>{words.why(suggestion.urgency.reason)}</p>
              <a className="wo-link" href={`#${sourceId}`}>
                {words.requestSource}
              </a>
            </div>
          ) : null}
          {suggestedMatch && suggestion?.duplicate ? (
            <div>
              <button
                type="button"
                className="wo-link"
                onClick={() => onOpenOrder(suggestedMatch.id)}
              >
                {words.likelyDuplicate(codeOf(suggestedMatch))} ·{" "}
                {suggestedMatch.title} <WordsBy by={suggestedMatch.title_by} />
              </button>
              <p>{words.why(suggestion.duplicate.reason)}</p>
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                disabled={!online || busy}
                onClick={() => {
                  setTarget(suggestedMatch.id);
                  onPanel("merge");
                }}
              >
                {words.mergeInto(codeOf(suggestedMatch))}
              </button>
            </div>
          ) : null}
        </section>
      ) : null}

      {decided || panel === null ? null : panel === "approve" ? (
        <form
          key="approve"
          className="triage-panel"
          onSubmit={onApprove}
          noValidate
        >
          <h2 className="hum-type-title-section" tabIndex={-1}>
            {words.approveTitle}
          </h2>
          <Row
            label={words.title}
            help={words.titleHelp}
            error={approveProblems.title}
          >
            {(control) => (
              <input
                {...control}
                className="hum-input"
                value={draft.title}
                disabled={busy}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
              />
            )}
          </Row>
          <Row label={words.workType}>
            {(control) => (
              <Select
                {...control}
                className="hum-input"
                value={draft.work_type}
                disabled={busy}
                onChange={(e) =>
                  setDraft({ ...draft, work_type: e.target.value as WorkType })
                }
              >
                {workTypes.map((t) => (
                  <option key={t} value={t}>
                    {workTypeLabels[t]}
                  </option>
                ))}
              </Select>
            )}
          </Row>
          <fieldset role="presentation" className="wo-fieldset">
            <legend
              id={`triage-urgency-${request.id}-legend`}
              className="hum-label"
            >
              {words.urgency}
            </legend>
            <RadioGroup
              aria-labelledby={`triage-urgency-${request.id}-legend`}
              name={`triage-urgency-${request.id}`}
              value={urgency}
              onChange={chooseUrgency}
              isDisabled={busy}
              isInvalid={Boolean(approveProblems.urgency)}
              aria-describedby={
                approveProblems.urgency
                  ? `triage-urgency-${request.id}-problem`
                  : undefined
              }
              optionsClassName="wo-urgency"
            >
              {urgencies.map((u) => (
                <Radio
                  key={u}
                  className="wo-urgency-row"
                  value={u}
                  // Also when Hum chose it already: that tells nobody of a change.
                  onPress={() => chooseUrgency(u)}
                >
                  <span className="wo-urgency-text">
                    <span className="wo-urgency-name">
                      {urgencyLabels[u]}{" "}
                      {suggestedUrgency === u ? (
                        <span className="triage-ai">
                          {t("web.requests.TriagePage.RequestSheet")}
                        </span>
                      ) : null}
                    </span>
                    <span className="at-help">{urgencyLines[u]}</span>
                  </span>
                </Radio>
              ))}
            </RadioGroup>
            {approveProblems.urgency ? (
              <p
                id={`triage-urgency-${request.id}-problem`}
                className="hum-field-error at-error"
                role="alert"
              >
                {approveProblems.urgency}
              </p>
            ) : null}
          </fieldset>
          {lines ? (
            <div className="wo-priority-card">
              <span className="wo-priority-tile" aria-hidden="true">
                {lines.priority}
              </span>
              <div className="wo-priority-text">
                <span className="wo-priority-name">{lines.rule}</span>
                <span className="wo-priority-within">{lines.finish}</span>
              </div>
            </div>
          ) : null}
          {existing ? (
            <div className="wo-note triage-duplicate-note" role="note">
              <Icon id="alert" size={16} />
              <p className="triage-duplicate-copy">
                {wholeCodes(
                  words.openWorkNote(
                    placeShort,
                    codeOf(existing),
                    workOrderStatusLabels[existing.status],
                    existing.priority,
                  ),
                )}
              </p>
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                disabled={!online || busy}
                onClick={() => {
                  setTarget(existing.id);
                  onPanel("merge");
                }}
              >
                {words.mergeInto(codeOf(existing))}
              </button>
            </div>
          ) : null}
          <p className="at-help" aria-live="polite">
            {asks ? <ApprovalAskLine line={asks} /> : words.startsToPlan}
          </p>
          {problem}
          <div className="sheet-actions">
            {cancel}
            <button
              type="submit"
              className="hum-btn hum-btn--primary"
              disabled={busy || !online}
              aria-busy={busy ? true : undefined}
            >
              {words.approveAndCreate}
            </button>
          </div>
        </form>
      ) : panel === "merge" ? (
        <form
          key="merge"
          className="triage-panel"
          onSubmit={onMerge}
          noValidate
        >
          <h2 className="hum-type-title-section" tabIndex={-1}>
            {words.mergeTitle}
          </h2>
          <label className="tray-filter wo-search">
            <Icon id="search" size={14} />
            <span className="sr-only">{words.mergeSearchLabel}</span>
            <input
              type="search"
              className="hum-input"
              placeholder={words.mergeSearch}
              value={mergeQuery}
              onChange={(e) => setMergeQuery(e.target.value)}
            />
          </label>
          <RadioGroup
            aria-labelledby={`triage-merge-${request.id}-legend`}
            name={`triage-merge-${request.id}`}
            value={mergeTarget ?? null}
            onChange={setTarget}
            isDisabled={busy}
            isInvalid={triedMerge && !picked}
            aria-describedby={
              triedMerge && !picked
                ? `triage-merge-${request.id}-problem`
                : undefined
            }
            optionsClassName=""
          >
            <fieldset role="presentation" className="wo-fieldset">
              <legend
                id={`triage-merge-${request.id}-legend`}
                className="sr-only"
              >
                {words.mergeTitle}
              </legend>
              {triedMerge && !picked ? (
                <p
                  id={`triage-merge-${request.id}-problem`}
                  className="hum-field-error at-error"
                  role="alert"
                >
                  {words.pickTarget}
                </p>
              ) : null}
              {(
                [
                  [words.humsMatch, suggestedMatch ? [suggestedMatch] : []],
                  [
                    words.onThisAsset,
                    targets.onAsset.filter((w) => w.id !== suggestedMatch?.id),
                  ],
                  [
                    words.otherOpen,
                    targets.others.filter((w) => w.id !== suggestedMatch?.id),
                  ],
                ] as const
              ).map(([label, rows]) =>
                rows.length === 0 ? null : (
                  <div key={label} className="wo-urgency">
                    <p className="hum-label">{label}</p>
                    {rows.map((w) => (
                      <Radio
                        key={w.id}
                        className="wo-urgency-row"
                        value={w.id}
                        onPress={() => setTarget(w.id)}
                      >
                        <span className="wo-urgency-text">
                          <span className="wo-urgency-name">
                            {`${codeOf(w)} · ${w.title}`}{" "}
                            <WordsBy by={w.title_by} />
                          </span>
                          <span className="at-help">
                            {t("web.requests.TriagePage.RequestSheet.2", {
                              workOrderStatusLabels:
                                workOrderStatusLabels[w.status],
                              priority: w.priority,
                            })}
                          </span>
                        </span>
                      </Radio>
                    ))}
                  </div>
                ),
              )}
              {targets.onAsset.length + targets.others.length === 0 ? (
                <p className="at-help">{words.noOpenWork}</p>
              ) : null}
            </fieldset>
          </RadioGroup>
          {picked ? (
            <p className="at-help">
              {words.mergeNote(codeOf(picked), picked.priority)}
            </p>
          ) : null}
          {related ? (
            <Checkbox
              isSelected={mergeRelated}
              isDisabled={busy}
              onChange={setMergeRelated}
            >
              {words.mergeRelated(siteDayTime(related.created_at, timeZone))}
            </Checkbox>
          ) : null}
          {problem}
          <div className="sheet-actions">
            {cancel}
            <button
              type="submit"
              className="hum-btn hum-btn--primary"
              disabled={busy || !online}
              aria-busy={busy ? true : undefined}
            >
              {picked
                ? alsoMerge
                  ? words.mergePair(codeOf(picked))
                  : words.mergeInto(codeOf(picked))
                : words.pickTarget}
            </button>
          </div>
        </form>
      ) : (
        <form
          key="reject"
          className="triage-panel"
          onSubmit={onReject}
          noValidate
        >
          <h2 className="hum-type-title-section" tabIndex={-1}>
            {words.rejectTitle}
          </h2>
          <Row label={words.reasonLabel} error={reasonProblem}>
            {(control) => (
              <textarea
                {...control}
                className="hum-input at-input wo-problem"
                value={reason}
                maxLength={REASON_MAX + 50}
                disabled={busy}
                onChange={(e) => setReason(e.target.value)}
              />
            )}
          </Row>
          <fieldset className="wo-fieldset sheet-actions">
            <legend className="sr-only">{words.starters}</legend>
            {rejectStarters.map((s) => (
              <button
                key={s}
                type="button"
                className="hum-btn hum-btn--secondary"
                disabled={busy}
                onClick={() => setReason(withStarter(reason, s))}
              >
                {s}
              </button>
            ))}
          </fieldset>
          {reason.trim() ? (
            <section className="wo-note" aria-label={words.preview}>
              <RequestStatePill
                state="rejected"
                label={words.states.rejected}
              />
              <p>{reason.trim()}</p>
            </section>
          ) : null}
          {problem}
          <div className="sheet-actions">
            {cancel}
            <button
              type="submit"
              className="hum-btn hum-btn--primary"
              disabled={busy || !online}
              aria-busy={busy ? true : undefined}
            >
              {words.rejectRequest}
            </button>
          </div>
        </form>
      )}
    </article>
  );
}

function RequestRail({
  request,
  place,
  ...details
}: Omit<Parameters<typeof RequestDetails>[0], "waiting" | "onOpenRequest"> & {
  waiting: readonly SiteRequest[];
  onOpenRequest: (id: string) => void;
}) {
  const [tab, setTab] = useState<RequestSideTab>("detail");
  const activity = useRecordActivity("request", request.id, place);
  return (
    <RequestSide activity={activity} tab={tab} onTab={setTab}>
      <RequestDetails request={request} place={place} {...details} />
    </RequestSide>
  );
}
