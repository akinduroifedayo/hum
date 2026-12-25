import { t } from "@hum/i18n/web";
import {
  intervalDay,
  MAX_REPORT_NAME,
  REPORT_TRASH_DAYS,
  type ReportDependent,
  type ReportDependentAction,
  reportMeasureLabel,
  type SavedReport,
} from "@hum/session";
import { useCallback, useId, useState } from "react";
import { usePmRead } from "../../pms/usePms.ts";
import { createReportBuilderApi } from "../../report-builder-api.ts";
import { ActionNotice, Choice, Confirm, Loaded } from "./pieces.tsx";
import {
  type DependentDraft,
  dependentKey,
  isStale,
  trashChoices,
} from "./report-library-model.ts";
import { both, useLibraryAction } from "./useLibrary.ts";

const reports = createReportBuilderApi();

const actionText = (action: ReportDependentAction): string => {
  switch (action) {
    case "leave":
      return t("web.report-library.trash.leave");
    case "replace":
      return t("web.report-library.trash.replace");
    case "copy":
      return t("web.report-library.trash.copy");
    case "remove":
      return t("web.report-library.trash.remove");
  }
};

const kindText = (kind: ReportDependent["kind"]): string => {
  switch (kind) {
    case "link":
      return t("web.report-library.trash.link");
    case "pin":
      return t("web.report-library.trash.pin");
    case "schedule":
      return t("web.report-library.trash.schedule");
  }
};

/** Shows what depends on the report, then moves it to the trash. */
export function DeleteReport({
  siteId,
  reportId,
  online,
  onSignedOut,
  onDeleted,
}: {
  siteId: string;
  reportId: string;
  online: boolean;
  onSignedOut: () => void;
  onDeleted: () => void;
}) {
  const read = usePmRead(
    `dependents:${siteId}:${reportId}`,
    true,
    online,
    useCallback(
      () => both(reports.dependents(siteId, reportId), reports.list(siteId)),
      [siteId, reportId],
    ),
    onSignedOut,
  );
  const [drafts, setDrafts] = useState<Record<string, DependentDraft>>({});
  const action = useLibraryAction(onSignedOut);
  return (
    <div className="rl-stack">
      <Loaded
        read={read}
        online={online}
        title={t("web.report-library.trash.dependentsFailed")}
      >
        {([{ revision, dependents }, all]) => {
          const choices = trashChoices(dependents, drafts);
          return (
            <>
              <p className="rl-help">
                {t("web.report-library.trash.help", {
                  count: REPORT_TRASH_DAYS,
                })}
              </p>
              {dependents.length > 0 ? (
                <>
                  <p>{t("web.report-library.trash.affected")}</p>
                  <ul className="rl-list">
                    {dependents.map((dependent) => {
                      const key = dependentKey(dependent);
                      return (
                        <DependentChoice
                          key={key}
                          dependent={dependent}
                          draft={drafts[key] ?? null}
                          reports={all.filter(({ id }) => id !== reportId)}
                          busy={action.busy}
                          onDraft={(draft) =>
                            setDrafts((was) => {
                              const { [key]: _, ...rest } = was;
                              return draft ? { ...rest, [key]: draft } : rest;
                            })
                          }
                        />
                      );
                    })}
                  </ul>
                </>
              ) : (
                <p>{t("web.report-library.trash.nothing")}</p>
              )}
              <Confirm
                label={t("web.report-library.trash.move")}
                question={t("web.report-library.trash.ask")}
                confirm={t("web.report-library.trash.move")}
                disabled={!online || action.busy || choices === null}
                onConfirm={() => {
                  if (!choices) return;
                  void action.run(
                    () =>
                      reports.trash(siteId, reportId, { revision, choices }),
                    () => {
                      onDeleted();
                      return null;
                    },
                    (error) => {
                      if (!isStale(error)) return;
                      setDrafts({});
                      read.reload();
                    },
                  );
                }}
              />
            </>
          );
        }}
      </Loaded>
      <ActionNotice action={action} />
    </div>
  );
}

export function DependentChoice({
  dependent,
  draft,
  reports: others,
  busy,
  onDraft,
}: {
  dependent: ReportDependent;
  draft: DependentDraft | null;
  /** The reports that can take its place. */
  reports: readonly SavedReport[];
  busy: boolean;
  onDraft: (draft: DependentDraft | null) => void;
}) {
  const name = useId();
  const charts =
    others.find(({ id }) => id === draft?.report)?.definition.charts ?? [];
  return (
    <li className="rl-dependent">
      <span className="rl-row-text">
        <span className="hum-type-row-title">{dependent.name}</span>
        <small>{kindText(dependent.kind)}</small>
      </span>
      <Choice
        label={t("web.report-library.trash.choose", { name: dependent.name })}
        value={draft?.action ?? ""}
        disabled={busy}
        onChange={(value) => {
          const picked = dependent.actions.find((each) => each === value);
          onDraft(
            picked
              ? { action: picked, report: "", chart: "", name: dependent.name }
              : null,
          );
        }}
      >
        <option value="">{t("web.report-library.trash.pick")}</option>
        {dependent.actions.map((each) => (
          <option key={each} value={each}>
            {actionText(each)}
          </option>
        ))}
      </Choice>
      {draft?.action === "replace" ? (
        <Choice
          label={t("web.report-library.trash.replacement")}
          value={draft.report}
          disabled={busy}
          onChange={(report) => onDraft({ ...draft, report, chart: "" })}
        >
          <option value="">{t("web.report-library.trash.chooseReport")}</option>
          {others.map(({ id, name: title }) => (
            <option key={id} value={id}>
              {title}
            </option>
          ))}
        </Choice>
      ) : null}
      {draft?.action === "replace" && dependent.kind === "pin" ? (
        <Choice
          label={t("web.report-library.chart")}
          value={draft.chart}
          disabled={busy || charts.length === 0}
          onChange={(chart) => onDraft({ ...draft, chart })}
        >
          <option value="">{t("web.report-library.chooseChart")}</option>
          {charts.map(({ id, title, measure }) => (
            <option key={id} value={id}>
              {title ?? reportMeasureLabel(measure)}
            </option>
          ))}
        </Choice>
      ) : null}
      {draft?.action === "copy" ? (
        <div className="rl-field">
          <label className="hum-label" htmlFor={name}>
            {t("web.report-library.trash.copyName")}
          </label>
          <input
            id={name}
            className="hum-input"
            maxLength={MAX_REPORT_NAME}
            disabled={busy}
            value={draft.name}
            onChange={(event) =>
              onDraft({ ...draft, name: event.target.value })
            }
          />
        </div>
      ) : null}
    </li>
  );
}

/** The person's own deleted reports, while they can still come back. */
export function ReportTrash({
  siteId,
  timeZone,
  online,
  onSignedOut,
  onChanged,
}: {
  siteId: string;
  timeZone: string;
  online: boolean;
  onSignedOut: () => void;
  onChanged: () => void;
}) {
  const read = usePmRead(
    `trash:${siteId}`,
    true,
    online,
    useCallback(() => reports.trashed(siteId), [siteId]),
    onSignedOut,
  );
  const action = useLibraryAction(onSignedOut);
  return (
    <div className="rl-stack">
      <Loaded
        read={read}
        online={online}
        title={t("web.report-library.trash.failed")}
      >
        {(trashed) =>
          trashed.length === 0 ? (
            <p className="rl-empty">{t("web.report-library.trash.none")}</p>
          ) : (
            <ul className="rl-list">
              {trashed.map(({ id, name, expires_at }) => (
                <li key={id} className="rl-line">
                  <span className="rl-row-text">
                    <span className="hum-type-row-title">{name}</span>
                    <small>
                      {t("web.report-library.trash.until", {
                        day: intervalDay(expires_at, { timeZone }),
                      })}
                    </small>
                  </span>
                  <button
                    type="button"
                    className="hum-btn hum-btn--secondary"
                    aria-label={t("web.report-library.trash.restoreName", {
                      name,
                    })}
                    disabled={!online || action.busy}
                    onClick={() =>
                      void action.run(
                        () => reports.restoreTrashed(siteId, id),
                        () => {
                          read.reload();
                          onChanged();
                          return t("web.report-library.trash.restored");
                        },
                      )
                    }
                  >
                    {t("web.report-library.trash.restore")}
                  </button>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      <ActionNotice action={action} />
    </div>
  );
}
