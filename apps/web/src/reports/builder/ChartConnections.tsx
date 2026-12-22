import { t } from "@hum/i18n/web";
import {
  isUnresolvedReportChart,
  type ReportChart,
  type ReportContent,
  type ReportLink,
} from "@hum/session";
import { useState } from "react";
import { Checkbox } from "@/checkbox.tsx";
import { Switch } from "@/switch.tsx";
import {
  type ConnectionEffect,
  connectCharts,
  datesOf,
  effectBetween,
  linkChart,
  linkOf,
  type ReportEdit,
} from "./builder-edits.ts";
import { chartName, fieldText } from "./builder-words.ts";
import { SelectField } from "./fields.tsx";
import { type LinkTargets, linkFits, passableFilters } from "./link-targets.ts";

const EFFECTS: readonly ConnectionEffect[] = ["none", "filter", "highlight"];
const NOWHERE = "none";

interface ConnectionProps {
  content: ReportContent;
  chart: ReportChart;
  edit: ReportEdit;
  newId: () => string;
  disabled: boolean;
}

function LinkFields({
  content,
  chart,
  edit,
  newId,
  disabled,
  targets,
}: ConnectionProps & { targets: LinkTargets }) {
  const [refused, setRefused] = useState<string | null>(null);
  const link = linkOf(content, chart.id);
  if (targets.state === "loading")
    return <p className="rb-note">{t("web.report-builder.link.loading")}</p>;
  if (targets.state === "failed")
    return (
      <div>
        <p className="hum-field-error" role="alert">
          {t("web.report-builder.link.failed")}
        </p>
        <button type="button" className="rb-text-btn" onClick={targets.retry}>
          {t("web.report-builder.tryAgain")}
        </button>
      </div>
    );
  const { reports } = targets;
  const known = reports.some(({ id }) => id === link?.report);
  const set = (next: Omit<ReportLink, "from">) => {
    const to = reports.find(({ id }) => id === next.report);
    if (to && !linkFits(content, chart.id, next, to)) {
      setRefused(t("web.report-builder.link.refused", { report: to.name }));
      return;
    }
    setRefused(null);
    edit((now) => linkChart(now, chart.id, next, newId));
  };
  const hasDates =
    chart.dates !== null &&
    datesOf(chart, content.definition.dates ?? null) !== null;
  return (
    <>
      <SelectField
        label={t("web.report-builder.link.label")}
        value={link?.report ?? NOWHERE}
        disabled={disabled}
        error={refused}
        choices={[
          { value: NOWHERE, label: t("web.report-builder.link.none") },
          ...(link && !known
            ? [
                {
                  value: link.report,
                  label: t("web.report-builder.link.missing"),
                },
              ]
            : []),
          ...reports.map(({ id, name }) => ({ value: id, label: name })),
        ]}
        onChange={(report) => {
          if (report !== NOWHERE) {
            set({ report, pass: { dates: false, filters: [] } });
            return;
          }
          setRefused(null);
          edit((now) => linkChart(now, chart.id, null, newId));
        }}
      />
      {link ? (
        <fieldset className="rb-group" disabled={disabled}>
          <legend className="hum-field-help">
            {t("web.report-builder.link.pass")}
          </legend>
          <Switch
            labelPlacement="start"
            isSelected={link.pass.dates}
            isDisabled={disabled || (!hasDates && !link.pass.dates)}
            onChange={(dates) =>
              set({ report: link.report, pass: { ...link.pass, dates } })
            }
          >
            {t("web.report-builder.link.dates")}
          </Switch>
          {[...new Set([...link.pass.filters, ...passableFilters(chart)])].map(
            (field) => (
              <Checkbox
                key={field}
                isSelected={link.pass.filters.includes(field)}
                isDisabled={disabled}
                onChange={(on) => {
                  const others = link.pass.filters.filter(
                    (each) => each !== field,
                  );
                  set({
                    report: link.report,
                    pass: {
                      ...link.pass,
                      filters: on ? [...others, field] : others,
                    },
                  });
                }}
              >
                {fieldText(field)}
              </Checkbox>
            ),
          )}
        </fieldset>
      ) : null}
    </>
  );
}

/** What happens elsewhere when a reader selects one of this chart's groups. */
export function ChartConnections(
  props: ConnectionProps & { targets: LinkTargets },
) {
  const { content, chart, edit, newId, disabled } = props;
  if (chart.group === null)
    return <p className="rb-note">{t("web.report-builder.connect.group")}</p>;
  const others = content.definition.charts.flatMap((each) =>
    isUnresolvedReportChart(each) || each.id === chart.id ? [] : [each],
  );
  return (
    <>
      <p className="hum-field-help">{t("web.report-builder.connect.help")}</p>
      {others.map((other) => (
        <SelectField<ConnectionEffect>
          key={other.id}
          label={chartName(other)}
          value={effectBetween(content, chart.id, other.id)}
          disabled={disabled}
          choices={EFFECTS.map((effect) => ({
            value: effect,
            label: t(`web.report-builder.connect.${effect}`),
          }))}
          onChange={(effect) =>
            edit((now) => connectCharts(now, chart.id, other.id, effect, newId))
          }
        />
      ))}
      <LinkFields {...props} />
    </>
  );
}
