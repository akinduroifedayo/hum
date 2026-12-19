import { t } from "@hum/i18n/session";
import {
  type PartSummary,
  type PartUsageMode,
  type PartUsageMovement,
  type PartUsagePage,
  parsePartsError,
  parsePartUsage,
  partMovementCostLabel,
  partUsagePath,
  partUsagePeriod,
  type SuggestedUsageScope,
  siteDayTime,
} from "@hum/session";
import {
  type ReactNode,
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
} from "react";
import { createCaller, humFetch } from "../api-call.ts";
import { ActivityKindSelect } from "../audit/RecordActivity.tsx";
import "./opening-balance-activity.css";

const read = createCaller(humFetch, parsePartsError);

function kindName(value: string | null) {
  if (value === "all") return t("session.partUsage.all");
  if (value === "usage") return t("session.partUsage.usage");
  return t("session.partUsage.activity");
}

function MovementRow({
  row,
  zone,
  unit,
  onOpenWorkOrder,
}: {
  row: PartUsageMovement;
  zone: string;
  unit: string;
  onOpenWorkOrder?: (id: string, link: HTMLButtonElement) => void;
}) {
  const original = row.originalIssue;
  const happened = siteDayTime(row.madeAt, zone);
  const posted = siteDayTime(row.postedAt, zone);
  const signedQuantity =
    row.kind === "issue" ? `−${row.quantity}` : row.quantity;
  return (
    <details className="opening-balance-row" id={`part-movement-${row.id}`}>
      <summary>
        <strong>{t(`session.partUsage.${row.kind}`)}</strong>
        <time dateTime={row.madeAt}>{happened}</time>
        <span>
          {signedQuantity} {unit} · {row.place} / {row.bin}
        </span>
      </summary>
      <div className="opening-balance-detail">
        {row.workOrderCode &&
          (row.workOrderId && onOpenWorkOrder ? (
            <div>
              <button
                type="button"
                className="hum-btn"
                onClick={(event) => {
                  if (row.workOrderId)
                    onOpenWorkOrder(row.workOrderId, event.currentTarget);
                }}
              >
                {row.workOrderCode}
              </button>
            </div>
          ) : (
            <div>{row.workOrderCode}</div>
          ))}
        {row.assetName && <div>{row.assetName}</div>}
        {row.kind !== "receipt" && row.sourceRef && <div>{row.sourceRef}</div>}
        {original && (
          <details>
            <summary>{t("session.partUsage.originalIssue")}</summary>
            <div>
              <time dateTime={original.madeAt}>
                {siteDayTime(original.madeAt, zone)}
              </time>
              {" · "}
              {original.quantity} {unit}
            </div>
            {original.amount !== null && original.currency && (
              <div>
                {t("session.partUsage.postedCost")} {original.amount}{" "}
                {original.currency}
              </div>
            )}
          </details>
        )}
        {row.amount !== null && row.currency && (
          <dl className="opening-balance-amounts">
            <div>
              <dt>{partMovementCostLabel(row)}</dt>
              <dd>
                {row.amount} {row.currency}
              </dd>
            </div>
          </dl>
        )}
        {happened !== posted && (
          <div>{t("session.partUsage.posted", { time: posted })}</div>
        )}
        {row.countedInId && <div>{t("session.partUsage.counted")}</div>}
        {row.pending && <div>{t("session.partUsage.pending")}</div>}
      </div>
    </details>
  );
}

export function PartMovementActivity({
  site,
  part,
  zone,
  online,
  onSignedOut,
  onOpenWorkOrder,
  suggestedUsage,
  children,
}: {
  site: string;
  part: PartSummary;
  zone: string;
  online: boolean;
  onSignedOut: () => void;
  onOpenWorkOrder?: (id: string, link: HTMLButtonElement) => void;
  suggestedUsage?: SuggestedUsageScope;
  children: ReactNode;
}) {
  const [mode, setMode] = useState<PartUsageMode | null>(
    suggestedUsage ? "usage" : null,
  );
  const [room, setRoom] = useState(
    suggestedUsage?.room ?? part.storerooms[0]?.id ?? "",
  );
  const [from, setFrom] = useState(suggestedUsage?.from ?? "");
  const [through, setThrough] = useState(suggestedUsage?.through ?? "");
  const [loaded, setLoaded] = useState<{
    path: string;
    page: PartUsagePage;
    at: string;
  } | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const fields = useId();
  const abort = useRef<AbortController | null>(null);
  const period =
    suggestedUsage &&
    from === suggestedUsage.from &&
    through === suggestedUsage.through
      ? { from: suggestedUsage.start, until: suggestedUsage.end }
      : partUsagePeriod(from, through, zone);
  const scope =
    mode && period && room ? { mode, storeroom: room, ...period } : null;
  const path = scope ? partUsagePath(site, part.id, scope) : null;
  const view = loaded?.path === path ? loaded : null;

  useEffect(() => {
    return () => abort.current?.abort();
  }, []);

  function resetRequest() {
    abort.current?.abort();
    setFailure(null);
    setLoading(false);
    setLoaded(null);
  }

  const loadSuggestion = useEffectEvent(() => {
    void load();
  });
  useEffect(() => {
    if (suggestedUsage) loadSuggestion();
  }, [suggestedUsage]);

  async function load(older = false) {
    if (!scope || !path || !online) return;
    const cursor = older ? view?.page.nextCursor : null;
    const request = new AbortController();
    abort.current?.abort();
    abort.current = request;
    setFailure(null);
    setLoading(true);
    const result = await read(
      partUsagePath(site, part.id, scope, cursor ?? undefined),
      { method: "GET", signal: request.signal },
      parsePartUsage,
    );
    if (request.signal.aborted) return;
    setLoading(false);
    if (!result.ok) {
      const { error } = result.error;
      if (error === "signed_out" || error === "session_ended") onSignedOut();
      if (error !== "no_connection") setLoaded(null);
      setFailure(t("session.partUsage.unavailable"));
      return;
    }
    const page = result.value;
    setLoaded({
      path,
      page: {
        ...page,
        movements:
          cursor && view
            ? [...view.page.movements, ...page.movements]
            : page.movements,
      },
      at: new Date().toISOString(),
    });
  }

  return (
    <>
      <section aria-label={t("session.partUsage.stockMovements")}>
        <ActivityKindSelect
          kind={mode}
          kinds={["all", "usage"]}
          kindName={kindName}
          label={kindName}
          onChange={(value) => {
            resetRequest();
            setMode(value === "all" || value === "usage" ? value : null);
          }}
        />
      </section>
      {mode === null ? (
        children
      ) : (
        <div className="opening-balance-activity">
          {part.storerooms.length === 0 ? (
            <p>{t("session.partUsage.unplaced")}</p>
          ) : (
            <form
              className="part-usage-fields"
              onSubmit={(event) => {
                event.preventDefault();
                if (!period) setFailure(t("session.partUsage.invalidPeriod"));
                else void load();
              }}
            >
              <div className="parts-field">
                <label htmlFor={`${fields}-storeroom`}>
                  {t("session.partUsage.place")}
                </label>
                <select
                  id={`${fields}-storeroom`}
                  value={room}
                  onChange={(event) => {
                    resetRequest();
                    setRoom(event.target.value);
                  }}
                >
                  {part.storerooms.map((storeroom) => (
                    <option key={storeroom.id} value={storeroom.id}>
                      {storeroom.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="parts-field">
                <label htmlFor={`${fields}-from`}>
                  {t("session.partUsage.from")}
                </label>
                <input
                  id={`${fields}-from`}
                  required
                  type="date"
                  value={from}
                  onChange={(event) => {
                    resetRequest();
                    setFrom(event.target.value);
                  }}
                />
              </div>
              <div className="parts-field">
                <label htmlFor={`${fields}-through`}>
                  {t("session.partUsage.through")}
                </label>
                <input
                  id={`${fields}-through`}
                  required
                  type="date"
                  value={through}
                  onChange={(event) => {
                    resetRequest();
                    setThrough(event.target.value);
                  }}
                />
              </div>
              <button
                type="submit"
                className="hum-btn hum-btn--secondary"
                disabled={!online || loading}
              >
                {t("session.partUsage.show")}
              </button>
            </form>
          )}
          {loading && (
            <div role="status">{t("session.openingBalance.loading")}</div>
          )}
          {failure && <div role="status">{failure}</div>}
          {!online && (
            <div role="status">
              {view
                ? t("session.partUsage.cached", {
                    time: siteDayTime(view.at, zone),
                  })
                : t("session.openingBalance.offline")}
            </div>
          )}
          {view && (
            <>
              {mode === "usage" && (
                <dl className="opening-balance-amounts part-usage-totals">
                  {[
                    [t("session.partUsage.issued"), view.page.usage.issued],
                    [t("session.partUsage.returned"), view.page.usage.returned],
                    [t("session.partUsage.netUsed"), view.page.usage.netUsed],
                  ].map(([label, value]) => (
                    <div key={label}>
                      <dt>{label}</dt>
                      <dd>
                        {value} {part.stock_unit}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
              {view.page.movements.length === 0 && (
                <p>{t("session.partUsage.empty")}</p>
              )}
              {view.page.movements.map((row) => (
                <MovementRow
                  key={`${row.kind}/${row.id}`}
                  row={row}
                  zone={zone}
                  unit={part.stock_unit}
                  onOpenWorkOrder={onOpenWorkOrder}
                />
              ))}
              {view.page.nextCursor && online && (
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  disabled={loading}
                  onClick={() => void load(true)}
                >
                  {t("session.partUsage.older")}
                </button>
              )}
            </>
          )}
        </div>
      )}
    </>
  );
}
