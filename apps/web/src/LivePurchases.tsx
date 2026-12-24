import { t } from "@hum/i18n/web";
import {
  allocatedPurchaseRows,
  type CommentViewer,
  directPurchaseCopy,
  type PurchaseOrderRecord,
  type PurchaseRequestRecord,
  parsePurchaseRequests,
  parsePurchaseResponse,
  parseStockAlert,
  purchaseCommand,
  purchaseDestinationLabel,
  purchaseJobLabel,
  purchaseQueueDetail,
  purchaseRequestsPath,
  replenishmentRows,
  replenishmentWords,
  stockAlertPath,
  purchaseCopy as w,
} from "@hum/session";
import { useEffect, useRef, useState } from "react";
import { Checkbox } from "@/checkbox.tsx";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { createCaller, humFetch } from "./api-call.ts";
import { ChipMenu, ChipMenuRows, MenuOption } from "./audit/AuditTrailPage.tsx";
import { pageHeading } from "./focus-return.ts";
import { LiveAllocatedOrder } from "./LiveAllocatedOrder.tsx";
import { LivePurchaseAllocations } from "./LivePurchaseAllocations.tsx";
import { LivePurchaseDraft } from "./LivePurchaseDraft.tsx";
import { PurchaseBadge } from "./PurchaseBadge.tsx";
import { PurchaseOrderPage } from "./PurchaseOrderPage.tsx";
import { PurchaseSummaryTerms } from "./Purchases.tsx";
import type { PartsApi } from "./parts-api.ts";
import { purchaseReturnTarget } from "./purchase-return.ts";
import {
  activeStockAlertId,
  activeStockAlertSuggestion,
  initStockAlert,
  leaveStockAlert,
  openPurchaseRow,
  type PurchaseProblem,
  purchaseBodyOpen,
  purchaseProblem,
  purchaseRowsOf,
  refusesEveryPurchase,
  resolvePurchasesPane,
  resolveStockAlert,
  showsUnavailableAlert,
  withFreshRows,
} from "./purchase-stock-alert.ts";
import { Icon } from "./shell/Icon.tsx";
import { ListDivider } from "./shell/ListDivider.tsx";
import { RecordSearch } from "./shell/RecordSearch.tsx";
import { SectionMenu } from "./shell/SectionMenu.tsx";
import { TryAgain } from "./shell/States.tsx";
import { useMedia } from "./use-media.ts";
import type { WorkOrdersApi } from "./work-orders-api.ts";

const call = createCaller(humFetch, () => null);
const commands = ["reject", "approve", "create", "dispatch"] as const;

export interface PurchaseRowFacts {
  code: string | undefined;
  vendor: string;
  total: string;
  status:
    | PurchaseRequestRecord["status"]
    | NonNullable<PurchaseRequestRecord["order"]>["status"];
  bin?: string | undefined;
  part: string | undefined;
  /** The part, then how much of it. */
  item: string | undefined;
}

export const purchaseRowTitle = (row: PurchaseRowFacts) =>
  [row.vendor, row.total, row.code, w[row.status], row.item, row.bin]
    .filter(Boolean)
    .join(" · ");

export function PurchaseRowLines({
  kind,
  ...row
}: PurchaseRowFacts & { kind: "request" | "order" }) {
  const { code, vendor, total, status, bin, part = "", item = "" } = row;
  const state = <PurchaseBadge state={status}>{w[status]}</PurchaseBadge>;
  return (
    <>
      <Icon id={kind === "order" ? "receipt" : "doc"} size={16} />
      <span className="parts-result-main">
        <span className="purchase-line">
          <span className="parts-result-name">{vendor}</span>
          <span className="parts-result-avail">{total}</span>
        </span>
        <span className="parts-result-meta">
          {code ? <span className="wo-code">{code}</span> : null}
          {state}
          <span className="purchase-item">
            <span>{part}</span>
            <span>{item.slice(part.length)}</span>
            {bin ? <span>{part ? ` · ${bin}` : bin}</span> : null}
          </span>
        </span>
      </span>
    </>
  );
}

/** The list's place when it has no rows to show: a load that failed can be
 * tried again, a list the person may not read says who can help. */
export function PurchasesNotLoaded({
  problem,
  onRetry,
}: {
  problem: PurchaseProblem;
  onRetry: () => void;
}) {
  return (
    <div className="parts-empty-state" role="alert">
      {problem === "refused" ? (
        <p>{t("web.report-combined.problem.gone")}</p>
      ) : (
        <>
          <h2 className="hum-type-title-section">
            {t("web.purchases.loadFailed")}
          </h2>
          <p>{t("web.asset-types-copy.checkNetwork")}</p>
        </>
      )}
      <button
        type="button"
        className="hum-btn hum-btn--secondary"
        onClick={onRetry}
      >
        {t("web.comments.retry")}
      </button>
    </div>
  );
}

export function LivePurchases({
  site,
  online,
  viewer,
  initialId,
  sourceRequest = false,
  allocatedId,
  prepare,
  parts,
  jobs,
  stockAlert,
  onStockAlertUnavailable,
  onReturnToInbox,
  onHome,
  onOpenRequest,
  onOpenJob,
}: {
  site: { id: string; name: string; currency: string; time_zone: string };
  online: boolean;
  viewer: CommentViewer;
  initialId?: string | undefined;
  sourceRequest?: boolean | undefined;
  allocatedId?: string | undefined;
  prepare: boolean;
  parts: PartsApi | undefined;
  jobs: WorkOrdersApi | undefined;
  stockAlert?: string | undefined;
  onStockAlertUnavailable?: (unavailable: boolean) => void;
  onReturnToInbox?: () => void;
  /** Back from the order Home opened, until another is opened here. */
  onHome?: (() => void) | undefined;
  onOpenRequest?: (id: string) => void;
  onOpenJob?: (id: string) => void;
}) {
  const [queue, setQueue] =
    useState<ReturnType<typeof parsePurchaseRequests>>();
  const [legacyOrder, setLegacyOrder] = useState<string>();
  const [allocated, openAllocated] = useState(allocatedId);
  const [picked, setPicked] = useState<string[]>([]);
  const [allocation, setAllocation] = useState<string[] | null>(null);
  const [allocationSources, setAllocationSources] =
    useState<PurchaseRequestRecord[]>();
  const [allocationAttempt, refreshAllocation] = useState(0);
  const [orders, setOrders] = useState(false);
  const [query, setQuery] = useState("");
  const [state, setState] = useState("all");
  const narrowed = state !== "all" || query.trim() !== "";
  function clearFilters() {
    setState("all");
    setQuery("");
    setConfirmedVersion(undefined);
  }
  const [editor, edit] = useState<"new" | PurchaseRequestRecord | null>(null);
  const [stockAlertState, setStockAlertState] = useState(() =>
    initStockAlert(stockAlert),
  );
  const stockAlertAbort = useRef<AbortController | null>(null);
  const activeAlert = activeStockAlertId(stockAlertState);
  const suggestion = activeStockAlertSuggestion(stockAlertState);
  function clearStockAlert() {
    stockAlertAbort.current?.abort();
    stockAlertAbort.current = null;
    setStockAlertState(leaveStockAlert());
  }
  useEffect(() => {
    if (!activeAlert || !online || !prepare) return;
    const controller = new AbortController();
    stockAlertAbort.current = controller;
    void call(
      stockAlertPath(site.id, activeAlert),
      { method: "GET", signal: controller.signal },
      parseStockAlert,
    ).then((result) => {
      if (controller.signal.aborted) return;
      setStockAlertState((current) =>
        resolveStockAlert(
          current,
          activeAlert,
          result.ok ? result.value : null,
        ),
      );
      edit(result.ok ? "new" : null);
    });
    return () => controller.abort();
  }, [activeAlert, online, prepare, site.id]);
  const [selected, setSelected] = useState(initialId);
  const [open, setOpen] = useState(initialId !== undefined);
  const [reload, setReload] = useState(0);
  const [failed, setFailed] = useState<PurchaseProblem>();
  const [recordFailed, setRecordFailed] = useState<PurchaseProblem>();
  const [moreFailed, setMoreFailed] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmedVersion, setConfirmedVersion] = useState<string>();
  const [notice, setNotice] = useState("");
  const opener = useRef<HTMLButtonElement | null>(null);
  const list = useRef<HTMLElement>(null);
  // The row a pane was opened from, by record, as a reload replaces its button.
  const origin = useRef<{ row: string; scroll: number } | null>(null);
  const [returning, returnTo] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const write = useRef<AbortController | null>(null);
  const loadedPages = useRef(1);
  const [allocatedRefresh, refreshAllocatedQueue] = useState(0);
  const root = purchaseRequestsPath(site.id);
  const rows = queue?.rows.filter((row) => !orders || row.order) ?? [];
  const words = query.trim().toLowerCase().split(/\s+/);
  function found(status: string, fields: (string | undefined)[]) {
    if (state !== "all" && state !== status) return false;
    const text = fields.join(" ").toLowerCase();
    return words.every((word) => text.includes(word));
  }
  const filters: [string, string][] = [
    ["all", t("web.purchases.allStates")],
    ["pending", w.pending],
    ["approved", w.approved],
    ["rejected", w.rejected],
  ];
  if (orders) filters.push(["dispatched", w.dispatched]);
  function setFilter(id: string) {
    setState(id);
    setConfirmedVersion(undefined);
  }
  const matches = rows.filter((row) =>
    found(orders && row.order ? row.order.status : row.status, [
      row.code,
      row.order?.code,
      row.id,
      row.order?.id,
      row.part_name,
      row.vendor_name,
      row.bin_name,
      ...row.jobs.map(purchaseJobLabel),
    ]),
  );
  const listedAllocations = orders
    ? allocatedPurchaseRows(queue?.rows ?? [])
    : [];
  const matchingAllocations = listedAllocations.filter((order) =>
    found(order.status, [
      order.code,
      order.id,
      order.vendor_name,
      order.first_part_name,
    ]),
  );
  const wanted =
    matches.find((candidate) => candidate.id === selected) ?? matches[0];
  // The record this page was opened for. Until it loads, no other row stands in
  // for it, and its own row in the list offers none of its actions.
  const missing =
    selected === initialId || wanted?.id === initialId
      ? recordFailed
      : undefined;
  const row = missing ? undefined : wanted;
  const legacyId =
    legacyOrder ??
    (orders && open && row?.order?.status === "dispatched"
      ? row.order.id
      : undefined);
  const version = orders ? row?.order : row;
  const versionKey = version ? `${version.id}:${version.version}` : undefined;
  const confirm = versionKey !== undefined && confirmedVersion === versionKey;

  const quote: PurchaseOrderRecord | null =
    row && version
      ? {
          id: version.id,
          ...(version.code && { code: version.code }),
          site_id: site.id,
          version: version.version,
          status: version.status,
          part: row.part_name,
          ...(row.part_unit && { part_unit: row.part_unit }),
          vendor: row.vendor_name,
          currency: version.terms.currency,
          lead_days: version.terms.lead_time_days,
          terms: version.terms,
          ...(row.destination && { destination: row.destination }),
        }
      : null;
  const available = row && (orders || !row.order) ? row.available_actions : [];
  const pane = resolvePurchasesPane({
    alert: stockAlertState,
    allocated: allocated !== undefined,
    allocation: allocation !== null,
    editor: editor !== null,
    draft: Boolean((online || suggestion) && prepare && parts),
    legacyOrder: legacyId !== undefined,
    record: Boolean(online && row && quote),
  });
  // The list and the record take turns here, so no row is the open one
  // (purchases.css, the same query).
  const oneColumn = useMedia("(max-width: 850px), (max-width: 56rem)");
  const openRow = oneColumn
    ? undefined
    : openPurchaseRow({
        pane,
        shown: row?.id,
        legacy: rows.find((item) => item.order?.id === legacyId)?.id,
        editing: editor && editor !== "new" ? editor.id : undefined,
      });
  const alertUnavailable = showsUnavailableAlert(
    pane,
    stockAlertState,
    online && prepare,
  );
  useEffect(() => {
    onStockAlertUnavailable?.(alertUnavailable);
    return () => onStockAlertUnavailable?.(false);
  }, [alertUnavailable, onStockAlertUnavailable]);

  useEffect(() => {
    if (!allocation || !online) {
      setAllocationSources(undefined);
      return;
    }
    const controller = new AbortController();
    setAllocationSources(undefined);
    void Promise.all(
      allocation.map((id) =>
        call(
          `${root}/${encodeURIComponent(id)}`,
          { method: "GET", signal: controller.signal },
          (body) => parsePurchaseResponse(body, site.id, id),
        ),
      ),
    ).then((results) => {
      if (controller.signal.aborted) return;
      setAllocationSources(
        results.every((item) => item.ok)
          ? results.flatMap((item) => (item.ok ? [item.value] : []))
          : [],
      );
    });
    return () => controller.abort();
  }, [allocation, allocationAttempt, online, root, site.id]);
  useEffect(() => () => write.current?.abort(), []);
  useEffect(() => {
    loadedPages.current = 1;
  }, [root, initialId]);
  useEffect(() => {
    if (!online) {
      setQueue(undefined);
      edit(null);
      setConfirmedVersion(undefined);
      return;
    }
    const abort = new AbortController();
    const depth = loadedPages.current;
    async function load() {
      let result = await call(
        root,
        { method: "GET", signal: abort.signal },
        (body) => parsePurchaseRequests(body, site.id),
      );
      let pages = 1;
      while (
        !abort.signal.aborted &&
        result.ok &&
        result.value.next &&
        pages < depth
      ) {
        const current = result.value;
        const cursor = current.next;
        if (!cursor) break;
        const next = await call(
          `${root}?before=${encodeURIComponent(cursor)}`,
          { method: "GET", signal: abort.signal },
          (body) => parsePurchaseRequests(body, site.id),
        );
        result = next.ok
          ? {
              ...next,
              value: {
                rows: [...current.rows, ...next.value.rows],
                next: next.value.next,
              },
            }
          : next;
        pages++;
      }
      if (abort.signal.aborted) return;
      loadedPages.current = result.ok ? pages : 1;
      setMoreFailed(false);
      if (!result.ok || !initialId) {
        setQueue(result.ok ? result.value : undefined);
        setFailed(result.ok ? undefined : purchaseProblem(result.error));
        setRetrying(false);
        return;
      }
      const request = await call(
        `${root}/${encodeURIComponent(initialId)}`,
        { method: "GET", signal: abort.signal },
        (body) => parsePurchaseResponse(body, site.id, initialId),
      );
      if (abort.signal.aborted) return;
      setRetrying(false);
      if (!request.ok && refusesEveryPurchase(request.error)) {
        setRecordFailed(undefined);
        setFailed("refused");
        setQueue(undefined);
        return;
      }
      const problem = request.ok ? undefined : purchaseProblem(request.error);
      setFailed(undefined);
      setRecordFailed(problem);
      const others = result.value.rows.filter((row) => row.id !== initialId);
      setQueue({
        rows: request.ok
          ? [request.value, ...others]
          : problem === "refused"
            ? others
            : result.value.rows,
        next: result.value.next,
      });
      if (request.ok) setOrders(!sourceRequest && request.value.order !== null);
    }
    void load();
    return () => abort.abort();
  }, [
    root,
    site.id,
    online,
    reload,
    initialId,
    allocatedRefresh,
    sourceRequest,
  ]);
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      setQueue(undefined);
      setConfirmedVersion(undefined);
      setReload((n) => n + 1);
    };
    document.addEventListener("visibilitychange", refresh);
    return () => document.removeEventListener("visibilitychange", refresh);
  }, []);
  useEffect(() => {
    if (open) heading.current?.focus();
  }, [open]);

  // After Back, once the list is there: see purchaseReturnTarget.
  useEffect(() => {
    if (!returning || (online && !queue && !failed)) return;
    returnTo(false);
    const active = document.activeElement;
    if (
      active &&
      active !== document.body &&
      active.getClientRects().length > 0
    )
      return;
    const from = origin.current;
    const toRecord = open && from !== null;
    if (from && !toRecord && list.current && !opener.current?.isConnected)
      list.current.scrollTop = from.scroll;
    purchaseReturnTarget<HTMLElement>({
      toRecord,
      opener: opener.current,
      row: from
        ? (list.current?.querySelector<HTMLElement>(
            `[data-purchase-row="${CSS.escape(from.row)}"]`,
          ) ?? null)
        : null,
      record: heading.current,
      pageHeading,
    })?.focus();
  }, [returning, online, queue, failed, open]);

  function openedFrom(button: HTMLButtonElement, row?: string) {
    opener.current = button;
    origin.current = row ? { row, scroll: list.current?.scrollTop ?? 0 } : null;
  }
  const returnFocus = () => returnTo(true);

  // Clearing the queue here would close the order page that reports the change.
  async function refreshRows(orderId: string) {
    const answers = await Promise.all(
      purchaseRowsOf(queue?.rows ?? [], orderId).map((id) =>
        call(`${root}/${encodeURIComponent(id)}`, { method: "GET" }, (body) =>
          parsePurchaseResponse(body, site.id, id),
        ),
      ),
    );
    const fresh = answers.flatMap((item) => (item.ok ? [item.value] : []));
    setQueue(
      (current) =>
        current && { ...current, rows: withFreshRows(current.rows, fresh) },
    );
  }

  async function more() {
    if (!queue?.next || !online || write.current) return;
    const abort = new AbortController();
    write.current = abort;
    setBusy(true);
    const result = await call(
      `${root}?before=${encodeURIComponent(queue.next)}`,
      { method: "GET", signal: abort.signal },
      (body) => parsePurchaseRequests(body, site.id),
    );
    if (abort.signal.aborted) return;
    write.current = null;
    setBusy(false);
    if (!result.ok) {
      const problem = purchaseProblem(result.error);
      if (problem === "failed") {
        setMoreFailed(true);
        return;
      }
      setQueue(undefined);
      setFailed(problem);
      return;
    }
    setMoreFailed(false);
    loadedPages.current++;
    setQueue({
      rows: [
        ...queue.rows,
        ...result.value.rows.filter(
          (next) => !queue.rows.some((current) => current.id === next.id),
        ),
      ],
      next: result.value.next,
    });
  }

  async function act(
    record: PurchaseRequestRecord,
    action: (typeof commands)[number],
  ) {
    if (!online || write.current || (action === "dispatch" && !confirm)) return;
    const command = purchaseCommand(record, action);
    if (!command) return;
    const abort = new AbortController();
    write.current = abort;
    setBusy(true);
    setNotice("");
    const result = await call(
      command.path,
      { method: "POST", body: command.body, signal: abort.signal },
      (body) => parsePurchaseResponse(body, site.id, record.id),
    );
    if (abort.signal.aborted) return;
    write.current = null;
    setBusy(false);
    setConfirmedVersion(undefined);
    if (result.ok) {
      setQueue(
        (current) =>
          current && {
            ...current,
            rows: current.rows.map((item) =>
              item.id === record.id ? result.value : item,
            ),
          },
      );
      if (action === "create") setOrders(true);
      setSelected(result.value.id);
      setState("all");
      setNotice(
        w[
          action === "dispatch"
            ? "recorded"
            : (result.value.order?.status ?? result.value.status)
        ],
      );
    } else {
      setNotice(w.sendAgain);
      setQueue(undefined);
      setReload((n) => n + 1);
    }
  }

  const canCreate = prepare && parts && online && queue && !orders;
  const startRequest = (button: HTMLButtonElement) => {
    openedFrom(button);
    clearStockAlert();
    openAllocated(undefined);
    setAllocation(null);
    setLegacyOrder(undefined);
    edit("new");
    setConfirmedVersion(undefined);
  };
  const hasRows = rows.length > 0 || listedAllocations.length > 0;
  return (
    <main className="purchase purchase-live">
      <div
        className={`purchase-body${
          purchaseBodyOpen({
            pane,
            openedRecord: open && (quote !== null || missing !== undefined),
            legacyOrder: legacyId !== undefined,
            editor: editor !== null,
            allocation: allocation !== null,
            allocated: allocated !== undefined,
          })
            ? " open"
            : ""
        }`}
      >
        <section
          ref={list}
          className="parts-list-pane purchase-queue"
          aria-label={w.title}
        >
          <div className="parts-list-head">
            <h1 className="hum-type-title-page">{w.title}</h1>
            {canCreate && (
              <button
                type="button"
                className="hum-btn"
                onClick={(event) => startRequest(event.currentTarget)}
              >
                <Icon id="plus" size={16} /> {w.newRequest}
              </button>
            )}
          </div>
          <div className="purchase-queue-controls">
            <p>{site.name}</p>
            <SegmentedControl
              aria-label={w.title}
              selectedKeys={[orders ? "orders" : "requests"]}
              onSelectionChange={(keys) => {
                clearStockAlert();
                edit(null);
                setAllocation(null);
                openAllocated(undefined);
                setLegacyOrder(undefined);
                setOrders(keys.has("orders"));
                setState("all");
                setSelected(undefined);
                setOpen(false);
                setConfirmedVersion(undefined);
              }}
            >
              <SegmentedControlItem id="requests" fitLabel>
                {w.requests}
              </SegmentedControlItem>
              <SegmentedControlItem id="orders" fitLabel>
                {w.orders}
              </SegmentedControlItem>
            </SegmentedControl>
            <RecordSearch
              label={w.search}
              query={query}
              onChange={(value) => {
                setQuery(value);
                setConfirmedVersion(undefined);
              }}
            />
            {online && queue && hasRows && (
              <div className="purchase-line purchase-filter">
                <ChipMenu
                  name={t("web.purchases.filterStatus")}
                  label={
                    filters.find(([id]) => id === state)?.[1] ??
                    t("web.purchases.allStates")
                  }
                  choice="single"
                  active={state !== "all"}
                  onClear={() => setFilter("all")}
                >
                  <ChipMenuRows selected={[state]}>
                    {filters.map(([id, label]) => (
                      <MenuOption
                        key={id}
                        id={id}
                        label={label}
                        onPick={() => setFilter(id)}
                      />
                    ))}
                  </ChipMenuRows>
                </ChipMenu>
                <span role="status">
                  {t(
                    queue.next
                      ? "web.purchases.shownLoaded"
                      : "web.purchases.shown",
                    { count: matches.length + matchingAllocations.length },
                  )}
                </span>
              </div>
            )}
          </div>
          {prepare && online && !orders && picked.length > 0 && (
            <button
              type="button"
              className="hum-btn"
              onClick={(event) => {
                openedFrom(event.currentTarget);
                clearStockAlert();
                edit(null);
                setAllocation(picked);
              }}
            >
              {w.combine} · {picked.length} ·{" "}
              {rows
                .filter((item) => picked.includes(item.id))
                .reduce(
                  (sum, item) => sum + (item.allocation_remaining ?? 0),
                  0,
                )}{" "}
              {w.stockUnits}
            </button>
          )}
          {!online ? (
            <p role="status">{w.live}</p>
          ) : failed ? (
            <PurchasesNotLoaded
              problem={failed}
              onRetry={() => {
                setFailed(undefined);
                setReload((n) => n + 1);
              }}
            />
          ) : !queue ? (
            <output
              aria-busy="true"
              aria-label={t("web.purchases.loadingOrder")}
            >
              {[0, 1, 2, 3].map((row) => (
                <div key={row} className="parts-skeleton-row">
                  <span className="parts-skeleton-bar parts-skeleton-bar--wide" />
                  <span className="parts-skeleton-bar parts-skeleton-bar--narrow" />
                </div>
              ))}
            </output>
          ) : !matches.length && !matchingAllocations.length ? (
            <div className="parts-empty-state">
              {hasRows ? w.noMatches : w.empty}
              {narrowed && (
                <button
                  type="button"
                  className="purchase-link"
                  onClick={clearFilters}
                >
                  {t("web.purchases.reset")}
                </button>
              )}
            </div>
          ) : (
            <ul className="parts-results">
              {matchingAllocations.map((order) => {
                const facts: PurchaseRowFacts = {
                  code: order.code,
                  vendor: order.vendor_name,
                  total: `${order.total_cost} ${order.currency}`,
                  status: order.status,
                  part: order.first_part_name,
                  item: order.first_part_name
                    ? purchaseQueueDetail({
                        partName: order.first_part_name,
                        quantity: order.first_quantity,
                        unit: order.first_part_unit,
                        lineCount: order.line_count,
                      })
                    : undefined,
                };
                return (
                  <li key={order.id} className="parts-result-item">
                    <button
                      title={purchaseRowTitle(facts)}
                      aria-current={
                        !oneColumn && order.id === allocated
                          ? "true"
                          : undefined
                      }
                      data-purchase-row={order.id}
                      className="parts-result-btn purchase-row"
                      type="button"
                      onClick={(event) => {
                        clearStockAlert();
                        edit(null);
                        setAllocation(null);
                        setLegacyOrder(undefined);
                        openedFrom(event.currentTarget, order.id);
                        setOpen(false);
                        openAllocated(order.id);
                      }}
                    >
                      <PurchaseRowLines kind="order" {...facts} />
                    </button>
                  </li>
                );
              })}
              {matches.map((item) => {
                const current = orders ? item.order : item;
                if (!current) return null;
                const facts: PurchaseRowFacts = {
                  code: current.code,
                  vendor: item.vendor_name,
                  total: `${current.terms.total_cost} ${current.terms.currency}`,
                  status: current.status,
                  bin: item.bin_name,
                  part: item.part_name,
                  item: purchaseQueueDetail({
                    partName: item.part_name,
                    quantity: current.terms.stock_units,
                    unit: item.part_unit,
                  }),
                };
                return (
                  <li
                    key={item.id}
                    className="parts-result-item purchase-choice"
                  >
                    {!orders &&
                      prepare &&
                      (item.allocation_remaining ?? 0) > 0 && (
                        <Checkbox
                          className="purchase-pick"
                          isSelected={picked.includes(item.id)}
                          onChange={(selected) =>
                            setPicked((current) =>
                              selected
                                ? [...current, item.id]
                                : current.filter((id) => id !== item.id),
                            )
                          }
                        >
                          <span className="sr-only">
                            {current.code} {item.part_name}
                          </span>
                        </Checkbox>
                      )}
                    <button
                      title={purchaseRowTitle(facts)}
                      aria-current={item.id === openRow ? "true" : undefined}
                      data-purchase-row={item.id}
                      className="parts-result-btn purchase-row"
                      type="button"
                      onClick={(event) => {
                        clearStockAlert();
                        edit(null);
                        setAllocation(null);
                        openAllocated(undefined);
                        setLegacyOrder(undefined);
                        openedFrom(event.currentTarget, item.id);
                        setSelected(item.id);
                        setConfirmedVersion(undefined);
                        setOpen(true);
                        heading.current?.focus();
                      }}
                    >
                      <PurchaseRowLines
                        kind={orders ? "order" : "request"}
                        {...facts}
                      />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {online && queue?.next && moreFailed && (
            <p role="alert">{t("web.purchases.moreFailed")}</p>
          )}
          {online && queue?.next && (
            <button
              type="button"
              className="purchase-link"
              disabled={busy}
              onClick={() => void more()}
            >
              {moreFailed ? t("web.comments.retry") : t("web.cost.showMore")}
            </button>
          )}
        </section>
        <ListDivider />
        {pane === "none" && online && missing && (
          <div className="purchase-record">
            <section className="parts-detail-pane purchase-detail purchase-stack">
              <button
                className="purchase-link purchase-back"
                type="button"
                onClick={() => {
                  setOpen(false);
                  returnFocus();
                }}
              >
                {t("web.purchases.backToPurchases")}
              </button>
              <p role="alert">
                {missing === "refused"
                  ? t("web.report-combined.problem.gone")
                  : t("web.purchases.recordFailed")}
              </p>
              <div>
                <TryAgain
                  busy={retrying}
                  onClick={() => {
                    setRetrying(true);
                    setReload((n) => n + 1);
                  }}
                />
              </div>
            </section>
          </div>
        )}
        {pane === "none" &&
          !missing &&
          online &&
          queue &&
          !failed &&
          !matches.length && (
            <div className="purchase-standby">
              <Icon id={narrowed ? "search" : "receipt"} size={24} />
              <h2 className="hum-type-title-page">
                {matchingAllocations.length
                  ? t("web.purchases.chooseOrder")
                  : narrowed
                    ? w.noMatches
                    : orders
                      ? t("web.purchases.noOrders")
                      : t("web.purchases.noRequests")}
              </h2>
              {!matchingAllocations.length &&
                (narrowed ? (
                  <button
                    type="button"
                    className="hum-btn hum-btn--secondary"
                    onClick={clearFilters}
                  >
                    {t("web.purchases.reset")}
                  </button>
                ) : orders ? (
                  <button
                    type="button"
                    className="hum-btn hum-btn--secondary"
                    onClick={() => setOrders(false)}
                  >
                    {w.requests} <Icon id="chevron-right" size={14} />
                  </button>
                ) : canCreate ? (
                  <button
                    type="button"
                    className="hum-btn"
                    onClick={(event) => startRequest(event.currentTarget)}
                  >
                    <Icon id="plus" size={16} /> {w.newRequest}
                  </button>
                ) : null)}
            </div>
          )}
        {pane === "allocated" && allocated && (
          <LiveAllocatedOrder
            key={allocated}
            site={site.id}
            zone={site.time_zone}
            id={allocated}
            online={online}
            close={() => {
              if (onHome && allocated === allocatedId && !opener.current) {
                onHome();
                return;
              }
              openAllocated(undefined);
              returnFocus();
            }}
            onReceiving={() => void refreshRows(allocated)}
            onOpenRequest={onOpenRequest}
            onOpenJob={onOpenJob}
            onSaved={() => {
              setQueue(undefined);
              refreshAllocatedQueue((n) => n + 1);
            }}
          />
        )}
        {pane === "allocation" && prepare && !failed && (
          <LivePurchaseAllocations
            key={site.id}
            site={site.id}
            online={online}
            sources={allocationSources ?? []}
            loading={online && allocationSources === undefined}
            refresh={() => {
              refreshAllocation((n) => n + 1);
            }}
            onBack={() => {
              setAllocation(null);
              returnFocus();
            }}
            onSaved={(id) => {
              openAllocated(id);
              setAllocation(null);
              setPicked([]);
              setNotice(w.allocationSaved);
              setReload((n) => n + 1);
            }}
          />
        )}
        {pane === "stock-alert" && (
          <section className="purchase-record purchase-detail purchase-stack">
            <p role="status">
              {alertUnavailable ? w.denied : replenishmentWords.loading()}
            </p>
            {!alertUnavailable && (
              <dl>
                {replenishmentRows().map(([label]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>…</dd>
                  </div>
                ))}
              </dl>
            )}
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={onReturnToInbox}
            >
              {w.back}
            </button>
          </section>
        )}
        {pane === "draft" && parts && editor && (
          <LivePurchaseDraft
            key={editor === "new" ? `new:${activeAlert ?? ""}` : editor.id}
            site={site}
            parts={parts}
            jobs={jobs}
            record={editor === "new" ? undefined : editor}
            before={editor === "new" ? undefined : (quote ?? undefined)}
            suggestion={suggestion ?? undefined}
            alertId={activeAlert}
            offline={!online}
            onOpenRequest={onOpenRequest}
            onOpenJob={onOpenJob}
            onCancel={
              activeAlert && onReturnToInbox
                ? onReturnToInbox
                : () => {
                    edit(null);
                    returnFocus();
                  }
            }
            onSave={(saved) => {
              if (activeAlert && onReturnToInbox) {
                onReturnToInbox();
                return;
              }
              edit(null);
              setSelected(saved.id);
              clearFilters();
              setOpen(true);
              setQueue(
                (current) =>
                  current && {
                    ...current,
                    rows: [
                      saved,
                      ...current.rows.filter((item) => item.id !== saved.id),
                    ],
                  },
              );
              setNotice(w.saved);
            }}
          />
        )}
        {pane === "legacy-order" && legacyId && (
          <PurchaseOrderPage
            key={legacyId}
            id={legacyId}
            commentId={null}
            site={site}
            viewer={viewer}
            online={online}
            embedded
            onReceiving={() => void refreshRows(legacyId)}
            onOpenRequest={onOpenRequest}
            onOpenJob={onOpenJob}
            onBack={() => {
              setLegacyOrder(undefined);
              if (orders) setOpen(false);
              returnFocus();
            }}
          />
        )}
        {pane === "record" && row && quote && (
          <div className="purchase-record">
            <section className="parts-detail-pane purchase-detail purchase-stack">
              <button
                className="purchase-link purchase-back"
                type="button"
                onClick={() => {
                  setOpen(false);
                  setConfirmedVersion(undefined);
                  returnFocus();
                }}
              >
                {t("web.purchases.backToPurchases")}
              </button>
              <header className="purchase-section purchase-summary">
                <div className="purchase-overline">
                  <SectionMenu
                    scope=".purchase-detail"
                    headings="h2.hum-type-title-section,h3.hum-type-title-section"
                  />

                  {quote.code && <span className="wo-code">{quote.code}</span>}
                  <PurchaseBadge state={quote.status}>
                    {w[quote.status]}
                  </PurchaseBadge>
                  <small>
                    {site.name} · {w.version} {quote.version}
                  </small>
                </div>
                <div className="purchase-subject">
                  <h2
                    className="hum-type-title-page"
                    ref={heading}
                    tabIndex={-1}
                  >
                    {quote.code && (
                      <span className="sr-only">{quote.code} · </span>
                    )}
                    {orders ? row.vendor_name : row.part_name}
                  </h2>
                  <p>{orders ? row.part_name : row.vendor_name}</p>
                </div>
                <div className="purchase-price">
                  <span>{w.total}</span>
                  <strong>
                    {quote.terms.total_cost} <small>{quote.currency}</small>
                  </strong>
                </div>
              </header>
              <PurchaseSummaryTerms
                quote={quote}
                destination={
                  row.destination
                    ? {
                        label: directPurchaseCopy.label(
                          row.destination.line_kind,
                        ),
                        value: purchaseDestinationLabel(row.destination),
                      }
                    : { label: w.bin, value: row.bin_name ?? w.unknown }
                }
              />
              {row.jobs.length || row.order ? (
                <div className="purchase-links">
                  {row.jobs.map((job) => (
                    <p key={job.work_order_id}>
                      {onOpenJob && (job.code || job.title) ? (
                        <button
                          className="purchase-link"
                          type="button"
                          onClick={() => onOpenJob(job.work_order_id)}
                        >
                          {purchaseJobLabel(job)}
                        </button>
                      ) : (
                        purchaseJobLabel(job)
                      )}{" "}
                      · {w.jobUnits} {job.units}
                    </p>
                  ))}
                  {row.order && (
                    <button
                      type="button"
                      className="purchase-link"
                      onClick={() => {
                        setLegacyOrder(row.order?.id);
                      }}
                    >
                      {orders ? (
                        w.activity
                      ) : row.order.code ? (
                        <>
                          <span className="wo-code">{row.order.code}</span> ·{" "}
                          {row.vendor_name}
                        </>
                      ) : (
                        w.order
                      )}
                    </button>
                  )}
                </div>
              ) : null}
              {row.allocation_orders?.map((order) => (
                <button
                  key={order.id}
                  type="button"
                  className="purchase-link"
                  onClick={() => openAllocated(order.id)}
                >
                  {order.code && (
                    <>
                      <span className="wo-code">{order.code}</span> ·{" "}
                    </>
                  )}
                  {order.vendor_name} · {w[order.status]}
                </button>
              ))}
              {prepare &&
                !orders &&
                row.status === "approved" &&
                !row.order &&
                ((row.allocation_remaining ?? 0) > 0 ? (
                  <button
                    type="button"
                    className="hum-btn"
                    onClick={(event) => {
                      opener.current = event.currentTarget;
                      setAllocation([row.id]);
                    }}
                  >
                    {w.split} · {w.remaining} {row.allocation_remaining}
                  </button>
                ) : (
                  <p>{w.noBalance}</p>
                ))}
              {confirm && <p>{t("web.purchases.confirmExternalDispatch")}</p>}
              {(commands.some((action) => available.includes(action)) ||
                (prepare && parts && orders && available.includes("edit"))) && (
                <footer className="purchase-actions purchase-line">
                  <strong>
                    {w.total} · {quote.terms.total_cost} {quote.currency}
                  </strong>
                  <div className="purchase-line">
                    {confirm && (
                      <button
                        type="button"
                        className="hum-btn hum-btn--secondary"
                        onClick={() => setConfirmedVersion(undefined)}
                      >
                        {w.cancel}
                      </button>
                    )}
                    {prepare &&
                      parts &&
                      orders &&
                      available.includes("edit") && (
                        <button
                          type="button"
                          className="hum-btn"
                          onClick={(event) => {
                            opener.current = event.currentTarget;
                            edit(row);
                          }}
                        >
                          {w.edit}
                        </button>
                      )}
                    {commands
                      .filter((action) => available.includes(action))
                      .map((action) => (
                        <button
                          className={
                            action === "reject"
                              ? "hum-btn hum-btn--secondary"
                              : "hum-btn"
                          }
                          disabled={busy}
                          key={action}
                          type="button"
                          onClick={() => {
                            if (action === "dispatch" && !confirm)
                              setConfirmedVersion(versionKey);
                            else void act(row, action);
                          }}
                        >
                          {action === "dispatch" && confirm
                            ? w.confirm
                            : w[action]}
                        </button>
                      ))}
                  </div>
                </footer>
              )}
            </section>
          </div>
        )}
      </div>
      <div role="status" className="purchase-notice">
        {notice}
      </div>
    </main>
  );
}
