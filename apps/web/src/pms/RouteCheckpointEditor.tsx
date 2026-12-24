import { t } from "@hum/i18n/web";
import type { MeterSummary, RouteStopReading } from "@hum/session";
import { type ReactNode, useId, useState } from "react";
import { Select } from "@/select.tsx";
import { meterDate, readingText } from "../meters-copy.ts";
import { stopLabel } from "../routes-copy.ts";
import type { RouteDraftStop, RouteProblem } from "../routes-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { TryAgain } from "../shell/States.tsx";
import { ChecklistPanel } from "./PmContents.tsx";
import type { Pms } from "./usePms.ts";
import type { StopMeters } from "./useRouteMeters.ts";

/** The selected checkpoint: the steps and meter readings at its asset. */
export function RouteCheckpointEditor({
  pms,
  siteName,
  timeZone,
  stop,
  number,
  total,
  inPlace,
  meters,
  onRetryMeters,
  problem,
  notify,
  onChange,
  onRemove,
}: {
  pms: Pms;
  siteName: string;
  timeZone: string;
  stop: RouteDraftStop;
  number: number;
  total: number;
  /** Opened under its own row, which already names the asset. */
  inPlace: boolean;
  /** Absent until the asset's meters are read. */
  meters: StopMeters | undefined;
  onRetryMeters: () => void;
  /** What the save stopped on at this checkpoint. */
  problem: RouteProblem | null;
  notify: (message: string) => void;
  onChange: (
    change: Partial<Pick<RouteDraftStop, "checklist" | "readings">>,
  ) => void;
  onRemove: () => void;
}) {
  const label = stopLabel(stop);
  const step =
    problem && problem.item !== undefined && problem.problem !== "meter_twice"
      ? {
          field: "checklist" as const,
          problem: problem.problem,
          index: problem.item,
        }
      : null;
  const remove = (
    <button
      type="button"
      className="hum-btn hum-btn--secondary route-remove"
      onClick={onRemove}
    >
      {t("web.routes.removeFromRoute")}
    </button>
  );
  return (
    <section
      className={inPlace ? "route-editor is-in-place" : "route-plate"}
      aria-label={label}
    >
      <header className="route-editor-head">
        <div>
          <p className="pm-eyebrow">
            {t("web.routes.checkpointOf", { number, total })}
          </p>
          {inPlace ? null : (
            <p className="route-stop-name route-editor-name">
              <span className="route-strong">
                {stop.asset_name ?? t("web.routes.unnamedAsset")}
              </span>
              {stop.asset_code ? (
                <span className="hum-tag-id">{stop.asset_code}</span>
              ) : null}
            </p>
          )}
        </div>
        {inPlace ? null : remove}
      </header>
      <EditorPart
        title={t("web.routes.checklist")}
        count={stop.checklist.length}
      >
        <ChecklistPanel
          pms={pms}
          id={null}
          siteName={siteName}
          steps={stop.checklist}
          saved={null}
          problem={step}
          notify={notify}
          onChange={(checklist) => onChange({ checklist })}
          empty={t("web.routes.noSteps")}
          templates={false}
        />
      </EditorPart>
      <EditorPart
        title={t("web.routes.meterReadings")}
        count={stop.readings.length}
      >
        <Readings
          readings={stop.readings}
          label={label}
          meters={meters}
          online={pms.online}
          timeZone={timeZone}
          onRetry={onRetryMeters}
          onChange={(readings) => onChange({ readings })}
        />
      </EditorPart>
      {inPlace ? <div className="route-editor-foot">{remove}</div> : null}
    </section>
  );
}

function EditorPart({
  title,
  count,
  children,
}: {
  title: string;
  count: number;
  children: ReactNode;
}) {
  return (
    <div className="route-editor-part">
      <h3 className="route-editor-title">
        {title} <span className="route-count">{count}</span>
      </h3>
      {children}
    </div>
  );
}

function Readings({
  readings,
  label,
  meters,
  online,
  timeZone,
  onRetry,
  onChange,
}: {
  readings: RouteStopReading[];
  label: string;
  meters: StopMeters | undefined;
  online: boolean;
  timeZone: string;
  onRetry: () => void;
  onChange: (readings: RouteStopReading[]) => void;
}) {
  const [choosing, setChoosing] = useState(false);
  const known = meters && !meters.failed ? meters.meters : null;
  const left = (meters?.meters ?? []).filter(
    (meter) => !readings.some((reading) => reading.meter_id === meter.id),
  );
  const add = (meter: MeterSummary) => {
    setChoosing(false);
    onChange([...readings, { meter_id: meter.id, required: true }]);
  };

  if (known?.length === 0 && readings.length === 0)
    return (
      <div className="route-none">
        <div>
          <p className="route-strong">{t("web.meters.noMeters")}</p>
          <p className="route-second">{t("web.meters.noMetersEditor")}</p>
        </div>
      </div>
    );
  return (
    <>
      {readings.length > 0 ? (
        <ul className="route-readings">
          {readings.map((reading) => (
            <ReadingRow
              key={reading.meter_id}
              reading={reading}
              meter={meters?.meters.find((m) => m.id === reading.meter_id)}
              gone={known !== null}
              timeZone={timeZone}
              onRequired={(required) =>
                onChange(
                  readings.map((r) => (r === reading ? { ...r, required } : r)),
                )
              }
              onRemove={() => onChange(readings.filter((r) => r !== reading))}
            />
          ))}
        </ul>
      ) : known ? (
        <p className="pm-carry-empty">{t("web.routes.noReadings")}</p>
      ) : null}
      {!meters ? (
        <p className="route-second" role="status">
          {online
            ? t("web.routes.metersLoading")
            : t("web.routes.metersOffline")}
        </p>
      ) : meters.failed ? (
        <div className="pm-form-note is-alert" role="alert">
          <Icon id="alert" size={16} />
          <p>{t("web.routes.metersFailed")}</p>
          <TryAgain onClick={onRetry} disabled={!online} />
        </div>
      ) : choosing ? (
        <MeterChoice
          meters={left}
          onCancel={() => setChoosing(false)}
          onAdd={add}
        />
      ) : left.length > 0 ? (
        <div className="route-add-row">
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={() => {
              const [only, ...more] = left;
              if (only && more.length === 0) add(only);
              else setChoosing(true);
            }}
          >
            <Icon id="plus" size={14} />
            {t("web.routes.addReading")}
          </button>
          <p className="route-second">
            {t("web.routes.metersOn", { asset: label })}
          </p>
        </div>
      ) : null}
    </>
  );
}

function ReadingRow({
  reading,
  meter,
  gone,
  timeZone,
  onRequired,
  onRemove,
}: {
  reading: RouteStopReading;
  meter: MeterSummary | undefined;
  /** The asset's meters are read, so one that isn't there has left it. */
  gone: boolean;
  timeZone: string;
  onRequired: (required: boolean) => void;
  onRemove: () => void;
}) {
  const name = meter?.name ?? t("web.routes.meterUnknown");
  const last = meter?.last_confirmed;
  return (
    <li className="route-reading">
      <div className="route-stop-text">
        <p className="route-strong">{name}</p>
        <p className="route-second">
          {last && meter
            ? t("web.routes.lastConfirmed", {
                reading: readingText(last.value, meter.unit),
                date: meterDate(last.at, timeZone, false),
              })
            : meter
              ? t("web.meters.noConfirmed")
              : gone
                ? t("web.routes.meterGone")
                : null}
        </p>
      </div>
      <Select
        className="hum-input route-required"
        aria-label={t("web.routes.readingNeeded", { meter: name })}
        value={reading.required ? "required" : "optional"}
        onChange={(e) => onRequired(e.target.value === "required")}
      >
        <option value="required">{t("web.routes.required")}</option>
        <option value="optional">{t("web.routes.optional")}</option>
      </Select>
      <button
        type="button"
        className="co-icon-button"
        aria-label={t("web.routes.removeReading", { meter: name })}
        onClick={onRemove}
      >
        <Icon id="close" size={16} />
      </button>
    </li>
  );
}

function MeterChoice({
  meters,
  onCancel,
  onAdd,
}: {
  meters: readonly MeterSummary[];
  onCancel: () => void;
  onAdd: (meter: MeterSummary) => void;
}) {
  const id = useId();
  const [chosen, setChosen] = useState(meters[0]?.id ?? "");
  const meter = meters.find((m) => m.id === chosen);
  return (
    <div className="route-meter-choice">
      <label className="hum-label" htmlFor={id}>
        {t("web.routes.pickMeter")}
      </label>
      <Select
        id={id}
        className="hum-input"
        // biome-ignore lint/a11y/noAutofocus: the button that opened it is gone.
        autoFocus
        value={chosen}
        onChange={(e) => setChosen(e.target.value)}
      >
        {meters.map((m) => (
          <option key={m.id} value={m.id}>
            {m.name}
          </option>
        ))}
      </Select>
      <button
        type="button"
        className="hum-btn hum-btn--secondary"
        disabled={!meter}
        onClick={() => meter && onAdd(meter)}
      >
        {t("web.routes.addThisReading")}
      </button>
      <button type="button" className="hum-btn pm-ghost" onClick={onCancel}>
        {t("web.pms.cancel")}
      </button>
    </div>
  );
}
