import {
  type TransferProps,
  transferView,
  transferWords as w,
} from "@hum/session";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Checkbox, CheckboxGroup } from "@/checkbox.tsx";
import { Select } from "@/select.tsx";
import { Modal, Primary, Row, Secondary } from "../asset-types/TypeDialogs.tsx";
import { useFieldCheck } from "../shell/useFieldCheck.ts";
import { useLeaveAsk } from "../shell/useLeaveAsk.tsx";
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

const valuesOf = (s: ReturnType<Model["snapshot"]>) =>
  new Map(s.fields.map((field) => [field.key, field.value]));

function TransferDialog({ model, title }: { model: Model; title: string }) {
  const s = model.snapshot();
  const locked = s.saving || s.retry || s.pending;
  const [opened] = useState(() => valuesOf(s));
  const check = useFieldCheck(
    Object.fromEntries(
      s.fields.flatMap((f) => (f.problem ? [[f.key, f.problem]] : [])),
    ),
  );
  const leaving = useLeaveAsk({
    // One already sent or waiting is kept, and asked about on the page.
    dirty:
      !s.retry &&
      !s.pending &&
      (s.fields.some((f) => f.value !== (opened.get(f.key) ?? "")) ||
        !!s.serialPicker?.selected.length ||
        !!s.serialPicker?.scanDraft),
    onClose: () => model.choose(null),
  });
  return (
    <>
      <Modal
        width={480}
        className="part-dialog"
        title={w.heading}
        intro={title}
        busy={s.saving}
        onClose={leaving.close}
        onSubmit={() => void model.submit()}
        body={
          <>
            {s.fields.map((f) => (
              <Row
                key={f.key}
                label={f.label}
                error={check.problems[f.key] ?? null}
              >
                {(control) =>
                  f.options ? (
                    <Select
                      {...control}
                      aria-required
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
                    </Select>
                  ) : (
                    <input
                      {...control}
                      className="hum-input at-input"
                      required
                      inputMode="decimal"
                      disabled={locked}
                      value={f.value}
                      onChange={(e) => model.edit(f.key, e.target.value)}
                      onBlur={(e) => check.leave(f.key, e, f.value)}
                    />
                  )
                }
              </Row>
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
                  <Row label={w.scanSerial}>
                    {(control) => (
                      <div className="parts-fit-search-row">
                        <input
                          {...control}
                          className="hum-input at-input"
                          disabled={locked}
                          maxLength={120}
                          value={s.serialPicker?.scanDraft ?? ""}
                          onChange={(e) => model.editScan(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key !== "Enter" || e.nativeEvent.isComposing)
                              return;
                            e.preventDefault();
                            model.scanSerial();
                          }}
                        />
                        <button
                          type="button"
                          className="hum-btn hum-btn--secondary"
                          disabled={locked || !s.serialPicker?.scanDraft.trim()}
                          onClick={() => model.scanSerial()}
                        >
                          {w.addSerial}
                        </button>
                      </div>
                    )}
                  </Row>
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
          </>
        }
        note=""
        actions={
          <>
            <Secondary
              busy={s.saving}
              label={w.cancel}
              onClick={leaving.close}
            />
            {s.primary || s.retry ? (
              <Primary
                busy={s.saving}
                // The model decides: some can wait for a connection.
                online
                disabled={!s.saving && !s.retry && !s.valid}
                label={s.retry ? w.retry : s.primary}
                busyLabel={w.saving}
              />
            ) : null}
          </>
        }
      />
      {leaving.question}
    </>
  );
}
