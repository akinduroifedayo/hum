import {
  type ChecklistFinding,
  type ChecklistStep,
  type FindingRecheckInput,
  recheckDraft,
  recheckView,
  type WorkOrder,
  recheckWords as w,
} from "@hum/session";
import { useId, useRef, useState } from "react";
import { Modal, Primary, Secondary } from "../asset-types/TypeDialogs.tsx";
import { Icon } from "../shell/Icon.tsx";
import { OrderStatePill } from "./OrderApproval.tsx";

export function Recheck({
  finding: f,
  step,
  number,
  value,
  zone,
  orders,
  open,
  may,
  online,
  send,
  nameOf,
}: {
  finding: ChecklistFinding;
  step: ChecklistStep;
  number: number;
  value: number;
  zone: string;
  orders: readonly WorkOrder[];
  open: (id: string) => void;
  may: { waive?: boolean; recheck?: boolean };
  online: boolean;
  send: (input: FindingRecheckInput & { id: string }) => Promise<string | null>;
  nameOf: (id: string) => string | null | undefined;
}) {
  const [reading, setReading] = useState("");
  const [reason, setReason] = useState("");
  const [waive, setWaive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const retry = useRef<{ key: string; id: string } | null>(null);
  const field = useId();
  const work = (id: string) => orders.find((o) => o.id === id);
  const view = recheckView(f, step, zone, (id) => work(id)?.code);
  const save = async () => {
    if (!online || busy) return;
    const input = recheckDraft(waive, waive ? reason : reading);
    if (typeof input === "string") {
      setError(input);
      return;
    }
    const key = JSON.stringify(input);
    if (retry.current?.key !== key)
      retry.current = { key, id: crypto.randomUUID() };
    setBusy(true);
    const problem = await send({ ...input, id: retry.current.id });
    setBusy(false);
    if (problem) {
      setError(problem === "lost" ? w.lost : problem);
      return;
    }
    retry.current = null;
    setReason("");
    setReading("");
    setError("");
    setWaive(false);
  };
  const feedback = error ? (
    <p role="alert" className="co-error">
      {error}
    </p>
  ) : null;
  return (
    <div className="cl-recheck">
      <div className="cl-recheck-line">
        <strong
          className={
            f.status === "verified"
              ? "is-good"
              : !f.open
                ? "is-muted"
                : view.waiting && !view.again
                  ? "is-waiting"
                  : ""
          }
        >
          <Icon
            id={
              view.again
                ? "history"
                : view.waiting
                  ? "work-order"
                  : f.status === "waived"
                    ? "shield-check"
                    : !f.open
                      ? "status-complete"
                      : "reading"
            }
            size={16}
          />{" "}
          {view.status}
        </strong>
        <span className="cl-meta">
          {w.responsible(
            (f.responsible_id && nameOf(f.responsible_id)) || w.unassigned,
          )}
        </span>
      </div>
      {view.detail ? <p>{view.detail}</p> : null}
      {view.explanation ? <p>{view.explanation}</p> : null}
      {f.repairs?.map((r) => {
        const order = r.id && work(r.id);
        return order ? (
          <div key={order.id} className="cl-recheck-line">
            <code>{order.code}</code>
            <button
              type="button"
              className="wo-link"
              onClick={() => open(order.id)}
            >
              {order.title}
            </button>
            <OrderStatePill order={order} />
          </div>
        ) : null;
      })}
      {f.open ? (
        <>
          <div className="cl-recheck-line">
            {view.canRead && may.recheck ? (
              <>
                <label className="hum-label">
                  {w.reading}
                  <span className="cl-recheck-input">
                    <input
                      inputMode="decimal"
                      className="hum-input"
                      value={reading}
                      disabled={!online || busy}
                      aria-describedby={field}
                      aria-invalid={!!error && !waive}
                      onChange={(e) => {
                        setReading(e.target.value);
                        setError("");
                      }}
                    />
                    {step.reading_unit}
                  </span>
                  <span id={field} className="cl-meta">
                    {view.bounds}
                  </span>
                </label>
                <button
                  type="button"
                  className="hum-btn hum-btn--primary"
                  disabled={!online || busy}
                  onClick={() => void save()}
                >
                  {w.save}
                </button>
              </>
            ) : null}
            {may.waive ? (
              <button
                type="button"
                disabled={!online || busy}
                className="hum-btn hum-btn--secondary"
                onClick={() => {
                  setError("");
                  setWaive(true);
                }}
              >
                {w.waive}
              </button>
            ) : null}
          </div>
          {!online && (may.recheck || may.waive) ? (
            <p role="status">{w.offline}</p>
          ) : null}
          {waive ? (
            <Modal
              note={null}
              width={480}
              title={w.waiveTitle(number)}
              intro={w.intro(view.measure(value))}
              busy={busy}
              onClose={() => {
                setWaive(false);
                setError("");
              }}
              onSubmit={(e) => {
                e.preventDefault();
                void save();
              }}
              body={
                <>
                  <label className="hum-label">
                    {w.why}
                    <textarea
                      className="hum-input"
                      rows={4}
                      // biome-ignore lint/a11y/noAutofocus: Opening the modal places focus on its required reason.
                      autoFocus
                      value={reason}
                      disabled={busy}
                      aria-invalid={!!error}
                      onChange={(e) => {
                        setReason(e.target.value);
                        setError("");
                      }}
                    />
                  </label>
                  {feedback}
                </>
              }
              actions={
                <>
                  <Secondary
                    label={w.cancel}
                    busy={busy}
                    onClick={() => {
                      setWaive(false);
                      setError("");
                    }}
                  />
                  <Primary
                    busy={busy}
                    online={online}
                    label={w.waive}
                    busyLabel={w.waive}
                  />
                </>
              }
            />
          ) : (
            feedback
          )}
        </>
      ) : null}
      {view.history.length ? (
        <ol className="cl-recheck-log">
          {view.history.map((e) => (
            <li key={e.at + e.text}>
              <time dateTime={e.at}>{e.time}</time>
              {e.text}
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}
