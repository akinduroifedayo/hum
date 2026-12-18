import { t } from "@hum/i18n/web";
import {
  type PurchaseOrderRecord,
  type PurchaseRequestRecord,
  parsePurchaseRequests,
  parsePurchaseResponse,
  purchaseCommand,
  purchaseRequestsPath,
  purchaseCopy as w,
} from "@hum/session";
import { useEffect, useRef, useState } from "react";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { createCaller, humFetch } from "./api-call.ts";
import { LivePurchaseDraft } from "./LivePurchaseDraft.tsx";
import { PurchaseRecordTerms } from "./Purchases.tsx";
import type { PartsApi } from "./parts-api.ts";
import type { WorkOrdersApi } from "./work-orders-api.ts";

const call = createCaller(humFetch, () => null);
const commands = ["reject", "approve", "create", "dispatch"] as const;

export function LivePurchases({
  site,
  online,
  onOpenOrder,
  initialId,
  prepare,
  parts,
  jobs,
}: {
  site: { id: string; name: string; currency: string; time_zone: string };
  online: boolean;
  onOpenOrder: (order: string) => void;
  initialId?: string | undefined;
  prepare: boolean;
  parts: PartsApi | undefined;
  jobs: WorkOrdersApi | undefined;
}) {
  const [queue, setQueue] =
    useState<ReturnType<typeof parsePurchaseRequests>>();
  const [orders, setOrders] = useState(false);
  const [query, setQuery] = useState("");
  const [editor, edit] = useState<"new" | PurchaseRequestRecord | null>(null);
  const [selected, setSelected] = useState(initialId);
  const [open, setOpen] = useState(initialId !== undefined);
  const [reload, setReload] = useState(0);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmedVersion, setConfirmedVersion] = useState<string>();
  const [notice, setNotice] = useState("");
  const opener = useRef<HTMLButtonElement | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const write = useRef<AbortController | null>(null);
  const root = purchaseRequestsPath(site.id);
  const rows = queue?.rows.filter((row) => !orders || row.order) ?? [];
  const matches = rows.filter((row) =>
    [row.id, row.order?.id, row.part_name, row.vendor_name]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  const row =
    matches.find((candidate) => candidate.id === selected) ?? matches[0];
  const version = orders ? row?.order : row;
  const versionKey = version ? `${version.id}:${version.version}` : undefined;
  const confirm = versionKey !== undefined && confirmedVersion === versionKey;

  const quote: PurchaseOrderRecord | null =
    row && version
      ? {
          id: version.id,
          site_id: site.id,
          version: version.version,
          status: version.status,
          part: row.part_name,
          vendor: row.vendor_name,
          currency: version.terms.currency,
          lead_days: version.terms.lead_time_days,
          terms: version.terms,
        }
      : null;
  const available = row && (orders || !row.order) ? row.available_actions : [];

  useEffect(() => () => write.current?.abort(), []);
  useEffect(() => {
    if (!online) {
      setQueue(undefined);
      edit(null);
      setConfirmedVersion(undefined);
      return;
    }
    const abort = new AbortController();
    async function load() {
      const result = await call(
        root,
        { method: "GET", signal: abort.signal },
        (body) => parsePurchaseRequests(body, site.id),
      );
      if (abort.signal.aborted) return;
      if (!result.ok || !initialId) {
        setQueue(result.ok ? result.value : undefined);
        setFailed(!result.ok);
        return;
      }
      const request = await call(
        `${root}/${encodeURIComponent(initialId)}`,
        { method: "GET", signal: abort.signal },
        (body) => parsePurchaseResponse(body, site.id, initialId),
      );
      if (abort.signal.aborted) return;
      setFailed(!request.ok);
      setQueue(
        request.ok
          ? {
              rows: [
                request.value,
                ...result.value.rows.filter((row) => row.id !== initialId),
              ],
              next: result.value.next,
            }
          : undefined,
      );
      if (request.ok) setOrders(request.value.order !== null);
    }
    void load();
    return () => abort.abort();
  }, [root, site.id, online, reload, initialId]);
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
      setQueue(undefined);
      setFailed(true);
      return;
    }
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

  return (
    <main className="purchase purchase-live">
      <div
        className={`purchase-body${(open && quote) || editor ? " open" : ""}`}
      >
        <section
          className="parts-list-pane purchase-queue"
          aria-label={w.title}
        >
          <div className="parts-list-head">
            <h1 className="hum-type-title-page">{w.title}</h1>
            {prepare && parts && online && queue && !orders && (
              <button
                type="button"
                className="hum-btn"
                onClick={() => {
                  edit("new");
                  setConfirmedVersion(undefined);
                }}
              >
                {w.newRequest}
              </button>
            )}
          </div>
          <div className="purchase-queue-controls">
            <p>{site.name}</p>
            <SegmentedControl
              aria-label={w.title}
              selectedKeys={[orders ? "orders" : "requests"]}
              onSelectionChange={(keys) => {
                edit(null);
                setOrders(keys.has("orders"));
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
            <input
              className="parts-search-input"
              type="search"
              aria-label={w.search}
              placeholder={w.search}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setConfirmedVersion(undefined);
              }}
            />
          </div>
          {!online ? (
            <p role="status">{w.live}</p>
          ) : failed ? (
            <div className="parts-empty-state">
              <p role="alert">{w.denied}</p>
              <button
                type="button"
                className="purchase-link"
                onClick={() => {
                  setFailed(false);
                  setReload((n) => n + 1);
                }}
              >
                {w.retry}
              </button>
            </div>
          ) : !queue ? (
            <p role="status">{t("web.purchases.loadingOrder")}</p>
          ) : !matches.length ? (
            <div className="parts-empty-state">
              {rows.length ? w.noMatches : w.empty}
              {query && (
                <button
                  type="button"
                  className="purchase-link"
                  onClick={() => setQuery("")}
                >
                  {w.clear}
                </button>
              )}
            </div>
          ) : (
            <ul className="parts-results">
              {matches.map((item) => {
                const current = orders ? item.order : item;
                if (!current) return null;
                return (
                  <li key={item.id} className="parts-result-item">
                    <button
                      aria-current={item.id === row?.id ? "true" : undefined}
                      className="parts-result-btn purchase-row"
                      type="button"
                      onClick={(event) => {
                        edit(null);
                        opener.current = event.currentTarget;
                        setSelected(item.id);
                        setConfirmedVersion(undefined);
                        setOpen(true);
                        heading.current?.focus();
                      }}
                    >
                      <span className="purchase-line">
                        <span className="parts-result-name">
                          {item.vendor_name}
                        </span>
                        <span className="parts-result-avail">
                          {current.terms.total_cost} {current.terms.currency}
                        </span>
                      </span>
                      <span className="parts-result-meta">
                        <span>{current.id}</span>{" "}
                        <span>{w[current.status]}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {online && queue?.next && (
            <button
              type="button"
              className="purchase-link"
              disabled={busy}
              onClick={() => void more()}
            >
              {t("web.cost.showMore")}
            </button>
          )}
        </section>
        {online && prepare && parts && editor && (
          <LivePurchaseDraft
            key={editor === "new" ? editor : editor.id}
            site={site}
            parts={parts}
            jobs={jobs}
            record={editor === "new" ? undefined : editor}
            before={editor === "new" ? undefined : (quote ?? undefined)}
            onCancel={() => edit(null)}
            onSave={(saved) => {
              edit(null);
              setSelected(saved.id);
              setQuery("");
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
        {!editor && online && row && quote && (
          <div className="purchase-record">
            <section className="parts-detail-pane purchase-detail purchase-stack">
              <button
                className="purchase-link purchase-back"
                type="button"
                onClick={() => {
                  setOpen(false);
                  setConfirmedVersion(undefined);
                  requestAnimationFrame(() => opener.current?.focus());
                }}
              >
                {t("web.purchases.backToPurchases")}
              </button>
              <header className="purchase-section">
                <small>
                  {site.name} · {quote.id} · {w.version} {quote.version}
                </small>
                <h2 className="hum-type-title-page" ref={heading} tabIndex={-1}>
                  {row.part_name}
                </h2>
                <span className="purchase-badge" data-state={quote.status}>
                  {w[quote.status]}
                </span>
              </header>
              <section className="purchase-section">
                <p>
                  {w.bin} · {row.part_bin_id}
                </p>
                {row.jobs.map((job) => (
                  <p key={job.work_order_id}>
                    {job.work_order_id} · {w.jobUnits} {job.units}
                  </p>
                ))}
                {row.order && (
                  <button
                    type="button"
                    className="purchase-link"
                    onClick={() => {
                      if (row.order) onOpenOrder(row.order.id);
                    }}
                  >
                    {orders ? w.activity : w.order}
                  </button>
                )}
              </section>
              <PurchaseRecordTerms quote={quote} />
              {confirm && <p>{t("web.purchases.confirmExternalDispatch")}</p>}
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
                  {prepare && parts && orders && available.includes("edit") && (
                    <button
                      type="button"
                      className="hum-btn"
                      onClick={() => edit(row)}
                    >
                      {w.edit}
                    </button>
                  )}
                  {commands
                    .filter((action) => available.includes(action))
                    .map((action) => (
                      <button
                        className="hum-btn"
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
