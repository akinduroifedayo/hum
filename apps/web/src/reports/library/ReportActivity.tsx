import { t } from "@hum/i18n/web";
import {
  intervalTime,
  type ReportActivityEntry,
  type ReportActivityEvent,
  type ReportActivityFilter,
  reportActivityEvents,
} from "@hum/session";
import { useCallback, useId, useMemo, useState } from "react";
import { groupBySiteDay } from "../../audit-model.ts";
import { usePmRead } from "../../pms/usePms.ts";
import { createReportOwnershipApi } from "../../report-ownership-api.ts";
import { Icon } from "../../shell/Icon.tsx";
import { ActionNotice, Choice, Loaded } from "./pieces.tsx";
import {
  activityDetailText,
  activityEventText,
  type Named,
  namedOnce,
} from "./report-library-model.ts";
import { useLibraryAction } from "./useLibrary.ts";

const ownership = createReportOwnershipApi();

interface Asked {
  report: string;
  actor: string;
  event: ReportActivityEvent | "";
  from: string;
  to: string;
}

const ANYTHING: Asked = { report: "", actor: "", event: "", from: "", to: "" };

const filterOf = ({
  report,
  actor,
  event,
  from,
  to,
}: Asked): ReportActivityFilter => ({
  ...(report && { report }),
  ...(actor && { actor }),
  ...(event && { events: [event] }),
  ...(from && { from }),
  ...(to && { to }),
});

/**
 * Who changed reports and who may open them, for an Admin. The server leaves
 * out the name of a report this Admin can't open, and so does this list.
 */
export function ReportActivity({
  siteId,
  timeZone,
  online,
  onSignedOut,
  people,
  reports,
  reportId,
}: {
  siteId: string;
  timeZone: string;
  online: boolean;
  onSignedOut: () => void;
  /** Everyone listed at the site, people who left included. */
  people: readonly Named[];
  /** The reports this person can open. */
  reports: readonly Named[];
  /** Set to show one report's activity only. */
  reportId?: string;
}) {
  const [asked, setAsked] = useState(ANYTHING);
  const filter = useMemo(
    () => filterOf({ ...asked, report: reportId ?? asked.report }),
    [asked, reportId],
  );
  const wrongDates =
    asked.from !== "" && asked.to !== "" && asked.from > asked.to;
  const read = usePmRead(
    `report-activity:${siteId}:${JSON.stringify(filter)}`,
    !wrongDates,
    online,
    useCallback(() => ownership.activity(siteId, filter), [siteId, filter]),
    onSignedOut,
  );
  // Older pages follow one first page only, so a newer one drops them.
  const first = read.saved?.value;
  const [more, setMore] = useState<{
    after: typeof first;
    entries: ReportActivityEntry[];
    next: string | null;
  } | null>(null);
  const older = more && more.after === first ? more : null;
  const action = useLibraryAction(onSignedOut);
  const shown = [...(first?.entries ?? []), ...(older?.entries ?? [])];
  const reportChoices = namedOnce([
    ...reports,
    ...shown.flatMap(({ report: { report_id, name } }) =>
      name === null ? [] : [{ id: report_id, name }],
    ),
  ]);
  const personChoices = namedOnce([
    ...people,
    ...shown.flatMap(({ by }) =>
      by ? [{ id: by.person_id, name: by.name }] : [],
    ),
  ]);
  const ask = (next: Partial<Asked>) =>
    setAsked((was) => ({ ...was, ...next }));
  const narrowed = Object.values(asked).some((value) => value !== "");
  return (
    <div className="rl-stack">
      <p className="rl-help">{t("web.report-library.activity.help")}</p>
      <div className="rl-inline">
        {reportId ? null : (
          <Choice
            label={t("web.report-library.activity.report")}
            value={asked.report}
            onChange={(report) => ask({ report })}
          >
            <Options
              any={t("web.report-library.activity.anyReport")}
              from={reportChoices}
              chosen={asked.report}
              gone={t("web.report-library.activity.hiddenReport")}
            />
          </Choice>
        )}
        <Choice
          label={t("web.report-library.activity.person")}
          value={asked.actor}
          onChange={(actor) => ask({ actor })}
        >
          <Options
            any={t("web.report-library.activity.anyPerson")}
            from={personChoices}
            chosen={asked.actor}
            gone={t("web.report-library.unknownPerson")}
          />
        </Choice>
        <Choice
          label={t("web.report-library.activity.event")}
          value={asked.event}
          onChange={(picked) =>
            ask({
              event: reportActivityEvents.find((each) => each === picked) ?? "",
            })
          }
        >
          <option value="">{t("web.report-library.activity.anyEvent")}</option>
          {reportActivityEvents.map((event) => (
            <option key={event} value={event}>
              {activityEventText(event)}
            </option>
          ))}
        </Choice>
      </div>
      <div className="rl-inline">
        <Day
          label={t("web.report-library.activity.from")}
          value={asked.from}
          wrong={wrongDates}
          onChange={(from) => ask({ from })}
        />
        <Day
          label={t("web.report-library.activity.to")}
          value={asked.to}
          wrong={wrongDates}
          onChange={(to) => ask({ to })}
        />
        {narrowed ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={() => setAsked(ANYTHING)}
          >
            {t("web.report-library.activity.clear")}
          </button>
        ) : null}
      </div>
      {wrongDates ? (
        <p className="rl-notice is-failed" role="alert">
          {t("web.report-library.activity.dates")}
        </p>
      ) : (
        <Loaded
          read={read}
          online={online}
          title={t("web.report-library.activity.failed")}
        >
          {(page) => {
            const next = older ? older.next : page.next;
            return (
              <>
                <ActivityList
                  entries={shown}
                  timeZone={timeZone}
                  narrowed={narrowed}
                />
                {next !== null ? (
                  <button
                    type="button"
                    className="hum-btn hum-btn--secondary"
                    disabled={!online || action.busy}
                    onClick={() =>
                      void action.run(
                        () =>
                          ownership.activity(siteId, {
                            ...filter,
                            cursor: next,
                          }),
                        (found) => {
                          setMore({
                            after: page,
                            entries: [
                              ...(older?.entries ?? []),
                              ...found.entries,
                            ],
                            next: found.next,
                          });
                          return null;
                        },
                      )
                    }
                  >
                    {t("web.report-library.activity.older")}
                  </button>
                ) : null}
              </>
            );
          }}
        </Loaded>
      )}
      <ActionNotice action={action} />
    </div>
  );
}

function Options({
  any,
  from,
  chosen,
  gone,
}: {
  any: string;
  from: readonly Named[];
  chosen: string;
  /** Names a choice that has left the list, so the filter stays visible. */
  gone: string;
}) {
  return (
    <>
      <option value="">{any}</option>
      {from.map(({ id, name }) => (
        <option key={id} value={id}>
          {name}
        </option>
      ))}
      {chosen && !from.some(({ id }) => id === chosen) ? (
        <option value={chosen}>{gone}</option>
      ) : null}
    </>
  );
}

function Day({
  label,
  value,
  wrong,
  onChange,
}: {
  label: string;
  value: string;
  wrong: boolean;
  onChange: (day: string) => void;
}) {
  const id = useId();
  return (
    <div className="rl-field">
      <label className="hum-label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        type="date"
        className="hum-input"
        value={value}
        aria-invalid={wrong || undefined}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

const iconOf = (event: ReportActivityEvent) => {
  switch (event) {
    case "created":
      return "plus";
    case "changed":
    case "removed":
    case "restored":
      return "history";
    default:
      return "person";
  }
};

/** The audit trail's entry layout, grouped by site day, newest first. */
export function ActivityList({
  entries,
  timeZone,
  narrowed,
}: {
  entries: readonly ReportActivityEntry[];
  timeZone: string;
  narrowed: boolean;
}) {
  if (entries.length === 0)
    return (
      <p className="rl-empty">
        {narrowed
          ? t("web.report-library.activity.noMatch")
          : t("web.report-library.activity.none")}
      </p>
    );
  return (
    <div>
      {groupBySiteDay(entries, timeZone, new Date(), ({ at }) => at).map(
        (day) => (
          <section className="activity-group" key={day.key}>
            <h4 className="activity-day">{day.label}</h4>
            <ol className="audit-activity">
              {day.entries.map((entry) => {
                const detail = activityDetailText(entry);
                return (
                  <li key={entry.id} className="audit-activity-entry">
                    <span className="audit-activity-icon" aria-hidden="true">
                      <Icon id={iconOf(entry.event)} size={13} />
                    </span>
                    <div className="audit-activity-body">
                      <p className="audit-activity-title">
                        {activityEventText(entry.event)}
                      </p>
                      <p className="activity-record">
                        {entry.report.name ??
                          t("web.report-library.activity.hiddenReport")}
                      </p>
                      {detail ? (
                        <p className="activity-record">{detail}</p>
                      ) : null}
                      <p className="audit-activity-meta">
                        {t("web.report-library.versions.by", {
                          when: intervalTime(entry.at, timeZone),
                          person:
                            entry.by?.name ??
                            t("web.report-library.activity.unknown"),
                        })}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>
        ),
      )}
    </div>
  );
}
