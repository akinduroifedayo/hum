import { t } from "@hum/i18n/web";
import {
  dayIn,
  type PurchaseServiceDate,
  purchaseCopy,
  directPurchaseCopy as words,
} from "@hum/session";
import { useEffect, useRef, useState } from "react";
import { createCaller, humFetch } from "./api-call.ts";
import { Row } from "./asset-types/TypeDialogs.tsx";
import { PurchaseWarning } from "./PurchaseRecordParts.tsx";
import type { PurchaseHold } from "./purchase-read.ts";
import { purchaseDay } from "./purchase-record.ts";

const call = createCaller(humFetch, () => null);
export function ServiceVendorDate({
  path,
  saved,
  dispatched,
  editable,
  hold,
  zone,
  refresh,
}: {
  path: string;
  saved: PurchaseServiceDate | null;
  dispatched: boolean;
  editable: boolean;
  hold?: PurchaseHold | undefined;
  zone: string;
  refresh: () => void;
}) {
  const [draft, setDraft] = useState(saved?.vendor_date ?? "");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState<"save" | "remove">();
  const [failed, setFailed] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  async function record(date: string | null) {
    if (!editable || hold || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(date ? "save" : "remove");
    setFailed(false);
    const answer = await call(
      path,
      {
        method: "PUT",
        body: { vendor_date: date, version: saved?.version ?? 0 },
        signal: controller.signal,
      },
      () => null,
    );
    if (controller.signal.aborted) return;
    pending.current = null;
    setBusy(undefined);
    if (!answer.ok) setFailed(true);
    else {
      setEditing(false);
      refresh();
    }
  }

  const locked = !!busy || !!hold;
  const day = (at: string) => purchaseDay(dayIn(zone, new Date(at)));
  const checking = hold === "checking";
  const spinner = <span className="hum-spinner" aria-hidden="true" />;
  return (
    <div className="purchase-panel-body">
      <p>{dispatched ? purchaseCopy.dispatched : words.waitingDispatch}</p>
      {saved?.vendor_date ? (
        <p>
          {words.vendorDate} · {purchaseDay(saved.vendor_date)}
        </p>
      ) : (
        <p>
          {words.waitingDate}
          {saved && ` · ${words.dateRemoved} · ${day(saved.updated_at)}`}
        </p>
      )}
      {editable && editing && (
        <div className="purchase-entry-row">
          <Row label={words.vendorDate}>
            {(control) => (
              <input
                {...control}
                className="hum-input at-input"
                type="date"
                readOnly={locked}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
              />
            )}
          </Row>
        </div>
      )}
      {failed && (
        <div role="alert">
          <PurchaseWarning>{t("web.purchases.dateFailed")}</PurchaseWarning>
        </div>
      )}
      {editable && (
        <div className="purchase-panel-actions">
          {!editing && (
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={locked}
              aria-busy={checking || undefined}
              onClick={() => setEditing(true)}
            >
              {saved?.vendor_date ? purchaseCopy.edit : words.addDate}
            </button>
          )}
          {saved?.vendor_date && (
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={locked}
              aria-busy={busy === "remove" || checking || undefined}
              onClick={() => void record(null)}
            >
              {busy === "remove" && spinner}
              {words.removeDate}
            </button>
          )}
          {editing && (
            <button
              type="button"
              className="hum-btn"
              disabled={locked || !draft}
              aria-busy={busy === "save" || (checking && !!draft) || undefined}
              onClick={() => void record(draft)}
            >
              {busy === "save" && spinner}
              {words.saveDate}
            </button>
          )}
        </div>
      )}
      {saved?.activity?.length ? (
        <>
          <h4>{purchaseCopy.activity}</h4>
          {saved.activity.map((entry) => (
            <p key={entry.version}>
              {day(entry.at)} ·{" "}
              {entry.vendor_date
                ? `${words.vendorDate} · ${purchaseDay(entry.vendor_date)}`
                : words.dateRemoved}
            </p>
          ))}
        </>
      ) : null}
    </div>
  );
}
