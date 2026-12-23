import { t } from "@hum/i18n/web";
import {
  bySuggestedUrgency,
  criticalityLevel,
  mainPhotoPath,
  nextRequest,
  type PrioritySetting,
  type RequestSuggestion,
  rejectStarters,
  type SiteRequest,
  siteClock,
  siteDayTime,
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
  type FormEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { Badge } from "@/badge.tsx";
import { Checkbox } from "@/checkbox.tsx";
import { Radio, RadioGroup } from "@/radio.tsx";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { proposalsCopy } from "../agent-proposals-copy.ts";
import { Row } from "../asset-types/TypeDialogs.tsx";
import { RecordActivity, useRecordActivity } from "../audit/RecordActivity.tsx";
import { RequestMark } from "../conflicts/AgentMark.tsx";
import { AssetPicture } from "../locations/AssetPicture.tsx";
import { lookIsNext } from "../look.ts";
import { requestViewCopy as viewWords } from "../request-view-copy.ts";
import {
  emailLine,
  leftAddress,
  saysNothingSent,
} from "../request-view-model.ts";
import { onChoice } from "../segments.ts";
import { Icon } from "../shell/Icon.tsx";
import {
  EmptyView,
  LoadFailed,
  LongWaitLoader,
  QuietLine,
  TryAgain,
} from "../shell/States.tsx";
import { useLoadingPhase } from "../shell/useLoadingPhase.ts";
import type { Layout } from "../shell-model.ts";
import type { TriageApi, TriageResult, TriageResultOf } from "../triage-api.ts";
import { triageCopy as words } from "../triage-copy.ts";
import {
  type ApproveDraft,
  age,
  ago,
  approveErrors,
  decidedFirstText,
  decisionToast,
  failureReloads,
  failureText,
  historyOn,
  keyAction,
  mergeTargets,
  openWorkOn,
  placeName,
  priorityLines,
  REASON_MAX,
  rejectError,
  searchRequests,
  type TriageAsset,
  type TriagePlace,
  waitingOn,
  withStarter,
} from "../triage-model.ts";
import { mediaContentPath } from "../work-orders-api.ts";
import { codeOf } from "../work-orders-model.ts";
import { RequestStatePill } from "./StatePill.tsx";
import { useSuggestions } from "./useSuggestions.ts";
import { useTriage } from "./useTriage.ts";

export type Board = "requests" | "work_orders" | "week";

/** `Requests N | Work orders M | Planner’s week`: Requests only when `showRequests` (`147`, `#174`). */
export function BoardSwitch({
  navigation = false,
  board,
  requests,
  workOrders,
  showRequests = true,
  onBoard,
}: {
  board: Board;
  navigation?: boolean;
  requests: number | null;
  workOrders: number | null;
  showRequests?: boolean;
  onBoard: (board: Board) => void;
}) {
  const boards: readonly Board[] = showRequests
    ? ["requests", "work_orders", "week"]
    : ["work_orders", "week"];
  return (
    <SegmentedControl
      className={navigation ? "triage-board work-board-switch" : "triage-board"}
      presentation="segments"
      aria-label={words.switchLabel}
      selectedKeys={[board]}
      onSelectionChange={onChoice<Board>(onBoard)}
    >
      {boards.map((b) => {
        const count = navigation
          ? null
          : b === "requests"
            ? requests
            : b === "work_orders"
              ? workOrders
              : null;
        const label =
          b === "requests"
            ? words.requests
            : b === "work_orders"
              ? words.workOrders
              : t("web.requests.TriagePage.BoardSwitch.label");
        return (
          <SegmentedControlItem
            key={b}
            id={b}
            fitLabel
            aria-label={
              b === "week"
                ? t("web.requests.TriagePage.BoardSwitch.aria-label")
                : undefined
            }
          >
            <span className="wo-board-label">
              <Icon
                id={
                  b === "week"
                    ? "calendar"
                    : b === "requests"
                      ? "inbox"
                      : "work-order"
                }
                size={17}
              />
              {label}
            </span>
            {count === null ? null : (
              <span className="wo-view-count">
                {" "}
                · {count.toLocaleString("en-US")}
              </span>
            )}
          </SegmentedControlItem>
        );
      })}
    </SegmentedControl>
  );
}

type Panel = "approve" | "merge" | "reject" | null;

export interface TriagePageProps {
  initialRequestId?: string | null;
  api: TriageApi;
  seesAddress?: boolean;
  siteId: string;
  siteName: string;
  timeZone: string;
  orders: readonly WorkOrder[];
  setting: PrioritySetting | null;
  assets: readonly TriageAsset[];
  assetTypes?: ReadonlyMap<string, { drawing: string | null }>;
  places: readonly TriagePlace[];
  online: boolean;
  layout: Layout;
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
  const suggestions = useSuggestions(api, siteId, queue.waiting, online);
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
  const [panel, setPanel] = useState<Panel>(null);
  const [first, setFirst] = useState<TriageResult | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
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
  const suggestion = current ? suggestions[current.id] : null;

  useEffect(() => {
    if (selected === null && shown[0]) setSelected(shown[0].id);
  }, [selected, shown]);

  const choose = (id: string) => {
    setSelected(id);
    setPanel(null);
    setProblem(null);
    setFirst(null);
    if (compact) drawer.onClose();
  };

  const send = async (decision: TriageDecision) => {
    if (!current || sending.current || !online) return;
    sending.current = true;
    setBusy(true);
    setProblem(null);
    const following = nextRequest(waiting, current.id);
    const place = placeName(current, assetById, placeById);
    const result = await decide(current.id, {
      ...decision,
      ...(suggestion ? { suggestion_id: suggestion.id } : {}),
    });
    sending.current = false;
    setBusy(false);
    if (result.ok) {
      setPanel(null);
      notify(decisionToast(result.value, place), true);
      setSelected(following?.id ?? null);
      onDecided();
      return;
    }
    if (result.error.error === "request_decided") {
      setPanel(null);
      setFirst(
        result.error.current ?? {
          request: { ...current, decided_by_name: null },
          work_order: null,
        },
      );
    } else setProblem(failureText(result.error));
    if (failureReloads(result.error)) {
      reload();
      onDecided();
    }
  };

  // Keys: J/K move, A/M/R open a decision, `/` finds (`147`, Keyboard).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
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
      if (current?.state === "sent" && !first) setPanel(action);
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
      <ul className="wo-queue" aria-label={words.queueLabel(siteName)}>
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
                <span className="wo-mono">
                  {words.oldest(age(rows[0]?.created_at ?? "", now))}
                </span>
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
                      timeZone={timeZone}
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
      place={locationLine(current.location_id, placeById)}
      now={now}
      timeZone={timeZone}
      onOpenOrder={onOpenOrder}
      onOpenRequest={choose}
    />
  ) : null;

  const showPanel = (next: Panel) => {
    setPanel(next);
    setProblem(null);
  };
  const pending = current?.state === "sent" && !first;
  // The new look keeps the three choices in view at the foot at every width.
  const footActions = compact || lookIsNext();
  const showingRequest = list.kind !== "loading" && current !== null && !first;
  const problemNote = problem ? (
    <div className="wo-note is-redline" role="alert">
      <Icon id="alert" size={16} />
      <p>{problem}</p>
    </div>
  ) : null;
  // The new look says it above the buttons that failed.
  const problemInPanel = lookIsNext() && showingRequest && panel !== null;
  const rejectAction = (
    <button
      type="button"
      className="hum-btn hum-btn--secondary"
      disabled={!online}
      aria-keyshortcuts="R"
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
      <main className="shell-sheet wo-sheet">
        <header className="sheet-head wo-head">
          {compact ? (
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
          ) : null}
          {showingRequest ? (
            <span className="hum-type-title-section">{words.requests}</span>
          ) : (
            <h1 className="hum-type-title-page">{words.requests}</h1>
          )}
          {!footActions && pending ? (
            <div className="sheet-actions triage-header-actions">
              {rejectAction}
              {mergeAction}
            </div>
          ) : null}
        </header>
        <div className="wo-body triage-body">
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
            <div className="wo-note" role="status">
              <Icon id="history" size={16} />
              <div>
                <p className="wo-note-title">
                  {decidedFirstText(first, timeZone)}
                </p>
                <p>{words.decidedNote}</p>
              </div>
              {queue.waiting.length > 0 ? (
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  onClick={() =>
                    choose(
                      nextRequest(queue.waiting, first.request.id)?.id ??
                        queue.waiting[0]?.id ??
                        "",
                    )
                  }
                >
                  {words.nextRequest}
                </button>
              ) : null}
            </div>
          ) : null}
          {problemInPanel ? null : problemNote}
          {list.kind === "loading" ? (
            <TriageLoading />
          ) : showingRequest ? (
            <RequestSheet
              key={current.id}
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
              place={locationLine(current.location_id, placeById)}
              readAddress={readAddress}
              footActions={footActions}
              problem={problemInPanel ? problemNote : null}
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
              onDecide={(d) => void send(d)}
            />
          ) : first || nothingLoaded ? null : (
            <QuietLine text={words.emptyTitle} />
          )}
          {compact ? rail : null}
        </div>
        {footActions && pending && panel === null ? (
          <div className="wo-bar triage-bar">
            <button
              type="button"
              className="hum-btn hum-btn--primary"
              disabled={!online}
              aria-keyshortcuts="A"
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
        <aside className="shell-rail wo-rail" aria-label={words.railLabel}>
          {rail}
        </aside>
      )}
    </>
  );
}

function TriageLoading() {
  const phase = useLoadingPhase();
  return (
    <div className="state-loading wo-page" role="status" aria-busy="true">
      <span className="sr-only">{words.loading}</span>
      {phase !== "frame" ? (
        <>
          <span className="hum-skeleton wo-skel-meta" />
          <span className="hum-skeleton wo-skel-title" />
          <span className="hum-skeleton wo-skel-block" />
        </>
      ) : null}
      {phase === "long-wait" ? <LongWaitLoader /> : null}
    </div>
  );
}

function locationLine(
  locationId: string,
  places: ReadonlyMap<string, TriagePlace>,
): string {
  const place = places.get(locationId);
  if (!place) return "—";
  const parents = place.path ? place.path.split(" › ").reverse() : [];
  return [place.name, ...parents].join(" · ");
}

function RequestAssetMeta({
  asset,
  place,
}: {
  asset: TriageAsset;
  place: string;
}) {
  const level = criticalityLevel(asset.criticality);
  return (
    <span className="triage-asset-meta">
      {asset.code ? <span className="hum-tag-id">{asset.code}</span> : null}
      <span>{place}</span>
      {level ? (
        <span className="hum-tag-id">
          {t("web.requests.TriagePage.RequestAssetMeta", { level })}
        </span>
      ) : (
        <Badge color="amber">
          {t("web.requests.TriagePage.RequestAssetMeta.2")}
        </Badge>
      )}
    </span>
  );
}

function RequestCard({
  request,
  suggestion,
  duplicate,
  selected,
  place,
  openWork,
  timeZone,
  onOpen,
}: {
  request: SiteRequest;
  suggestion?: RequestSuggestion | null;
  duplicate?: string | null;
  selected: boolean;
  place: string;
  openWork: WorkOrder | null;
  timeZone: string;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      className={`wo-card triage-card${selected ? " is-selected" : ""}`}
      aria-current={selected ? "true" : undefined}
      onClick={onOpen}
    >
      <span className="wo-card-line">
        <span className="triage-card-place">{place}</span>
        <span className="wo-mono triage-card-time">
          {siteClock(request.created_at, timeZone)}
        </span>
      </span>
      <span className="wo-card-title">{request.description}</span>
      {suggestion?.urgency || duplicate ? (
        <span className="triage-proposal-labels">
          {suggestion?.urgency ? (
            <span className="triage-ai">
              {lookIsNext() ? <Icon id="flag" size={14} /> : null}
              {t("web.requests.TriagePage.RequestCard", {
                urgencyLabels: urgencyLabels[suggestion.urgency.value],
              })}
            </span>
          ) : null}
          {duplicate ? (
            <span className="triage-ai">
              {lookIsNext() ? <Icon id="link" size={14} /> : null}
              {words.likelyDuplicate(duplicate)}
            </span>
          ) : null}
        </span>
      ) : null}
      <span className="wo-card-meta">
        {request.agent_waiting ? (
          <span className="triage-agent-waiting">
            <Icon id="source-agent" size={12} />
            {proposalsCopy.proposalWaiting}
            {" · "}
          </span>
        ) : null}
        {lookIsNext() && request.photos.length > 0 ? (
          <Icon id="image" size={14} />
        ) : null}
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

function RequestSheet({
  request,
  suggestion,
  related,
  asset,
  assetType,
  place,
  readAddress,
  footActions,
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
  request: SiteRequest;
  suggestion?: RequestSuggestion | null;
  related?: SiteRequest;
  asset: TriageAsset | undefined;
  assetType: { drawing: string | null } | null;
  place: string;
  readAddress?: (requestId: string) => Promise<TriageResultOf<string | null>>;
  /** The page keeps Approve, Merge and Reject at its foot. */
  footActions: boolean;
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
  onDecide: (decision: TriageDecision) => void;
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

  const onApprove = (e: FormEvent) => {
    e.preventDefault();
    setTriedApprove(true);
    if (
      Object.keys(approveErrors({ ...draft, urgency })).length > 0 ||
      !urgency
    )
      return;
    onDecide({
      kind: "approve",
      work_order_id: workOrderId,
      title: draft.title,
      work_type: draft.work_type,
      urgency,
    });
  };
  const onMerge = (e: FormEvent) => {
    e.preventDefault();
    setTriedMerge(true);
    if (!picked) return;
    onDecide({
      kind: "merge",
      work_order_id: picked.id,
      ...(alsoMerge ? { related_request_id: alsoMerge } : {}),
    });
  };
  const onReject = (e: FormEvent) => {
    e.preventDefault();
    setTriedReject(true);
    if (rejectError(reason)) return;
    onDecide({ kind: "reject", reason });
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
      <div className="wo-title-block">
        <p className="wo-meta">
          <RequestStatePill
            state={request.state}
            label={words.states[request.state]}
          />
        </p>
        <div className="triage-title-row">
          {asset ? (
            <AssetPicture
              src={
                asset.main_photo
                  ? mainPhotoPath(asset.id, asset.main_photo)
                  : null
              }
              name={asset.name}
              type={assetType}
              slot="work"
            />
          ) : null}
          <div className="triage-title-text">
            <h1 className="wo-title">{asset?.name ?? place}</h1>
            {asset ? <RequestAssetMeta asset={asset} place={place} /> : null}
          </div>
        </div>
        <p className="hum-type-meta at-help">
          {[
            request.created_by ? words.fromPerson : words.fromLabel,
            words.waitingSince(
              siteDayTime(request.created_at, timeZone),
              ago(request.created_at, now),
            ),
          ].join(" · ")}
        </p>
        <RequestMark request={request} now={now} timeZone={timeZone} />
      </div>
      <section className="wo-plan">
        <p className="wo-problem-text" id={sourceId}>
          {request.description}
        </p>
        {email ? (
          <p className="hum-type-meta at-help triage-email">
            {address ? viewWords.emailWithAddress(email, address) : email}
          </p>
        ) : null}
        {request.photos.length > 0 ? (
          <ul className="wo-photos">
            {request.photos.map((photo, i) => (
              <li key={photo.id} className="wo-photo">
                {photo.verified_at ? (
                  <a
                    className="wo-photo-tile"
                    href={mediaContentPath(photo.id)}
                    target="_blank"
                    rel="noopener"
                    aria-label={words.openPhoto(i + 1)}
                  >
                    <img
                      src={mediaContentPath(photo.id)}
                      alt={words.photo(i + 1)}
                      loading="lazy"
                    />
                    <Icon id="eye" size={16} />
                  </a>
                ) : (
                  <span className="wo-photo-tile is-waiting">
                    <Icon id="clock" size={16} />
                    <span className="sr-only">{words.photoWaiting}</span>
                  </span>
                )}
              </li>
            ))}
          </ul>
        ) : null}
        {saysNothingSent(emailUpdates) ? (
          <p className="at-help">{words.requesterSees}</p>
        ) : null}
      </section>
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
                {suggestedMatch.title}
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

      {decided ? null : panel === null ? (
        footActions ? null : (
          <div className="sheet-actions triage-actions">
            <button
              type="button"
              className="hum-btn hum-btn--primary"
              disabled={!online}
              aria-keyshortcuts="A"
              onClick={() => onPanel("approve")}
            >
              <Icon id="status-approved" size={16} />
              {words.approve}
            </button>
          </div>
        )
      ) : panel === "approve" ? (
        <form className="triage-panel" onSubmit={onApprove} noValidate>
          <h2 className="hum-type-title-section">{words.approveTitle}</h2>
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
              <select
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
              </select>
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
              onChange={(u) =>
                setDraft({ ...draft, urgency: u as (typeof urgencies)[number] })
              }
              isDisabled={busy}
              isInvalid={Boolean(approveProblems.urgency)}
              optionsClassName="wo-urgency"
            >
              {urgencies.map((u) => (
                <Radio key={u} className="wo-urgency-row" value={u}>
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
              <p className="hum-field-error at-error">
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
                {words.openWorkNote(
                  placeShort,
                  codeOf(existing),
                  workOrderStatusLabels[existing.status],
                  existing.priority,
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
          <p className="at-help">{words.startsApproved}</p>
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
        <form className="triage-panel" onSubmit={onMerge} noValidate>
          <h2 className="hum-type-title-section">{words.mergeTitle}</h2>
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
            optionsClassName=""
          >
            <fieldset role="presentation" className="wo-fieldset">
              <legend
                id={`triage-merge-${request.id}-legend`}
                className="sr-only"
              >
                {words.mergeTitle}
              </legend>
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
                      <Radio key={w.id} className="wo-urgency-row" value={w.id}>
                        <span className="wo-urgency-text">
                          <span className="wo-urgency-name">
                            {`${codeOf(w)} · ${w.title}`}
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
              {triedMerge && !picked ? (
                <p className="hum-field-error at-error">{words.pickTarget}</p>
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
        <form className="triage-panel" onSubmit={onReject} noValidate>
          <h2 className="hum-type-title-section">{words.rejectTitle}</h2>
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
  waiting,
  orders,
  asset,
  place,
  now,
  timeZone,
  onOpenOrder,
  onOpenRequest,
}: {
  request: SiteRequest;
  waiting: readonly SiteRequest[];
  orders: readonly WorkOrder[];
  asset: TriageAsset | undefined;
  place: string;
  now: Date;
  timeZone: string;
  onOpenOrder: (id: string) => void;
  onOpenRequest: (id: string) => void;
}) {
  const [tab, setTab] = useState<"detail" | "activity">("detail");
  const activity = useRecordActivity("request", request.id, place);
  const open = openWorkOn(orders, request.asset_id);
  const history = historyOn(orders, request.asset_id, now);
  const others = waitingOn(waiting, request);
  const orderList = (rows: readonly WorkOrder[]) =>
    rows.length === 0 ? (
      words.railNone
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
            <span className="at-help">
              {`${workOrderStatusLabels[w.status]} · ${siteDayTime(w.created_at, timeZone)}`}
            </span>
          </li>
        ))}
      </ul>
    );
  return (
    <div className="wo-rail-inner">
      {activity ? (
        <div className="comment-mode rail-head">
          <button
            type="button"
            aria-pressed={tab === "detail"}
            onClick={() => setTab("detail")}
          >
            {t("web.comments.details")}
          </button>
          <button
            type="button"
            aria-pressed={tab === "activity"}
            onClick={() => setTab("activity")}
          >
            {activity.total === null
              ? t("web.comments.activity")
              : `${t("web.comments.activity")} · ${activity.total}`}
          </button>
        </div>
      ) : null}
      <div className="rail-body">
        {tab === "activity" && activity ? (
          <RecordActivity activity={activity} />
        ) : (
          <dl className="asset-rail-items">
            {asset ? (
              <div>
                <dt>{words.railAsset}</dt>
                <dd className="triage-title-text">
                  {asset.name}
                  <RequestAssetMeta asset={asset} place={place} />
                </dd>
              </div>
            ) : null}
            {asset ? null : (
              <div>
                <dt>{words.railPlace}</dt>
                <dd>{place}</dd>
              </div>
            )}
            {asset ? (
              <>
                <div>
                  <dt>{words.railOpenWork}</dt>
                  <dd>{orderList(open)}</dd>
                </div>
                <div>
                  <dt>{words.railWaiting}</dt>
                  <dd>
                    {others.length === 0 ? (
                      words.railNone
                    ) : (
                      <ul className="triage-rail-list">
                        {others.map((r) => (
                          <li key={r.id} className="triage-rail-item">
                            <button
                              type="button"
                              className="wo-link"
                              onClick={() => onOpenRequest(r.id)}
                            >
                              {r.description}
                            </button>
                            <span className="at-help">
                              {ago(r.created_at, now)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </dd>
                </div>
                <div>
                  <dt>{words.railHistory}</dt>
                  <dd>{orderList(history)}</dd>
                </div>
              </>
            ) : null}
          </dl>
        )}
      </div>
    </div>
  );
}
