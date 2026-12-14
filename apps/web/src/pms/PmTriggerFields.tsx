import * as session from "@hum/i18n/session";
import { t } from "@hum/i18n/web";
import {
  type AssetRow,
  type MeterSummary,
  type PmDraft,
  type PmField,
  type PmMeterChoice,
  type PmMeterField,
  type PmMeterReason,
  type PmMeterSetup,
  pmMeterChoices,
  pmPickMeter,
} from "@hum/session";
import { useEffect, useRef, useState } from "react";
import { RadioChoice, RadioDot, RadioGroup } from "@/radio.tsx";
import { Row } from "../asset-types/TypeDialogs.tsx";
import { EditMeterDialog } from "../meters/MeterDialogs.tsx";
import type { Meters } from "../meters/useMeters.ts";
import {
  fixFieldsText,
  meterOptionText,
  meterReasonText,
  readoutText,
  startHelpText,
  timeLeadHelp,
  triggerHelp,
  triggerTitle,
} from "../pm-meter-copy.ts";
import {
  type PmFormField,
  type PmMeterBlock,
  pmAddedMeter,
  pmPickTrigger,
  pmShowsMeter,
  pmShowsTime,
} from "../pm-meter-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { EmptyView, TryAgain } from "../shell/States.tsx";
import "../pm-meter.css";

const TRIGGERS = ["time", "meter", "both"] as const;
const SETTLE_MS = 500;

/** Shows `value` once it has stopped changing for `ms`, so a live region speaks once. */
function useSettled<T>(value: T, ms: number) {
  const [shown, setShown] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setShown(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return shown;
}

export interface PmTriggerFieldsProps {
  draft: PmDraft;
  onDraft: (change: (was: PmDraft) => PmDraft) => void;
  touch: (field: PmFormField) => void;
  /** The form's own time-field errors (`errorOf`). */
  errorOf: (field: PmField) => string | null;
  meterErrors: Partial<Record<PmMeterField, PmMeterReason>>;
  /** The meter field a refused save named. */
  refused?: PmMeterField | null;
  setup: PmMeterSetup;
  block: PmMeterBlock;
  /** `check.leadMax`. */
  leadMax: number | null;
  disabled: boolean;
  timeZone: string;
  onAddMeter: () => void;
  onRetryMeters: () => void;
}

/** The setup's Trigger cards and the block for each picked trigger (DESIGN.md, PM setup, #519). */
export function PmTriggerFields(props: PmTriggerFieldsProps) {
  const { draft, onDraft, disabled } = props;
  const picked = draft.trigger ?? "time";
  return (
    <>
      <div className="pm-field">
        <span id="pm-trigger-label" className="hum-label">
          {t("web.pms.fieldTrigger")}
        </span>
        <RadioGroup
          aria-labelledby="pm-trigger-label"
          value={picked}
          onChange={(value) => {
            const trigger = TRIGGERS.find((v) => v === value);
            if (trigger) onDraft((was) => pmPickTrigger(was, trigger));
          }}
          isDisabled={disabled}
          orientation="horizontal"
          optionsClassName="pm-trigger-options"
        >
          {TRIGGERS.map((trigger) => (
            <RadioChoice
              key={trigger}
              value={trigger}
              className={`pm-mode${picked === trigger ? " is-chosen" : ""}`}
            >
              {({ isSelected }) => (
                <>
                  <RadioDot selected={isSelected} />
                  <span>
                    <span className="pm-mode-title">
                      {triggerTitle(trigger)}
                    </span>
                    <span className="at-help">{triggerHelp(trigger)}</span>
                  </span>
                </>
              )}
            </RadioChoice>
          ))}
        </RadioGroup>
      </div>
      {pmShowsTime(picked) ? <TimeBlock {...props} /> : null}
      {pmShowsMeter(picked) ? <MeterBlock {...props} /> : null}
    </>
  );
}

function TimeBlock({
  draft,
  onDraft,
  touch,
  errorOf,
  leadMax,
  disabled,
}: PmTriggerFieldsProps) {
  const set = (
    key: "interval_days" | "start_on" | "lead_days",
    value: string,
  ) => onDraft((was) => ({ ...was, [key]: value }));
  return (
    <div className="pm-trigger-block">
      <div className="pm-grid">
        <Row
          id="pm-interval_days"
          label={t("web.pms.fieldInterval")}
          help={t("web.pms.fieldIntervalHelp")}
          error={errorOf("interval_days")}
        >
          {(control) => (
            <input
              {...control}
              className="hum-input"
              inputMode="numeric"
              value={draft.interval_days}
              disabled={disabled}
              onChange={(e) => set("interval_days", e.target.value)}
              onBlur={() => touch("interval_days")}
            />
          )}
        </Row>
        <Row
          id="pm-start_on"
          label={t("web.pms.fieldStart")}
          help={t("web.pms.fieldStartHelp")}
          error={errorOf("start_on")}
        >
          {(control) => (
            <input
              {...control}
              type="date"
              className="hum-input"
              value={draft.start_on}
              disabled={disabled}
              onChange={(e) => set("start_on", e.target.value)}
              onBlur={() => touch("start_on")}
            />
          )}
        </Row>
      </div>
      <Row
        id="pm-lead_days"
        label={t("web.pms.fieldLead")}
        help={timeLeadHelp(leadMax, draft.interval_days)}
        error={errorOf("lead_days")}
      >
        {(control) => (
          <input
            {...control}
            className="hum-input"
            inputMode="numeric"
            value={draft.lead_days}
            disabled={disabled}
            onChange={(e) => set("lead_days", e.target.value)}
            onBlur={() => touch("lead_days")}
          />
        )}
      </Row>
    </div>
  );
}

function MeterSelect({
  choices,
  value,
  error,
  disabled,
  onPick,
  onBlur,
}: {
  choices: readonly PmMeterChoice[];
  value: string;
  error: string | null;
  disabled: boolean;
  onPick: (choice: PmMeterChoice | null) => void;
  onBlur?: () => void;
}) {
  return (
    <Row
      id="pm-meter_id"
      label={session.t("session.pm-meter.meter")}
      help={session.t("session.pm-meter.meterHelp")}
      error={error}
    >
      {(control) => (
        <select
          {...control}
          className="hum-input"
          value={value}
          disabled={disabled}
          onChange={(e) =>
            onPick(choices.find((c) => c.id === e.target.value) ?? null)
          }
          onBlur={onBlur}
        >
          <option value="">{t("web.pm-meter.pickMeter")}</option>
          {choices.map((choice) => (
            <option key={choice.id} value={choice.id}>
              {meterOptionText(choice)}
            </option>
          ))}
        </select>
      )}
    </Row>
  );
}

function MeterBlock(props: PmTriggerFieldsProps) {
  const { block, disabled, onDraft } = props;
  switch (block.kind) {
    case "no_asset":
      return (
        <div className="pm-trigger-block">
          <MeterSelect
            choices={[]}
            value=""
            error={null}
            disabled
            onPick={() => {}}
          />
        </div>
      );
    case "loading":
      return (
        <div className="pm-trigger-block pm-meter-loading" aria-busy="true">
          <span className="hum-skeleton" aria-hidden="true" />
          <span className="hum-skeleton" aria-hidden="true" />
          <span className="hum-skeleton" aria-hidden="true" />
          <p className="pm-muted" role="status">
            {session.t("session.pm-meter.loadingMeters")}
          </p>
        </div>
      );
    case "failed":
      return (
        <div className="pm-trigger-block pm-preview-failed" role="alert">
          <p>
            <strong>{session.t("session.pm-meter.loadFailed")}</strong>
          </p>
          <p>{session.t("session.pm-meter.loadFailedBody")}</p>
          {block.retry ? <TryAgain onClick={props.onRetryMeters} /> : null}
        </div>
      );
    case "empty":
      return (
        <EmptyView
          title={session.t("session.pm-meter.noMeter.title")}
          body={
            block.add === "ask"
              ? session.t("session.pm-meter.noMeter.askPlanner")
              : session.t("session.pm-meter.noMeter.body")
          }
          detail={
            <p className="pm-muted">
              {block.add === "add"
                ? session.t("session.pm-meter.noMeter.draftStays")
                : session.t("session.pm-meter.noMeter.useTime")}
            </p>
          }
          actions={
            block.add === "add" ? (
              <button
                id="pm-add-meter"
                type="button"
                className="hum-btn hum-btn--secondary"
                disabled={disabled}
                onClick={props.onAddMeter}
              >
                <Icon id="plus" size={14} />
                {session.t("session.pm-meter.noMeter.add")}
              </button>
            ) : undefined
          }
        />
      );
    case "choose":
      return (
        <MeterFields
          {...props}
          choices={block.choices}
          chosen={block.chosen}
          onPick={(choice) =>
            onDraft((was) =>
              choice ? pmPickMeter(was, choice) : { ...was, meter_id: "" },
            )
          }
        />
      );
  }
}

function MeterFields({
  draft,
  onDraft,
  touch,
  meterErrors,
  refused,
  setup,
  disabled,
  timeZone,
  choices,
  chosen,
  onPick,
}: PmTriggerFieldsProps & {
  choices: PmMeterChoice[];
  chosen: PmMeterChoice | null;
  onPick: (choice: PmMeterChoice | null) => void;
}) {
  const unit = chosen?.unit ?? "";
  const errorOf = (field: PmMeterField) => {
    const reason = meterErrors[field];
    if (reason) return meterReasonText(reason);
    return refused === field ? t("web.pms.problem.field") : null;
  };
  const set = (
    key: "meter_interval" | "start_reading" | "meter_lead_percent",
    value: string,
  ) => onDraft((was) => ({ ...was, [key]: value }));
  const readout = useSettled(readoutText(setup.readout, unit), SETTLE_MS);
  const { lead_percent } = setup.limits;
  return (
    <div className="pm-trigger-block">
      <MeterSelect
        choices={choices}
        value={chosen?.id ?? ""}
        error={errorOf("meter_id")}
        disabled={disabled}
        onPick={onPick}
        onBlur={() => touch("meter_id")}
      />
      <div className="pm-trigger-grid">
        <Row
          id="pm-meter_interval"
          label={session.t("session.pm-meter.interval")}
          help={session.t("session.pm-meter.intervalHelp")}
          error={errorOf("meter_interval")}
        >
          {(control) => (
            <span className="pm-unit-input">
              <input
                {...control}
                aria-label={t("web.pm-meter.intervalName", { unit })}
                className="hum-input"
                inputMode="decimal"
                value={draft.meter_interval ?? ""}
                disabled={disabled}
                onChange={(e) => set("meter_interval", e.target.value)}
                onBlur={() => touch("meter_interval")}
              />
              <span aria-hidden="true">{unit}</span>
            </span>
          )}
        </Row>
        <Row
          id="pm-start_reading"
          label={session.t("session.pm-meter.start")}
          help={setup.start ? startHelpText(setup.start, unit, timeZone) : null}
          error={errorOf("start_reading")}
        >
          {(control) => (
            <span className="pm-unit-input">
              <input
                {...control}
                aria-label={t("web.pm-meter.startName", { unit })}
                className="hum-input"
                inputMode="decimal"
                value={draft.start_reading ?? ""}
                disabled={disabled}
                onChange={(e) => set("start_reading", e.target.value)}
                onBlur={() => touch("start_reading")}
              />
              <span aria-hidden="true">{unit}</span>
            </span>
          )}
        </Row>
        <Row
          id="pm-meter_lead_percent"
          label={session.t("session.pm-meter.lead")}
          help={session.t("session.pm-meter.leadHelp")}
          error={errorOf("meter_lead_percent")}
        >
          {(control) => (
            <span className="pm-unit-input">
              <input
                {...control}
                aria-label={t("web.pm-meter.leadName")}
                className="hum-input"
                type="number"
                min={lead_percent.min}
                max={lead_percent.max}
                step={1}
                value={draft.meter_lead_percent ?? ""}
                disabled={disabled}
                onChange={(e) => set("meter_lead_percent", e.target.value)}
                onBlur={() => touch("meter_lead_percent")}
              />
              <span aria-hidden="true">{t("web.pm-meter.percent")}</span>
            </span>
          )}
        </Row>
      </div>
      <p className="pm-meter-readout" aria-live="polite">
        {readout}
      </p>
    </div>
  );
}

/** `Fix N fields to save this PM` after a save try. */
export function PmFixSummary({ count }: { count: number }) {
  return (
    <p className="pm-fix-summary pm-state-note" role="alert">
      <Icon id="alert" size={16} />
      <span>
        {fixFieldsText(count)}. {session.t("session.pm-meter.fixFieldsFocus")}
      </span>
    </p>
  );
}

/**
 * The #517 Add meter dialog over the form. When its save brings a new meter
 * on the asset into the list, `onAdded` gets it as a choice and focus moves
 * to `Meter`; a cancel leaves focus to the dialog's return to `+ Add meter`.
 */
export function PmAddMeter({
  meters,
  asset,
  timeZone,
  onAdded,
}: {
  meters: Meters;
  asset: AssetRow;
  timeZone: string;
  onAdded: (choice: PmMeterChoice) => void;
}) {
  const adding = meters.task?.kind === "add";
  const saved: readonly MeterSummary[] | undefined = meters.list.saved?.value;
  const before = useRef<string[] | null>(null);
  if (adding && !before.current)
    before.current = (saved ?? []).map((m) => m.id);
  useEffect(() => {
    if (adding || !before.current || !saved) return;
    const added = pmAddedMeter(before.current, saved, asset.id);
    if (!added) return;
    before.current = null;
    const choice = pmMeterChoices([added], asset.id)[0];
    if (!choice) return;
    onAdded(choice);
    requestAnimationFrame(() =>
      document.getElementById("pm-meter_id")?.focus(),
    );
  }, [adding, saved, asset.id, onAdded]);
  return adding ? (
    <EditMeterDialog meters={meters} asset={asset} timeZone={timeZone} />
  ) : null;
}
