import {
  type TransferProps,
  transferView,
  transferWords as w,
} from "@hum/session";
import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Checkbox, CheckboxGroup } from "@/checkbox.tsx";
import { useModalDialog } from "../modal-dialog.ts";
import "./transfers.css";

type Model = ReturnType<typeof transferView>;

export function Transfers(
  props: TransferProps & {
    history: boolean;
    openingId?: string | null;
    onOpeningHandled?: () => void;
  },
) {
  const [model] = useState(() => transferView(props));
  useSyncExternalStore(model.subscribe, model.version);
  useEffect(() => {
    model.connect(props.online);
    return () => model.dispose();
  }, [model, props.online]);
  const s = model.snapshot();
  const { openingId, onOpeningHandled } = props;
  const hasOpeningRow = s.rows.some((row) => row.id === openingId);
  useEffect(() => {
    if (!openingId || !s.loaded || s.loading || s.retry || s.saving) return;
    if (hasOpeningRow) model.choose(openingId);
    onOpeningHandled?.();
  }, [
    hasOpeningRow,
    model,
    onOpeningHandled,
    openingId,
    s.loaded,
    s.loading,
    s.retry,
    s.saving,
  ]);
  return (
    <section className="stock-transfer" aria-label={w.heading}>
      {s.canStart && !props.history ? (
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={() => model.choose("new")}
        >
          {w.heading}
        </button>
      ) : null}
      {!s.active && s.note ? <p role="status">{s.note}</p> : null}
      {!s.active && (s.retry || (!s.loaded && !s.loading && props.online)) ? (
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          disabled={s.saving || !props.online}
          onClick={() => (s.retry ? void model.submit() : void model.load())}
        >
          {w.retry}
        </button>
      ) : null}
      {s.loading && !s.active ? <p role="status">{w.load}</p> : null}
      {props.history && s.loaded ? (
        <>
          <h3 className="hum-type-title-section">{w.history}</h3>
          {s.rows.length === 0 ? <p>{w.empty}</p> : null}
          {s.rows.map((r) => (
            <button
              type="button"
              key={r.id}
              disabled={s.retry}
              className="hum-btn hum-btn--secondary"
              onClick={() => model.choose(r.id)}
            >
              {r.label}
            </button>
          ))}
        </>
      ) : null}
      {s.active ? (
        <TransferDialog
          model={model}
          title={props.part.name + " · " + props.part.code}
        />
      ) : null}
    </section>
  );
}

function TransferDialog({ model, title }: { model: Model; title: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const header = useModalDialog(ref);
  const s = model.snapshot();
  const locked = s.saving || s.retry || s.pending;
  return (
    <dialog
      ref={ref}
      className="parts-dialog stock-transfer-dialog"
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        model.choose(null);
      }}
    >
      <h2 ref={header} id={id} className="hum-type-title-section">
        {w.heading}
      </h2>
      <p>{title}</p>
      <form
        className="parts-form"
        onSubmit={(e) => {
          e.preventDefault();
          void model.submit();
        }}
      >
        {s.fields.map((f) => (
          <label htmlFor={id + f.key} className="parts-field" key={f.key}>
            {f.label}
            {f.options ? (
              <select
                id={id + f.key}
                required
                value={f.value}
                disabled={locked}
                onChange={(e) => model.edit(f.key, e.target.value)}
              >
                <option value="">
                  {!s.loading && !f.options.length ? w.none : w.select}
                </option>
                {f.options.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.label}
                  </option>
                ))}
              </select>
            ) : (
              <input
                id={id + f.key}
                required
                inputMode="decimal"
                disabled={locked}
                value={f.value}
                onChange={(e) => model.edit(f.key, e.target.value)}
              />
            )}
          </label>
        ))}
        {s.serialPicker ? (
          s.serialPicker.reading ? (
            <p role="status">{w.load}</p>
          ) : s.serialPicker.options === null ? (
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={s.saving || s.retry || !s.online}
              onClick={() => void model.readSerials()}
            >
              {w.retry}
            </button>
          ) : s.serialPicker.options.length ? (
            <>
              <label className="parts-field">
                {w.scanSerial}
                <input
                  disabled={locked}
                  maxLength={120}
                  value={s.serialPicker.scanDraft}
                  onChange={(e) => model.editScan(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
                    e.preventDefault();
                    model.scanSerial();
                  }}
                />
              </label>
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                disabled={locked || !s.serialPicker.scanDraft.trim()}
                onClick={() => model.scanSerial()}
              >
                {w.addSerial}
              </button>
              <CheckboxGroup
                label={w.serial}
                value={s.serialPicker.selected}
                isDisabled={locked}
                onChange={model.selectSerials}
              >
                {s.serialPicker.options.map((serial) => (
                  <Checkbox key={serial} value={serial}>
                    {serial}
                  </Checkbox>
                ))}
              </CheckboxGroup>
            </>
          ) : (
            <p>{w.noSerials}</p>
          )
        ) : null}
        {s.details.map((d) =>
          d.serials ? (
            <div key={d.label}>
              <strong>{d.label}</strong>
              <ul className="stock-transfer-serials">
                {d.serials.map((serial) => (
                  <li key={serial}>{serial}</li>
                ))}
              </ul>
            </div>
          ) : (
            <div key={d.label + d.value} className="transfer-line">
              <span>{d.label}</span>
              <strong>{d.value}</strong>
            </div>
          ),
        )}
        {s.loading ? <p role="status">{w.load}</p> : null}
        {s.note ? <p role="alert">{s.note}</p> : null}
        <div className="parts-dialog-actions">
          <button
            type="button"
            disabled={s.saving}
            className="hum-btn hum-btn--secondary"
            onClick={() => model.choose(null)}
          >
            {w.cancel}
          </button>
          {s.primary || s.retry ? (
            <button
              type="submit"
              disabled={s.retry ? s.saving : !s.valid}
              className="hum-btn hum-btn--primary"
            >
              {s.saving ? w.saving : s.retry ? w.retry : s.primary}
            </button>
          ) : null}
        </div>
      </form>
    </dialog>
  );
}
