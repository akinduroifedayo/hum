import { t } from "@hum/i18n/web";
import {
  MAX_REPORT_NAME,
  type ReportRecordField,
  reportFromTemplate,
  reportMeasureLabel,
  type SavedReportTemplate,
} from "@hum/session";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { usePmRead } from "../../pms/usePms.ts";
import { createReportBuilderApi } from "../../report-builder-api.ts";
import { Icon } from "../../shell/Icon.tsx";
import { TryAgain } from "../../shell/States.tsx";
import {
  createRecordLoaders,
  createReportRecords,
} from "../builder/report-records.ts";
import {
  ActionNotice,
  Choice,
  Loaded,
  ManagedRow,
  NameForm,
} from "./pieces.tsx";
import {
  isStale,
  type NewReport,
  starterIds,
  starterName,
  starterReport,
} from "./report-library-model.ts";
import {
  templateRecordChoices,
  templateRecordKey,
} from "./template-records.ts";
import { useLibraryAction } from "./useLibrary.ts";

const reports = createReportBuilderApi();
const newId = () => crypto.randomUUID();

const fieldText = (field: ReportRecordField): string => {
  switch (field) {
    case "asset":
      return t("web.report-library.field.asset");
    case "location":
      return t("web.report-library.field.location");
    case "assignee":
      return t("web.report-library.field.assignee");
    case "crew":
      return t("web.report-library.field.crew");
    case "plan":
      return t("web.report-library.field.plan");
    case "asset_type":
      return t("web.report-library.field.assetType");
    case "part":
      return t("web.report-library.field.part");
    case "storeroom":
      return t("web.report-library.field.storeroom");
  }
};

export function ReportTemplates({
  siteId,
  online,
  onSignedOut,
  onStart,
}: {
  siteId: string;
  online: boolean;
  onSignedOut: () => void;
  onStart: (report: NewReport) => void;
}) {
  const read = usePmRead(
    `templates:${siteId}`,
    true,
    online,
    useCallback(() => reports.templates(siteId), [siteId]),
    onSignedOut,
  );
  const action = useLibraryAction(onSignedOut);
  const [chosen, setChosen] = useState<SavedReportTemplate | null>(null);
  if (chosen)
    return (
      <FillTemplate
        siteId={siteId}
        online={online}
        template={chosen}
        onBack={() => setChosen(null)}
        onStart={onStart}
      />
    );
  return (
    <div className="rl-stack">
      <h3>{t("web.report-library.templates.starters")}</h3>
      <ul className="rl-list">
        {starterIds.map((id) => (
          <li key={id}>
            <button
              type="button"
              className="rl-open"
              onClick={() => onStart(starterReport(id, newId))}
            >
              <span className="hum-type-row-title">{starterName(id)}</span>
              <Icon id="chevron-right" size={16} />
            </button>
          </li>
        ))}
      </ul>
      <h3>{t("web.report-library.templates.yours")}</h3>
      <Loaded
        read={read}
        online={online}
        title={t("web.report-library.templates.failed")}
      >
        {(templates) =>
          templates.length === 0 ? (
            <p className="rl-empty">{t("web.report-library.templates.none")}</p>
          ) : (
            <ul className="rl-list">
              {templates.map((template) => (
                <ManagedRow
                  key={template.id}
                  name={template.name}
                  meta={t("web.report-library.templates.charts", {
                    count: template.definition.charts.length,
                  })}
                  onOpen={() => setChosen(template)}
                >
                  <NameForm
                    key={template.name}
                    label={t("web.report-library.rename")}
                    submit={t("web.report-library.renameSave")}
                    initial={template.name}
                    max={MAX_REPORT_NAME}
                    busy={action.busy}
                    disabled={!online || action.busy}
                    onSubmit={(name) =>
                      void action.run(
                        () =>
                          reports.saveTemplate(siteId, template.id, {
                            name,
                            revision: template.revision,
                            definition: template.definition,
                          }),
                        () => {
                          read.reload();
                          return t("web.report-library.templates.renamed");
                        },
                        (error) => {
                          if (isStale(error)) read.reload();
                        },
                      )
                    }
                  />
                </ManagedRow>
              ))}
            </ul>
          )
        }
      </Loaded>
      <ActionNotice action={action} />
    </div>
  );
}

const ALL = "all";
const noSubscription = () => () => {};
const offlineVersion = () => 0;

export function FillTemplate({
  siteId,
  online,
  template,
  onBack,
  onStart,
}: {
  siteId: string;
  online: boolean;
  template: SavedReportTemplate;
  onBack: () => void;
  onStart: (report: NewReport) => void;
}) {
  const [name, setName] = useState(template.name);
  const [picked, setPicked] = useState<Record<string, string | null>>({});
  const id = useId();
  const { charts, choose } = template.definition;
  const records = useMemo(
    () => (online ? createReportRecords(siteId, createRecordLoaders()) : null),
    [siteId, online],
  );
  const fields = useMemo(
    () => [...new Set(choose.map(({ field }) => field))],
    [choose],
  );
  const load = useCallback(() => {
    if (records) fields.forEach(records.load);
  }, [records, fields]);
  useEffect(load, [load]);
  useSyncExternalStore(
    records?.subscribe ?? noSubscription,
    records?.version ?? offlineVersion,
    offlineVersion,
  );
  const failed = fields.some(
    (field) => records?.current(field).state === "failed",
  );
  const choices = templateRecordChoices(choose, picked, records);
  return (
    <form
      className="rl-stack"
      onSubmit={(event) => {
        event.preventDefault();
        const selected = templateRecordChoices(choose, picked, records);
        if (!name.trim() || selected === null) return;
        const made = reportFromTemplate(template.definition, selected, newId);
        if ("definition" in made)
          onStart({ name: name.trim(), definition: made.definition });
      }}
    >
      <div className="rl-field">
        <label className="hum-label" htmlFor={id}>
          {t("web.report-library.templates.name")}
        </label>
        <input
          id={id}
          className="hum-input"
          maxLength={MAX_REPORT_NAME}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      {choose.map((choice) => {
        const { chart, field } = choice;
        const key = templateRecordKey(choice);
        const list = records?.current(field);
        const options = list?.state === "ready" ? list.options : [];
        const pickedId = picked[key];
        const value =
          list?.state !== "ready"
            ? ""
            : pickedId === null
              ? ALL
              : (options.find(({ id }) => id === pickedId)?.id ?? "");
        const at = charts.findIndex((each) => each.id === chart);
        const measure = charts[at]?.measure;
        return (
          <Choice
            key={key}
            label={t("web.report-library.templates.recordFor", {
              field: fieldText(field),
              number: at + 1,
              chart: measure ? reportMeasureLabel(measure) : "",
            })}
            value={value}
            disabled={list?.state !== "ready"}
            onChange={(record) =>
              setPicked((was) => ({
                ...was,
                [key]: record === ALL ? null : record,
              }))
            }
          >
            <option value="" disabled>
              {t(
                !online
                  ? "web.report-library.templates.recordsOffline"
                  : list?.state === "failed"
                    ? "web.report-library.templates.recordsUnavailable"
                    : list?.state === "loading"
                      ? "web.report-library.templates.loadingRecords"
                      : "web.report-library.templates.chooseRecord",
              )}
            </option>
            {list?.state === "ready" ? (
              <option value={ALL}>
                {t("web.report-library.templates.all")}
              </option>
            ) : null}
            {options.map((record) => (
              <option key={record.id} value={record.id}>
                {record.name}
              </option>
            ))}
          </Choice>
        );
      })}
      <p className="rl-help">{t("web.report-library.templates.help")}</p>
      <div className="rl-actions">
        {failed ? <TryAgain onClick={load} /> : null}
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={onBack}
        >
          {t("web.report-library.cancel")}
        </button>
        <button
          type="submit"
          className="hum-btn hum-btn--primary"
          disabled={!name.trim() || choices === null}
        >
          {t("web.report-library.templates.start")}
        </button>
      </div>
    </form>
  );
}
