import { t } from "@hum/i18n/web";
import {
  type MachineFeedView,
  type MachineMeaning,
  type MachineSignalView,
  machineMeanings,
} from "@hum/session";
import { useEffect, useId, useRef, useState } from "react";
import { Radio, RadioGroup } from "@/radio.tsx";
import { Select } from "@/select.tsx";
import { Row, Secondary } from "../asset-types/TypeDialogs.tsx";
import { SheetNote } from "../auth/Field.tsx";
import { changeOpened, type MachineFeedsDesk } from "../machine-feeds-desk.ts";
import {
  draftChanged,
  draftOf,
  meaningHelp,
  meaningPatch,
  meaningText,
  readDraft,
  type SignalDraft,
  type SignalProblems,
  signalFailure,
  signalSaved,
  signalSince,
  unitsFor,
} from "../machine-feeds-model.ts";
import { focusFirstField } from "../modal-dialog.ts";
import { WeekSheet } from "../planner/WeekSheet.tsx";
import { focusFirstWrong } from "../shell/field-check.ts";
import { Icon } from "../shell/Icon.tsx";
import { RecordPicker } from "../shell/RecordPicker.tsx";
import { useLeaveAsk } from "../shell/useLeaveAsk.tsx";
import { submitInPlace } from "../submit-in-place.ts";

export interface Machine {
  id: string;
  code: string;
  name: string;
  /** Where it is. */
  detail?: string;
}

/** Adding one signal, or changing what it means. */
export function SignalSheet({
  feed,
  signal: opened,
  machines,
  desk,
  busy,
  online,
  onDirty,
  onSaved,
  onClose,
}: {
  feed: MachineFeedView;
  /** As the sheet opens on it. A read that lands later doesn't replace it. */
  signal: MachineSignalView | null;
  /** Null until they are read, `failed` when they can't be. */
  machines: readonly Machine[] | "failed" | null;
  desk: MachineFeedsDesk;
  busy: boolean;
  online: boolean;
  onDirty: (dirty: boolean) => void;
  onSaved: (message: string) => void;
  onClose: () => void;
}) {
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  // The form's own, so a save sent again adds one signal.
  const [newId] = useState(() => crypto.randomUUID());
  // A save asks for the setup the form shows, so it never replaces a later one.
  const [signal, setSignal] = useState(opened);
  const [was, setWas] = useState(() => draftOf(signal));
  const [draft, setDraft] = useState(was);
  const [problems, setProblems] = useState<SignalProblems>({});
  const [note, setNote] = useState<string | null>(null);
  const [wrong, setWrong] = useState(0);
  const nextKey = useRef(draft.codes.length);
  const typed = useRef(false);
  const dirty = draftChanged(draft, was);
  const leave = useLeaveAsk({ dirty, onClose });

  useEffect(() => focusFirstField(form.current), []);
  useEffect(() => {
    if (wrong > 0) focusFirstWrong(form.current);
  }, [wrong]);
  useEffect(() => {
    onDirty(dirty);
    return () => onDirty(false);
  }, [dirty, onDirty]);

  const type = (patch: Partial<SignalDraft>) => {
    typed.current = true;
    setDraft((now) => ({ ...now, ...patch }));
    setProblems((now) => {
      const left = { ...now };
      if ("name" in patch) delete left.name;
      if ("asset" in patch) delete left.asset;
      if ("meaning" in patch) return {};
      if ("measures" in patch) delete left.measures;
      if ("unit" in patch) delete left.unit;
      if ("running" in patch || "stopped" in patch || "codes" in patch)
        delete left.words;
      return left;
    });
  };

  async function save() {
    if (busy) return;
    setNote(null);
    const read = readDraft(draft);
    if (read.problems) {
      setProblems(read.problems);
      setWrong((n) => n + 1);
      return;
    }
    const find = (feeds: readonly MachineFeedView[]) =>
      feeds
        .find(({ id }) => id === feed.id)
        ?.signals.find(({ id }) => id === (signal?.id ?? newId));
    const { failure, now } = await changeOpened(
      desk,
      (api) =>
        signal
          ? api.editSignal(feed.id, signal.id, {
              ...read.mapping,
              mapping: signal.mapping,
            })
          : api.addSignal(feed.id, {
              id: newId,
              name: draft.name.trim(),
              ...read.mapping,
            }),
      find,
    );
    if (!failure) {
      const saved = find(desk.get().feeds);
      // Leaving meanwhile drops the page's feeds, and the answer with them.
      if (saved)
        onSaved(
          signalSaved({ name: draft.name.trim(), ...read.mapping }, saved),
        );
      return;
    }
    if (signal && now) {
      // With nothing typed there is no draft to lose.
      const shown = !typed.current && typeof now === "object";
      if (shown) {
        const next = draftOf(now);
        setSignal(now);
        setWas(next);
        setDraft(next);
        nextKey.current = now.words.length + 1;
      }
      setProblems({});
      setNote(signalSince(now, shown));
      return;
    }
    const said = signalFailure(failure);
    setProblems(said.problems);
    setNote(said.note);
    if (said.note === null) setWrong((n) => n + 1);
  }

  const { meaning } = draft;
  const units = unitsFor(meaning);
  const input = (
    field: "name" | "measures" | "running" | "stopped",
    className = "hum-input",
  ) => ({
    className,
    autoComplete: "off",
    value: draft[field],
    disabled: busy,
    onChange: (event: { target: { value: string } }) =>
      type({ [field]: event.target.value }),
  });
  const mono = {
    autoCapitalize: "none",
    spellCheck: false,
  } as const;

  return (
    <WeekSheet
      labelledBy={`${id}-title`}
      busy={busy}
      title={
        signal
          ? t("web.machineFeeds.signal.edit")
          : t("web.machineFeeds.signal.add")
      }
      onClose={() => {
        if (!busy) leave.close();
      }}
      footer={
        <div className="webhook-foot">
          {note ? <SheetNote tone="redline" icon="alert" body={note} /> : null}
          {online || (note && navigator.onLine) ? null : (
            <SheetNote
              tone="neutral"
              icon="wifi-off"
              title={t("web.machineFeeds.offline")}
              body={t("web.machineFeeds.offlineHelp")}
            />
          )}
          {feed.state === "on" ? (
            <p className="at-help">
              {t("web.machineFeeds.signal.approvalNote")}
            </p>
          ) : null}
          <div className="wk-row-actions">
            <Secondary
              busy={busy}
              label={t("web.machineFeeds.cancel")}
              onClick={leave.close}
            />
            <button
              type="submit"
              form={`${id}-form`}
              className="hum-btn hum-btn--primary"
              disabled={busy || !online}
              aria-busy={busy || undefined}
            >
              {t("web.machineFeeds.signal.save")}
            </button>
          </div>
        </div>
      }
    >
      <form
        id={`${id}-form`}
        ref={form}
        className="webhook-form"
        noValidate
        onSubmit={submitInPlace(() => void save())}
      >
        <Row
          label={t("web.machineFeeds.signal.name")}
          error={problems.name}
          help={signal ? t("web.machineFeeds.signal.nameFixed") : null}
        >
          {(control) => (
            <input
              {...control}
              {...mono}
              {...input("name", "hum-input webhook-mono")}
              readOnly={signal !== null}
            />
          )}
        </Row>
        <RecordPicker
          label={t("web.machineFeeds.signal.machine")}
          placeholder={t("web.machineFeeds.signal.machineChoose")}
          hint={
            machines === "failed"
              ? t("web.machineFeeds.signal.machinesFailed")
              : undefined
          }
          error={problems.asset}
          options={
            Array.isArray(machines)
              ? machines
              : signal
                ? [
                    {
                      id: signal.asset_id,
                      code: signal.asset_code,
                      name: signal.asset_name,
                    },
                  ]
                : []
          }
          value={draft.asset}
          disabled={busy || machines === null}
          onChange={(asset) => type({ asset })}
        />
        <fieldset className="mf-meanings" role="presentation" disabled={busy}>
          <legend id={`${id}-meaning`} className="hum-label">
            {t("web.machineFeeds.signal.meaning")}
          </legend>
          <RadioGroup
            aria-labelledby={`${id}-meaning`}
            aria-describedby={problems.meaning ? `${id}-wrong` : undefined}
            isInvalid={!!problems.meaning}
            name={`${id}-meaning`}
            value={meaning}
            isDisabled={busy}
            onChange={(next) =>
              type(meaningPatch(draft, next as MachineMeaning))
            }
          >
            {machineMeanings.map((one) => (
              <Radio key={one} value={one}>
                {meaningText(one)}
                <small className="mf-quiet mf-meaning">
                  {meaningHelp(one)}
                </small>
              </Radio>
            ))}
          </RadioGroup>
          {problems.meaning ? (
            <p id={`${id}-wrong`} className="hum-field-error" role="alert">
              {problems.meaning}
            </p>
          ) : null}
        </fieldset>
        {meaning === "state" ? (
          <div className="mf-pair">
            <Row
              label={t("web.machineFeeds.signal.runningValue")}
              error={problems.words}
              help={t("web.machineFeeds.signal.valueHelp")}
            >
              {(control) => (
                <input
                  {...control}
                  {...mono}
                  {...input("running", "hum-input webhook-mono")}
                />
              )}
            </Row>
            <Row label={t("web.machineFeeds.signal.stoppedValue")}>
              {(control) => (
                <input
                  {...control}
                  {...mono}
                  {...input("stopped", "hum-input webhook-mono")}
                />
              )}
            </Row>
          </div>
        ) : null}
        {meaning === "fault" ? (
          <fieldset className="mf-codes" disabled={busy}>
            <legend className="hum-label">
              {t("web.machineFeeds.signal.codes")}
            </legend>
            {draft.codes.map((code, i) => {
              const change = (patch: { value?: string; text?: string }) =>
                type({
                  codes: draft.codes.map((old) =>
                    old.key === code.key ? { ...old, ...patch } : old,
                  ),
                });
              return (
                <div key={code.key} className="mf-code">
                  <Row
                    label={t("web.machineFeeds.signal.code")}
                    error={i === 0 ? problems.words : undefined}
                  >
                    {(control) => (
                      <input
                        {...control}
                        {...mono}
                        className="hum-input webhook-mono"
                        autoComplete="off"
                        value={code.value}
                        onChange={(e) => change({ value: e.target.value })}
                      />
                    )}
                  </Row>
                  <Row label={t("web.machineFeeds.signal.codeText")}>
                    {(control) => (
                      <input
                        {...control}
                        className="hum-input"
                        autoComplete="off"
                        value={code.text}
                        onChange={(e) => change({ text: e.target.value })}
                      />
                    )}
                  </Row>
                  {draft.codes.length > 1 ? (
                    <button
                      type="button"
                      className="site-form-close"
                      aria-label={t("web.machineFeeds.signal.codeRemove", {
                        code: code.value,
                      })}
                      onClick={() =>
                        type({
                          codes: draft.codes.filter(
                            ({ key }) => key !== code.key,
                          ),
                        })
                      }
                    >
                      <Icon id="close" size={16} />
                    </button>
                  ) : null}
                </div>
              );
            })}
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={() =>
                type({
                  codes: [
                    ...draft.codes,
                    { key: nextKey.current++, value: "", text: "" },
                  ],
                })
              }
            >
              <Icon id="plus" size={14} />
              {t("web.machineFeeds.signal.codeAdd")}
            </button>
          </fieldset>
        ) : null}
        {units.length > 0 ? (
          <div className="mf-pair">
            {meaning === "condition" ? (
              <Row
                label={t("web.machineFeeds.signal.measures")}
                error={problems.measures}
              >
                {(control) => <input {...control} {...input("measures")} />}
              </Row>
            ) : null}
            <Row
              label={t("web.machineFeeds.signal.unit")}
              error={problems.unit}
              help={t("web.machineFeeds.signal.unitHelp")}
            >
              {(control) => (
                <Select
                  {...control}
                  className="hum-input"
                  value={draft.unit}
                  disabled={busy}
                  onChange={(e) => type({ unit: e.target.value })}
                >
                  {draft.unit ? null : (
                    <option value="">{t("web.machineFeeds.choose")}</option>
                  )}
                  {units.map((unit) => (
                    <option key={unit} value={unit}>
                      {unit}
                    </option>
                  ))}
                </Select>
              )}
            </Row>
          </div>
        ) : null}
      </form>
      {leave.question}
    </WeekSheet>
  );
}
