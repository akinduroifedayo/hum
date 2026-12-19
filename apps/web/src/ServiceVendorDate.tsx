import {
  dayIn,
  type PurchaseServiceDate,
  purchaseCopy,
  directPurchaseCopy as words,
} from "@hum/session";
import { useEffect, useRef, useState } from "react";
import { createCaller, humFetch } from "./api-call.ts";

const call = createCaller(humFetch, () => null);
export function ServiceVendorDate({
  path,
  saved,
  dispatched,
  editable,
  zone,
  refresh,
}: {
  path: string;
  saved: PurchaseServiceDate | null;
  dispatched: boolean;
  editable: boolean;
  zone: string;
  refresh: () => void;
}) {
  const [draft, setDraft] = useState(saved?.vendor_date ?? "");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  async function record(date: string | null) {
    if (!editable || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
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
    setBusy(false);
    if (!answer.ok) setFailed(true);
    else {
      setEditing(false);
      refresh();
    }
  }

  return (
    <div className="purchase-stack">
      <p>{dispatched ? purchaseCopy.dispatched : words.waitingDispatch}</p>
      {saved?.vendor_date ? (
        <p>
          {words.vendorDate} · {saved.vendor_date}
        </p>
      ) : (
        <p>
          {words.waitingDate}
          {saved &&
            ` · ${words.dateRemoved} · ${dayIn(zone, new Date(saved.updated_at))}`}
        </p>
      )}
      {editable && (
        <>
          {!editing && (
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={busy}
              onClick={() => setEditing(true)}
            >
              {saved?.vendor_date ? purchaseCopy.edit : words.addDate}
            </button>
          )}
          {saved?.vendor_date && (
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={busy}
              onClick={() => void record(null)}
            >
              {words.removeDate}
            </button>
          )}
          {editing && (
            <div className="purchase-stack">
              <label className="parts-field">
                {words.vendorDate}
                <input
                  type="date"
                  disabled={busy}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                />
              </label>
              <button
                type="button"
                className="hum-btn"
                disabled={busy || !draft}
                onClick={() => void record(draft)}
              >
                {words.saveDate}
              </button>
            </div>
          )}
        </>
      )}
      {saved?.activity?.length ? (
        <>
          <p>{purchaseCopy.activity}</p>
          {saved.activity.map((entry) => (
            <p key={entry.version}>
              {dayIn(zone, new Date(entry.at))} ·{" "}
              {entry.vendor_date
                ? `${words.vendorDate} · ${entry.vendor_date}`
                : words.dateRemoved}
            </p>
          ))}
        </>
      ) : null}
      {failed && <p role="alert">{purchaseCopy.conflict}</p>}
    </div>
  );
}
