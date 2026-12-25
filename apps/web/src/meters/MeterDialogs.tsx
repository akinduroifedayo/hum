import { t } from "@hum/i18n/web";
import {
  type AssetRow,
  flagPreview,
  forecastAt,
  type Meter,
  type MeterHistory,
  type MeterSummary,
  numberInput,
  type MeterPoint as Point,
  previewPoint,
  previousPoint,
  type MeterReading as Reading,
  rolloverPreview,
  siteDateTimeInput,
  siteInstantOf,
} from "@hum/session";
import { settle } from "@hum/tokens";
import {
  type FocusEvent,
  type FormEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { DateTimeField } from "@/time-field.tsx";
import { Modal, Row } from "../asset-types/TypeDialogs.tsx";
import type {
  MeterDecision,
  MeterFields,
  MeterResult,
  NewReading,
} from "../meters-api.ts";
import {
  deltaText,
  flagText,
  kindText,
  meterDate,
  meterIcon,
  noneConfirmed,
  numberText,
  readingText,
  sourceText,
  storedFlagText,
} from "../meters-copy.ts";
import { onChoice } from "../segments.ts";
import { FieldValue } from "../shell/FieldValue.tsx";
import { Icon } from "../shell/Icon.tsx";
import { UnitInput } from "../shell/UnitInput.tsx";
import { useFieldCheck } from "../shell/useFieldCheck.ts";
import type { Meters } from "./useMeters.ts";

type Recovery = "done" | "retry" | "unknown";
type MeterReadingInput = NewReading & { meter_id: string };
interface Shared {
  meters: Meters;
  asset: AssetRow;
  timeZone: string;
}

function useWrite(meters: Meters, onDone: () => void) {
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [checkFirst, setCheckFirst] = useState(false);
  const sending = useRef(false);
  const recover = useRef<(() => Promise<Recovery>) | null>(null);

  async function run(
    write: () => Promise<MeterResult<null>>,
    failed: string,
    check: () => Promise<Recovery>,
  ) {
    if (!meters.online || sending.current) return;
    sending.current = true;
    setBusy(true);
    setProblem(null);
    try {
      if (recover.current) {
        const answer = await recover.current();
        if (answer === "done") {
          onDone();
          return;
        }
        if (answer === "unknown") {
          setProblem(t("web.meters.unknown"));
          return;
        }
        recover.current = null;
        setCheckFirst(false);
      }
      const result = await write();
      if (result.ok) {
        onDone();
        return;
      }
      switch (result.error.error) {
        case "signed_out":
        case "session_ended":
        case "access_ended":
          meters.onSignedOut();
          break;
        case "no_connection":
        case "server_error":
          recover.current = check;
          setCheckFirst(true);
          setProblem(t("web.meters.unknown"));
          break;
        case "meter_reading_changed":
          meters.detail.reload();
          setProblem(t("web.meters.readingChanged"));
          break;
        case "meter_unit_locked":
          meters.detail.reload();
          setProblem(t("web.meters.meterChanged"));
          break;
        default:
          setProblem(failed);
      }
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  return { run, busy, problem, checkFirst };
}

function TaskDialog({
  title,
  intro,
  wide,
  compactSubmit,
  submit,
  offlineAction,
  allowed,
  invalid,
  online,
  write,
  onClose,
  onSubmit,
  body,
  note,
  extra,
  cancel,
}: {
  title: string;
  intro: string;
  wide?: boolean;
  compactSubmit?: string;
  submit: string;
  offlineAction?: string;
  allowed: boolean;
  invalid?: boolean;
  online: boolean;
  write: ReturnType<typeof useWrite>;
  onClose: () => void;
  onSubmit: () => void;
  body: ReactNode;
  note?: ReactNode;
  extra?: ReactNode;
  cancel?: string;
}) {
  const [closing, setClosing] = useState(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (closeTimer.current) clearTimeout(closeTimer.current);
    },
    [],
  );

  function close() {
    if (closing) return;
    setClosing(true);
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    closeTimer.current = setTimeout(onClose, reduced ? 150 : settle.morph.exit);
  }
  const disabled = !online || !allowed || invalid || write.busy || closing;
  const submitLabel = write.checkFirst ? t("web.meters.tryAgain") : submit;
  const button = (label: string, className: string) => (
    <button
      type="submit"
      className={`hum-btn hum-btn--primary ${className}`}
      aria-busy={write.busy || undefined}
      disabled={disabled}
    >
      {label}
    </button>
  );
  return (
    <Modal
      width={wide ? 560 : 520}
      className={`meter-dialog${compactSubmit ? " meter-record-dialog" : ""}${closing ? " meter-closing" : ""}`}
      title={title}
      intro={intro}
      busy={write.busy || closing}
      onClose={close}
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        if (!disabled) onSubmit();
      }}
      headerActions={
        compactSubmit
          ? button(
              write.checkFirst ? submitLabel : compactSubmit,
              "meter-compact-submit",
            )
          : undefined
      }
      body={
        <>
          {!online ? (
            <p className="meter-offline" role="status">
              <Icon id="wifi-off" size={16} />
              {t("web.meters.offline", { action: offlineAction ?? submit })}
            </p>
          ) : null}
          {write.problem ? (
            <p className="meter-write-error" role="alert">
              {write.problem}
            </p>
          ) : null}
          {body}
        </>
      }
      note={note}
      actions={
        <>
          <button
            type="button"
            className="hum-btn hum-btn--ghost meter-dialog-cancel"
            disabled={write.busy || closing}
            onClick={close}
          >
            {cancel ?? t("web.meters.cancel")}
          </button>
          {extra}
          {button(submitLabel, compactSubmit ? "meter-wide-submit" : "")}
        </>
      }
    />
  );
}

function typedReading(value: number, at: string): NewReading {
  return { id: crypto.randomUUID(), value, recorded_at: at, source: "typed" };
}

function RecordInput({
  meter,
  timeZone,
  at,
  draft,
  setDraft,
  error,
  onLeave,
  frozen,
}: {
  meter: MeterSummary;
  timeZone: string;
  at: string;
  draft: string;
  setDraft: (value: string) => void;
  error: string | undefined;
  onLeave: (event: FocusEvent) => void;
  frozen: boolean;
}) {
  const [previewDraft, setPreviewDraft] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setPreviewDraft(draft), 500);
    return () => clearTimeout(timer);
  }, [draft]);

  const value = numberInput(draft);
  const previewValue = numberInput(previewDraft);
  // The point in effect at the reading's time, not a later reset (#844).
  const last = previewPoint(meter, at);
  const flag =
    previewValue === null ? null : flagPreview(meter, previewValue, at);
  return (
    <section className="meter-input-row">
      <div className="meter-input-head">
        <strong>
          <Icon id={meterIcon(meter.kind)} size={16} />
          {meter.name}
        </strong>
        <span>
          {last
            ? t("web.meters.lastLine", {
                reading: readingText(last.value, meter.unit),
                when: meterDate(last.at, timeZone),
              })
            : meter.last_confirmed
              ? t("web.meters.lastNone")
              : noneConfirmed(meter.has_readings)}
        </span>
      </div>
      <div className="meter-input-line">
        <Row label={meter.name} hideLabel error={error}>
          {(control) => (
            <UnitInput
              {...control}
              unit={meter.unit}
              className="meter-mono"
              inputMode="decimal"
              value={draft}
              placeholder={t("web.meters.skip")}
              disabled={frozen}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={(e) => {
                onLeave(e);
                setPreviewDraft(draft);
              }}
            />
          )}
        </Row>
        {last && value !== null ? (
          <span className="meter-mono">
            {t("web.meters.delta", {
              value: deltaText(value - last.value, meter.unit),
              date: meterDate(last.at, timeZone, false),
            })}
          </span>
        ) : null}
      </div>
      <div aria-live="polite">
        {flag && previewValue !== null ? (
          <div className="meter-preview">
            <p className="meter-signal">
              <Icon id="warning" size={14} />
              <span>
                {flagText(
                  flag,
                  meter,
                  last,
                  forecastAt(meter.recent_confirmed, at).average,
                  previewValue,
                  at,
                )}
              </span>
            </p>
            {flag === "lower" && meter.kind === "counter" ? (
              <p>{t("web.meters.counterNext")}</p>
            ) : null}
            <p>{t("web.meters.flagStillSaves")}</p>
          </div>
        ) : null}
      </div>
    </section>
  );
}

export function RecordDialog({
  meters,
  asset,
  timeZone,
  rows,
  single,
}: Shared & {
  rows: MeterSummary[];
  single: boolean;
}) {
  const [at] = useState(() => new Date().toISOString());
  const [draft, setDraft] = useState<Record<string, string>>({});
  const check = useFieldCheck(
    Object.fromEntries(
      rows.flatMap(({ id }) =>
        draft[id]?.trim() && numberInput(draft[id]) === null
          ? [[id, t("web.meters.numberError")]]
          : [],
      ),
    ),
  );
  const attempt = useRef<MeterReadingInput[]>([]);
  const write = useWrite(meters, meters.reloadAfterSave);
  const count = rows.filter((meter) => draft[meter.id]?.trim()).length;
  const close = () => meters.showTask(null);

  function submit() {
    check.askAll();
    const pending: MeterReadingInput[] = [];
    for (const meter of rows) {
      const raw = draft[meter.id]?.trim();
      if (!raw) continue;
      const value = numberInput(raw);
      if (value === null) return;
      const saved = attempt.current.find(
        (r) => r.meter_id === meter.id && r.value === value,
      );
      pending.push(saved ?? { meter_id: meter.id, ...typedReading(value, at) });
    }
    if (!pending.length) return;
    attempt.current = pending;
    void write.run(
      () =>
        single && pending[0]
          ? meters.api.record(meters.site, pending[0].meter_id, pending[0])
          : meters.api.recordAsset(meters.site, asset.id, pending),
      t("web.meters.recordFailed"),
      async () => {
        const reads = await Promise.all(
          pending.map((row) => meters.api.detail(meters.site, row.meter_id)),
        );
        if (reads.some((read) => !read.ok)) return "unknown";
        return reads.every(
          (read, i) =>
            read.ok && read.value.readings.some((r) => r.id === pending[i]?.id),
        )
          ? "done"
          : "retry";
      },
    );
  }

  return (
    <TaskDialog
      title={t(single ? "web.meters.record" : "web.meters.recordMany")}
      intro={`${asset.name} · ${asset.code}`}
      wide
      compactSubmit={t("web.meters.saveShort", { count })}
      submit={t("web.meters.saveCount", { count })}
      offlineAction={t("web.meters.save")}
      online={meters.online}
      allowed={meters.actions.record}
      invalid={count === 0}
      write={write}
      onClose={close}
      onSubmit={submit}
      note={t("web.meters.taken", { when: meterDate(at, timeZone) })}
      body={rows.map((meter) => (
        <RecordInput
          key={meter.id}
          {...{ meter, timeZone, at }}
          error={check.problems[meter.id]}
          onLeave={(event) =>
            check.leave(meter.id, event, draft[meter.id] ?? "")
          }
          frozen={write.busy || write.checkFirst}
          draft={draft[meter.id] ?? ""}
          setDraft={(value) =>
            setDraft((was) => ({ ...was, [meter.id]: value }))
          }
        />
      ))}
    />
  );
}

export function EditMeterDialog({
  meters,
  asset,
  history,
}: Shared & { history?: MeterHistory }) {
  const meter = history?.meter;
  const [name, setName] = useState(meter?.name ?? "");
  const [kind, setKind] = useState<Meter["kind"]>(meter?.kind ?? "hours");
  const [unit, setUnit] = useState(meter?.kind === "counter" ? meter.unit : "");
  const [start, setStart] = useState("");
  const [multiple, setMultiple] = useState(String(meter?.flag_multiple ?? 3));
  const kindId = useId();
  const [unknownAdd, setUnknownAdd] = useState(false);
  const write = useWrite(meters, meters.reloadAfterSave);
  const locked =
    !!history && (history.readings.length > 0 || history.decisions.length > 0);
  const showStart = !meter && meters.actions.startingReading;
  const value = numberInput(start);
  const flagMultiple = numberInput(multiple);
  const badName = !name.trim();
  const badUnit = kind === "counter" && !unit.trim();
  const badStart = showStart && !!start.trim() && value === null;
  const badMultiple =
    meters.actions.flagAt && (flagMultiple === null || flagMultiple <= 0);
  const label = t(meter ? "web.meters.edit" : "web.meters.add");
  const check = useFieldCheck({
    name: badName ? t("web.meters.nameError") : undefined,
    unit: badUnit && !locked ? t("web.meters.unitError") : undefined,
    start: badStart ? t("web.meters.numberError") : undefined,
    multiple: badMultiple ? t("web.meters.flagAtError") : undefined,
  });

  function submit() {
    check.askAll();
    if (badName || (badUnit && !locked) || badStart || badMultiple) return;
    const payload: MeterFields = {
      name: name.trim(),
      ...(!locked ? { kind, unit: kind === "hours" ? "hr" : unit.trim() } : {}),
      ...(meters.actions.flagAt && flagMultiple !== null
        ? { flag_multiple: flagMultiple }
        : {}),
      ...(showStart && value !== null
        ? { starting_reading: typedReading(value, new Date().toISOString()) }
        : {}),
    };
    void write.run(
      () => meters.api.save(meters.site, asset.id, meter?.id ?? null, payload),
      t("web.meters.meterFailed"),
      async () => {
        if (meter) {
          const read = await meters.api.detail(meters.site, meter.id);
          if (!read.ok) return "unknown";
          return Object.entries(payload).every(
            ([key, value]) => read.value.meter[key as keyof Meter] === value,
          )
            ? "done"
            : "retry";
        }
        const read = await meters.api.list(meters.site, asset.id);
        if (!read.ok) return "unknown";
        if (
          payload.starting_reading &&
          read.value.some(
            (m) => m.last_confirmed?.id === payload.starting_reading?.id,
          )
        )
          return "done";
        meters.list.reload();
        setUnknownAdd(true);
        return "unknown";
      },
    );
  }

  return (
    <TaskDialog
      title={label}
      intro={`${asset.name} · ${asset.code}`}
      submit={t(meter ? "web.meters.save" : "web.meters.add")}
      online={meters.online}
      allowed={meters.actions.edit}
      invalid={unknownAdd}
      write={write}
      onClose={() => meters.showTask(null)}
      onSubmit={submit}
      body={
        <>
          {unknownAdd ? (
            <p role="status">{t("web.meters.unknownAdd")}</p>
          ) : null}
          <Row label={t("web.meters.name")} error={check.problems.name}>
            {(control) => (
              <input
                {...control}
                className="hum-input at-input"
                value={name}
                placeholder={t("web.meters.nameExample")}
                maxLength={160}
                required
                disabled={write.busy || write.checkFirst}
                onChange={(e) => setName(e.target.value)}
              />
            )}
          </Row>
          {locked ? (
            <FieldValue label={t("web.meters.kind")}>
              {kindText(meter?.kind ?? kind)}
            </FieldValue>
          ) : (
            <div className="hum-field">
              <span id={kindId} className="hum-label">
                {t("web.meters.kind")}
              </span>
              <SegmentedControl
                isField
                className="meter-segments"
                aria-labelledby={kindId}
                isDisabled={write.busy || write.checkFirst}
                selectedKeys={[kind]}
                onSelectionChange={onChoice<"hours" | "counter">(setKind)}
              >
                {(["hours", "counter"] as const).map((k) => (
                  <SegmentedControlItem key={k} id={k}>
                    {kindText(k)}
                  </SegmentedControlItem>
                ))}
              </SegmentedControl>
            </div>
          )}
          {locked || kind === "hours" ? (
            <FieldValue
              label={t("web.meters.unit")}
              help={
                (locked ? meter?.kind : kind) === "hours"
                  ? t("web.meters.hourUnitHelp")
                  : null
              }
            >
              {locked ? meter?.unit : t("web.meters.hourUnit")}
            </FieldValue>
          ) : (
            <Row label={t("web.meters.unit")} error={check.problems.unit}>
              {(control) => (
                <input
                  {...control}
                  className="hum-input at-input"
                  value={unit}
                  disabled={write.busy || write.checkFirst}
                  maxLength={32}
                  onChange={(e) => setUnit(e.target.value)}
                />
              )}
            </Row>
          )}
          {locked ? (
            <p className="meter-icon-line">
              <Icon id="lock" size={14} />
              {t("web.meters.kindLocked")}
            </p>
          ) : null}
          {showStart ? (
            <Row
              label={t("web.meters.startingReading")}
              error={check.problems.start}
            >
              {(control) => (
                <UnitInput
                  {...control}
                  unit={kind === "hours" ? t("web.meters.hourUnit") : unit}
                  className="meter-mono"
                  inputMode="decimal"
                  value={start}
                  disabled={write.busy || write.checkFirst}
                  onChange={(e) => setStart(e.target.value)}
                  onBlur={(e) => check.leave("start", e, start)}
                />
              )}
            </Row>
          ) : null}
          {meters.actions.flagAt ? (
            <Row
              label={t("web.meters.flagAt")}
              help={t("web.meters.flagAtSettingHelp")}
              error={check.problems.multiple}
            >
              {(control) => (
                <input
                  {...control}
                  className="hum-input meter-mono"
                  inputMode="decimal"
                  value={multiple}
                  disabled={write.busy || write.checkFirst}
                  onChange={(e) => setMultiple(e.target.value)}
                  onBlur={(e) => check.leave("multiple", e, multiple)}
                />
              )}
            </Row>
          ) : (
            <FieldValue
              label={t("web.meters.flagAt")}
              help={t("web.meters.adminSets")}
            >
              {t("web.meters.multiple", { multiple })}
            </FieldValue>
          )}
        </>
      }
    />
  );
}

function useDecision(meters: Meters, history: MeterHistory) {
  const write = useWrite(meters, meters.reloadAfterSave);
  function decide(decision: MeterDecision, failed: string) {
    void write.run(
      () => meters.api.decide(meters.site, history.meter.id, decision),
      failed,
      async () => {
        const result = await meters.api.detail(meters.site, history.meter.id);
        if (!result.ok) return "unknown";
        const found = result.value.decisions.some((d) => {
          if (
            d.kind !== decision.kind ||
            d.reading_id !== (decision.reading_id ?? null)
          )
            return false;
          if ("effective_at" in decision)
            return (
              Date.parse(d.effective_at) ===
                Date.parse(decision.effective_at) &&
              d.old_final === decision.old_final &&
              d.new_start === decision.new_start
            );
          return decision.kind !== "void" || d.reason === decision.reason;
        });
        return found ? "done" : "retry";
      },
    );
  }
  return { write, decide };
}

function Readouts({
  history,
  reading,
  timeZone,
  checking,
}: {
  history: MeterHistory;
  reading: Reading;
  timeZone: string;
  checking: boolean;
}) {
  const last = checking
    ? history.last_confirmed
    : previousPoint(history.confirmed, reading);
  return (
    <dl className="meter-pairs meter-dialog-pairs">
      <div>
        <dt>{t("web.meters.thisReading")}</dt>
        <dd className={`meter-mono${checking ? " meter-signal" : ""}`}>
          {readingText(reading.value, history.meter.unit)}
        </dd>
        <dd className="meter-meta">
          {t("web.meters.readingMeta", {
            when: meterDate(reading.recorded_at, timeZone),
            name: reading.actor_name,
            source: sourceText(reading.source),
          })}
        </dd>
      </div>
      <PointReadout
        title={t(checking ? "web.meters.lastConfirmed" : "web.meters.beforeIt")}
        point={last}
        none={checking ? noneConfirmed(true) : t("web.meters.dash")}
        unit={history.meter.unit}
        timeZone={timeZone}
      />
    </dl>
  );
}

export function PointReadout({
  title,
  point,
  none,
  unit,
  timeZone,
}: {
  title: string;
  point: Point | null | undefined;
  /** Shown when there is no point. */
  none: string;
  unit: string;
  timeZone: string;
}) {
  return (
    <div>
      <dt>{title}</dt>
      {point ? (
        <>
          <dd className="meter-mono">{readingText(point.value, unit)}</dd>
          <dd className="meter-meta">{meterDate(point.at, timeZone)}</dd>
        </>
      ) : (
        <dd className="meter-none">{none}</dd>
      )}
    </div>
  );
}

export function ReadingDecisionDialog({
  meters,
  asset,
  timeZone,
  history,
  reading,
  kind,
}: Shared & {
  history: MeterHistory;
  reading: Reading;
  kind: "check" | "void";
}) {
  const { write, decide } = useDecision(meters, history);
  const [reason, setReason] = useState("");
  const check = useFieldCheck({
    reason: reason.trim() ? undefined : t("web.meters.reasonHelp"),
  });
  const checking = kind === "check";
  const meter = history.meter;
  const current = history.readings.find((r) => r.id === reading.id);
  const valid = checking
    ? current?.status === "flagged"
    : current?.status === "confirmed" || current?.status === "flagged";
  return (
    <TaskDialog
      title={t(checking ? "web.meters.check" : "web.meters.voidTitle")}
      intro={`${meter.name} · ${asset.name}`}
      submit={t(checking ? "web.meters.confirm" : "web.meters.voidSubmit")}
      online={meters.online}
      allowed={meters.actions.manage && (valid || write.checkFirst)}
      write={write}
      onClose={() => meters.showTask(null)}
      cancel={checking ? t("web.meters.dismissCheck") : undefined}
      note={t(checking ? "web.meters.confirmNote" : "web.meters.activityNote")}
      extra={
        checking && meters.actions.manage && valid && !write.checkFirst ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={write.busy}
            onClick={() => meters.showTask({ kind: "reset", reading })}
          >
            {t("web.meters.reset")}
          </button>
        ) : null
      }
      onSubmit={() => {
        check.askAll();
        if (checking)
          decide(
            { kind: "confirm", reading_id: reading.id },
            t("web.meters.confirmFailed"),
          );
        else if (reason.trim())
          decide(
            { kind: "void", reading_id: reading.id, reason: reason.trim() },
            t("web.meters.voidFailed"),
          );
      }}
      body={
        <>
          <Readouts {...{ history, reading, timeZone, checking }} />
          {checking ? (
            <>
              {reading.flag ? (
                <p className="meter-signal">
                  <Icon id="warning" size={14} />
                  <span>{storedFlagText(reading, meter)}</span>
                </p>
              ) : null}
              <p>
                <strong>{t("web.meters.confirm")}</strong>{" "}
                {t("web.meters.confirmHelp", {
                  value: numberText(reading.value),
                })}
              </p>
              <p>
                <strong>{t("web.meters.reset")}</strong>{" "}
                {t("web.meters.resetHelp")}
              </p>
            </>
          ) : (
            <>
              <p>{t("web.meters.voidBody")}</p>
              <Row
                label={t("web.meters.reason")}
                help={t("web.meters.reasonHelp")}
                error={check.problems.reason}
              >
                {(control) => (
                  <textarea
                    {...control}
                    className="hum-input at-input at-textarea"
                    required
                    maxLength={500}
                    disabled={write.busy || write.checkFirst}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                )}
              </Row>
            </>
          )}
        </>
      }
    />
  );
}

export function ResetDialog({
  meters,
  asset,
  timeZone,
  history,
  reading,
}: Shared & {
  history: MeterHistory;
  reading?: Reading;
}) {
  const { write, decide } = useDecision(meters, history);
  const [kind, setKind] = useState<"rollover" | "replacement">("rollover");
  const [old, setOld] = useState("");
  const [start, setStart] = useState("");
  const [initial] = useState(
    () => reading?.recorded_at ?? new Date().toISOString(),
  );
  const [when, setWhen] = useState(() => siteDateTimeInput(initial, timeZone));
  const meter = history.meter;
  const last = history.last_confirmed;
  const at =
    when === siteDateTimeInput(initial, timeZone)
      ? initial
      : siteInstantOf(when, timeZone);
  const finalValue = numberInput(old);
  const startValue = numberInput(start);
  const check = useFieldCheck({
    old:
      finalValue === null || finalValue < Math.max(last?.value ?? 0, 0)
        ? t("web.meters.resetFinalError")
        : undefined,
    start:
      startValue === null || startValue < 0
        ? t("web.meters.resetStartError")
        : undefined,
    when:
      !at || (last && Date.parse(at) < Date.parse(last.at))
        ? t("web.meters.resetAtError")
        : undefined,
  });
  const current = reading && history.readings.find((r) => r.id === reading.id);
  const preview =
    at && finalValue !== null && startValue !== null
      ? rolloverPreview(last, finalValue, startValue, at, current)
      : null;
  const editDisabled = write.busy || write.checkFirst;
  return (
    <TaskDialog
      title={t("web.meters.reset")}
      intro={`${meter.name} · ${asset.name}`}
      wide
      online={meters.online}
      allowed={meters.actions.manage}
      write={write}
      submit={t(
        kind === "rollover"
          ? "web.meters.recordRollover"
          : "web.meters.recordReplacement",
      )}
      note={t("web.meters.dueShift")}
      onClose={() => meters.showTask(null)}
      onSubmit={() => {
        check.askAll();
        if (!preview || !at || finalValue === null || startValue === null)
          return;
        decide(
          {
            kind,
            old_final: finalValue,
            new_start: startValue,
            effective_at: at,
            ...(preview.counts && reading ? { reading_id: reading.id } : {}),
          },
          t(
            kind === "rollover"
              ? "web.meters.rolloverFailed"
              : "web.meters.replacementFailed",
          ),
        );
      }}
      body={
        <>
          <SegmentedControl
            isField
            className="meter-segments"
            aria-label={t("web.meters.reset")}
            isDisabled={editDisabled}
            selectedKeys={[kind]}
            onSelectionChange={onChoice<"rollover" | "replacement">(setKind)}
          >
            <SegmentedControlItem id="rollover">
              {t("web.meters.rollover")}
            </SegmentedControlItem>
            <SegmentedControlItem id="replacement">
              {t("web.meters.replacement")}
            </SegmentedControlItem>
          </SegmentedControl>
          <p>
            {t(
              kind === "rollover"
                ? "web.meters.rolloverHelp"
                : "web.meters.replacementHelp",
            )}
          </p>
          <Row
            label={t("web.meters.oldFinal")}
            help={
              last
                ? t("web.meters.oldFinalHelp", {
                    value: numberText(last.value),
                  })
                : undefined
            }
            error={check.problems.old}
          >
            {(control) => (
              <UnitInput
                {...control}
                unit={meter.unit}
                className="meter-mono"
                inputMode="decimal"
                value={old}
                onChange={(e) => setOld(e.target.value)}
                onBlur={(e) => check.leave("old", e, old)}
                required
                disabled={editDisabled}
              />
            )}
          </Row>
          <Row
            label={t("web.meters.newStart")}
            help={t("web.meters.newStartHelp")}
            error={check.problems.start}
          >
            {(control) => (
              <UnitInput
                {...control}
                unit={meter.unit}
                className="meter-mono"
                inputMode="decimal"
                value={start}
                onChange={(e) => setStart(e.target.value)}
                onBlur={(e) => check.leave("start", e, start)}
                required
                disabled={editDisabled}
              />
            )}
          </Row>
          <Row label={t("web.meters.changedWhen")} error={check.problems.when}>
            {(control) => (
              <DateTimeField
                {...control}
                today={siteDateTimeInput(
                  new Date().toISOString(),
                  timeZone,
                ).slice(0, 10)}
                value={when}
                onChange={(e) => setWhen(e.target.value)}
                onBlur={(e) => check.leave("when", e, when)}
                required
                disabled={editDisabled}
              />
            )}
          </Row>
          <div className="meter-reset-preview">
            {preview ? (
              <p>
                <strong>{t("web.meters.carryUse")}</strong>{" "}
                <span className="meter-mono">
                  {t("web.meters.carryMath", {
                    before: numberText(preview.before),
                    after: numberText(preview.after),
                    total: readingText(preview.use, meter.unit),
                  })}
                </span>
              </p>
            ) : null}
            {reading && preview ? (
              <p>
                {t(
                  preview.counts
                    ? "web.meters.countsNew"
                    : "web.meters.stillWaiting",
                )}
              </p>
            ) : null}
            {history.pm_plans.length === 0 ? (
              <p>
                {t("web.meters.duePoints")} · {t("web.meters.noPM")}
              </p>
            ) : null}
          </div>
        </>
      }
    />
  );
}
