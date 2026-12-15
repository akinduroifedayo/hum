import { t } from "@hum/i18n/web";
import {
  PM_DEFAULT_SHARE,
  pmPercent,
  type RouteLocation,
  type RoutePreview,
  routeDayText,
  urgencies,
  urgencyLabels,
} from "@hum/session";
import type { ReactNode } from "react";
import { RadioChoice, RadioDot, RadioGroup } from "@/radio.tsx";
import { Row } from "../asset-types/TypeDialogs.tsx";
import { modeHelp } from "../pm-meter-copy.ts";
import { toleranceText } from "../pms-copy.ts";
import { routeOpensText, routePathText } from "../routes-copy.ts";
import type { RouteDraft, RouteField } from "../routes-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { TryAgain } from "../shell/States.tsx";
import type { Pms } from "./usePms.ts";

/** What a field's control is called, so an error in the summary can open it. */
export const routeFieldId = (field: RouteField) => `route-${field}`;

interface FieldProps {
  draft: RouteDraft;
  set: <K extends keyof RouteDraft>(key: K, value: RouteDraft[K]) => void;
  touch: (field: RouteField) => void;
  errorOf: (field: RouteField) => string | null;
  disabled: boolean;
}

export function RouteFields({
  locations,
  onLocation,
  pms,
  preview,
  previewProblem,
  more,
  ownShare,
  siteShare,
  ...fields
}: FieldProps & {
  locations: readonly RouteLocation[];
  onLocation: (id: string) => void;
  pms: Pms;
  preview: RoutePreview;
  previewProblem: "dailyLead" | "invalid" | null;
  more: { open: boolean; onToggle: () => void };
  /** The share the route was saved with; null inherits the site's. */
  ownShare: number | null;
  siteShare: number | null;
}) {
  const { draft, set, touch, errorOf, disabled } = fields;
  const { lookups } = pms;
  return (
    <fieldset
      className="pm-card route-fields"
      aria-label={t("web.routes.crumb")}
      disabled={disabled}
    >
      <div className="route-grid">
        <Row
          id={routeFieldId("title")}
          label={t("web.routes.name")}
          error={errorOf("title")}
        >
          {(control) => (
            <input
              {...control}
              className="hum-input"
              value={draft.title}
              onChange={(e) => set("title", e.target.value)}
              onBlur={() => touch("title")}
            />
          )}
        </Row>
        <div className="route-field">
          <Row
            id={routeFieldId("location_id")}
            label={t("web.routes.location")}
            error={errorOf("location_id")}
          >
            {(control) => (
              <select
                {...control}
                className="hum-input"
                value={draft.location_id}
                aria-busy={(!lookups && pms.online) || undefined}
                onChange={(e) => onLocation(e.target.value)}
                onBlur={() => touch("location_id")}
              >
                {draft.location_id ? null : (
                  <option value="">{t("web.routes.chooseLocation")}</option>
                )}
                {locations.map((location) => (
                  <option key={location.id} value={location.id}>
                    {routePathText(location)}
                  </option>
                ))}
              </select>
            )}
          </Row>
          {lookups?.locationsFailed ? (
            <p className="pm-form-inline-note" role="alert">
              {t("web.routes.locationsFailed")}{" "}
              <TryAgain onClick={pms.reloadLookups} />
            </p>
          ) : null}
        </div>
        <DaysRow
          {...fields}
          field="interval_days"
          label={t("web.routes.repeatsEvery")}
          unit={
            Number(draft.interval_days) === 1
              ? t("web.routes.intervalDayUnit")
              : t("web.routes.days")
          }
        />
        <Row
          id={routeFieldId("start_on")}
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
              onChange={(e) => set("start_on", e.target.value)}
              onBlur={() => touch("start_on")}
            />
          )}
        </Row>
        <DaysRow
          {...fields}
          field="lead_days"
          label={t("web.routes.createOrder")}
          unit={
            Number(draft.lead_days) === 1
              ? t("web.routes.leadDayUnit")
              : t("web.routes.daysBeforeDue")
          }
        />
      </div>
      <PreviewLine preview={preview} problem={previewProblem} />
      <div className="route-more">
        <button
          type="button"
          className="route-more-toggle"
          aria-expanded={more.open}
          onClick={more.onToggle}
        >
          <Icon id={more.open ? "chevron-down" : "chevron-right"} size={16} />
          {t("web.routes.more")}
        </button>
        {more.open ? (
          <MoreFields
            {...fields}
            pms={pms}
            ownShare={ownShare}
            siteShare={siteShare ?? PM_DEFAULT_SHARE}
          />
        ) : null}
      </div>
    </fieldset>
  );
}

function DaysRow({
  draft,
  set,
  touch,
  errorOf,
  field,
  label,
  unit,
}: FieldProps & {
  field: "interval_days" | "lead_days";
  label: string;
  unit: string;
}) {
  const id = routeFieldId(field);
  return (
    <Row id={id} label={label} error={errorOf(field)}>
      {(control) => (
        <div className="route-days">
          <input
            {...control}
            className="hum-input"
            inputMode="numeric"
            aria-describedby={[control["aria-describedby"], `${id}-unit`]
              .filter(Boolean)
              .join(" ")}
            value={draft[field]}
            onChange={(e) => set(field, e.target.value)}
            onBlur={() => touch(field)}
          />
          <span id={`${id}-unit`}>{unit}</span>
        </div>
      )}
    </Row>
  );
}

function PreviewLine({
  preview,
  problem,
}: {
  preview: RoutePreview;
  problem: "dailyLead" | "invalid" | null;
}) {
  let body: ReactNode;
  if (preview.kind === "ready") {
    const dates = preview.due.map(routeDayText);
    if (preview.rest === "after_completion")
      dates.push(t("web.routes.previewAfter"));
    body = (
      <p className="route-preview-line">
        <span>{dates.join(" · ")}</span>
        <span className="route-preview-dot" aria-hidden="true">
          {" · "}
        </span>
        <span className="route-preview-opens">
          {routeOpensText(preview.opens)}
        </span>
      </p>
    );
  } else
    body = (
      <p className="route-second">
        {preview.kind === "failed"
          ? t("web.pms.previewFailed")
          : problem === "dailyLead"
            ? t("web.routes.previewDailyLead")
            : problem === "invalid"
              ? t("web.routes.previewInvalid")
              : t("web.pms.previewEmpty")}
      </p>
    );
  return (
    <div className="route-preview">
      <p className="pm-eyebrow">{t("web.routes.preview")}</p>
      {body}
    </div>
  );
}

/** The #518 fields a route holds as any PM does. */
function MoreFields({
  draft,
  set,
  touch,
  errorOf,
  disabled,
  pms,
  ownShare,
  siteShare,
}: FieldProps & { pms: Pms; ownShare: number | null; siteShare: number }) {
  const { lookups } = pms;
  return (
    <div className="route-more-fields">
      <div className="pm-field">
        <span id="route-mode-label" className="hum-label">
          {t("web.pms.fieldMode")}
        </span>
        <RadioGroup
          aria-labelledby="route-mode-label"
          value={draft.mode}
          onChange={(mode) =>
            set("mode", mode === "floating" ? "floating" : "fixed")
          }
          isDisabled={disabled}
          orientation="horizontal"
          optionsClassName="pm-mode-options"
        >
          {(["fixed", "floating"] as const).map((mode) => (
            <RadioChoice
              key={mode}
              value={mode}
              className={`pm-mode${draft.mode === mode ? " is-chosen" : ""}`}
            >
              {({ isSelected }) => (
                <>
                  <RadioDot selected={isSelected} />
                  <span>
                    <span className="pm-mode-title">
                      {mode === "fixed"
                        ? t("web.pms.mode.fixed")
                        : t("web.pms.mode.floating")}
                    </span>
                    <span className="at-help">{modeHelp(mode, "time")}</span>
                  </span>
                </>
              )}
            </RadioChoice>
          ))}
        </RadioGroup>
      </div>
      {lookups?.workFailed ? (
        <p className="pm-form-inline-note">
          {t("web.pms.lookupsFailed")} <TryAgain onClick={pms.reloadLookups} />
        </p>
      ) : null}
      <div className="route-grid">
        {pms.may.editTolerance ? (
          <>
            <Row
              label={t("web.pms.fieldTolerance")}
              help={t("web.pms.fieldToleranceHelp")}
            >
              {(control) => (
                <select
                  {...control}
                  className="hum-input"
                  value={draft.tolerance}
                  onChange={(e) =>
                    set("tolerance", e.target.value === "pm" ? "pm" : "site")
                  }
                >
                  <option value="site">
                    {t("web.pms.toleranceUseSite", {
                      percent: pmPercent(siteShare),
                    })}
                  </option>
                  <option value="pm">{t("web.pms.toleranceSetPm")}</option>
                </select>
              )}
            </Row>
            {draft.tolerance === "pm" ? (
              <Row
                id={routeFieldId("tolerance_share")}
                label={t("web.pms.fieldTolerancePercent")}
                error={errorOf("tolerance_share")}
              >
                {(control) => (
                  <input
                    {...control}
                    className="hum-input"
                    inputMode="decimal"
                    value={draft.tolerance_percent}
                    onChange={(e) => set("tolerance_percent", e.target.value)}
                    onBlur={() => touch("tolerance_share")}
                  />
                )}
              </Row>
            ) : null}
          </>
        ) : (
          <div className="at-row-field">
            <p className="hum-label">{t("web.pms.fieldTolerance")}</p>
            <p className="pm-readout-line">
              {toleranceText({
                share: ownShare ?? siteShare,
                source: ownShare === null ? "site" : "pm",
                days: 0,
              })}
            </p>
            <p className="at-help">{t("web.pms.toleranceReadoutHelp")}</p>
          </div>
        )}
        <Row
          id={routeFieldId("default_crew_id")}
          label={t("web.pms.fieldCrew")}
          error={errorOf("default_crew_id")}
        >
          {(control) => (
            <select
              {...control}
              className="hum-input"
              value={draft.default_crew_id}
              disabled={lookups?.workFailed}
              onChange={(e) => set("default_crew_id", e.target.value)}
            >
              <option value="">{t("web.pms.none")}</option>
              {(lookups?.crews ?? [])
                .filter(
                  (crew) =>
                    crew.archived_at === null ||
                    crew.id === draft.default_crew_id,
                )
                .map((crew) => (
                  <option key={crew.id} value={crew.id}>
                    {crew.name}
                  </option>
                ))}
            </select>
          )}
        </Row>
        <Row
          label={t("web.pms.fieldUrgency")}
          help={t("web.pms.fieldUrgencyHelp")}
        >
          {(control) => (
            <select
              {...control}
              className="hum-input"
              value={draft.urgency}
              onChange={(e) =>
                set(
                  "urgency",
                  urgencies.find((u) => u === e.target.value) ?? "normal",
                )
              }
            >
              {urgencies.map((urgency) => (
                <option key={urgency} value={urgency}>
                  {urgencyLabels[urgency]}
                </option>
              ))}
            </select>
          )}
        </Row>
        <Row
          id={routeFieldId("sub_type_id")}
          label={t("web.pms.fieldSubType")}
          error={errorOf("sub_type_id")}
        >
          {(control) => (
            <select
              {...control}
              className="hum-input"
              value={draft.sub_type_id}
              disabled={lookups?.workFailed}
              onChange={(e) => set("sub_type_id", e.target.value)}
            >
              <option value="">{t("web.pms.none")}</option>
              {(lookups?.subTypes ?? []).map((subType) => (
                <option key={subType.id} value={subType.id}>
                  {subType.name}
                </option>
              ))}
            </select>
          )}
        </Row>
        <Row
          id={routeFieldId("estimated_hours")}
          label={t("web.pms.fieldHours")}
          error={errorOf("estimated_hours")}
        >
          {(control) => (
            <input
              {...control}
              className="hum-input"
              inputMode="decimal"
              value={draft.estimated_hours}
              onChange={(e) => set("estimated_hours", e.target.value)}
              onBlur={() => touch("estimated_hours")}
            />
          )}
        </Row>
      </div>
    </div>
  );
}
