import { t } from "@hum/i18n/session";
import {
  type OpeningBalanceBatch,
  openingBalanceActivityPath,
  openingBalanceDate,
  openingBalanceFormats,
  type PartSummary,
  parseOpeningBalanceActivity,
  parsePartsError,
} from "@hum/session";
import { useEffect, useState, useSyncExternalStore } from "react";
import { createCaller, humFetch, writeSignal } from "../api-call.ts";
import type { PartsApi } from "../parts-api.ts";
import "./opening-balance-activity.css";

const read = createCaller(humFetch, parsePartsError);

export function OpeningBalanceActivity({
  api,
  siteId,
  part,
  online,
  timeZone,
  onSignedOut,
  onDetailLoaded,
}: {
  api: PartsApi;
  siteId: string;
  part: PartSummary;
  online: boolean;
  timeZone: string | undefined;
  onSignedOut: () => void;
  onDetailLoaded: (part: PartSummary) => void;
}) {
  const partId = part.id;
  const [batches, setBatches] = useState<readonly OpeningBalanceBatch[] | null>(
    null,
  );
  const [status, setStatus] = useState<
    "loading" | "ready" | "failed" | "offline" | "denied"
  >("loading");
  const [reload, setReload] = useState(0);
  const writes = useSyncExternalStore(
    writeSignal.subscribe,
    writeSignal.current,
  );

  useEffect(() => {
    const refresh = () => setReload((value) => value + 1);
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, []);

  useEffect(() => {
    if (!online) return;
    const abort = new AbortController();
    setStatus("loading");
    void read(
      openingBalanceActivityPath(siteId, partId),
      { method: "GET", signal: abort.signal },
      (body) => parseOpeningBalanceActivity(body, siteId, partId),
    ).then(async (result) => {
      if (abort.signal.aborted) return;
      if (!result.ok) {
        const { error } = result.error;
        if (error === "no_connection") {
          setStatus("offline");
          return;
        }
        setBatches(null);
        if (error === "signed_out" || error === "session_ended") {
          setStatus("denied");
          onSignedOut();
        } else {
          setStatus(
            error === "role_refused" || error === "not_found"
              ? "denied"
              : "failed",
          );
        }
        return;
      }
      setBatches(result.value);
      setStatus("ready");
      const detail = await api.detail(siteId, partId);
      if (!abort.signal.aborted && detail.ok) onDetailLoaded(detail.value.part);
    });
    return () => abort.abort();
  }, [
    api,
    online,
    onDetailLoaded,
    onSignedOut,
    partId,
    reload,
    siteId,
    writes,
  ]);

  if (status === "denied") return null;
  const offline = !online || status === "offline";
  if (!online && !batches?.length)
    return (
      <div className="opening-balance-status" role="status">
        {t("session.openingBalance.offline")}
      </div>
    );
  if (online && (status === "failed" || (offline && !batches?.length)))
    return (
      <div className="opening-balance-status" role="status">
        {t("session.openingBalance.failed")}
        <button
          className="hum-btn hum-btn--secondary"
          onClick={() => setReload(reload + 1)}
          type="button"
        >
          {t("session.openingBalance.retry")}
        </button>
      </div>
    );
  if (!batches && status === "loading")
    return (
      <div className="opening-balance-status" role="status">
        {t("session.openingBalance.loading")}
      </div>
    );
  if (!batches?.length) return null;

  return (
    <div className="opening-balance-activity">
      {offline && <div role="status">{t("session.openingBalance.cached")}</div>}
      <div className="part-panel part-movements">
        {batches.map((batch) => {
          const { money, quantity } = openingBalanceFormats(batch.currency);
          return (
            <details className="opening-balance-row" key={batch.id}>
              <summary>
                <strong>{t("session.openingBalance.title")}</strong>
                <time dateTime={batch.postedAt}>
                  {openingBalanceDate(batch.postedAt, timeZone)}
                </time>
              </summary>
              <div className="opening-balance-detail">
                <dl className="opening-balance-amounts">
                  <div>
                    <dt>{t("session.openingBalance.value")}</dt>
                    <dd>{money(batch.siteOpeningValue)}</dd>
                  </div>
                  <div>
                    <dt>{t("session.openingBalance.average")}</dt>
                    <dd>{money(batch.averagePerStockUnit)}</dd>
                  </div>
                </dl>
                {batch.storerooms.map((room) => (
                  <div key={room.id}>
                    <h3>{room.name}</h3>
                    {room.bins.map((bin) => (
                      <div className="opening-balance-bin" key={bin.id}>
                        <h4>{bin.name}</h4>
                        <ul>
                          {bin.lines.map((line) => (
                            <li
                              className="opening-balance-equation"
                              key={line.id}
                            >
                              {t("session.openingBalance.line", {
                                quantity: t("session.openingBalance.quantity", {
                                  quantity: quantity(line.quantity),
                                  unit: part.stock_unit,
                                }),
                                cost: money(line.unitCost),
                                value: money(line.value),
                              })}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </details>
          );
        })}
      </div>
    </div>
  );
}
