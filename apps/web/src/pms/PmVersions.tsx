import { t } from "@hum/i18n/web";
import {
  type ChecklistStepFields,
  checklistStepKindLabels,
  limitsLine,
  type PartUsed,
  PM_DEFAULT_SHARE,
  type PmIssuedInstruction,
  type PmSnapshot,
  type PmVersionEntry,
  pmChecklistSections,
  pmInstructionState,
  pmPartLine,
  pmVersionIntervalNote,
  type RouteStop,
  urgencyLabels,
} from "@hum/session";
import { type ReactNode, useEffect, useRef } from "react";
import { checklistCopy } from "../checklist-copy.ts";
import { kindIcons } from "../checklist-model.ts";
import { words as documentWords } from "../documents-copy.ts";
import {
  type pendingPmInstructions,
  pmSavedAt,
  pmVersionStamp,
} from "../pm-contents-model.ts";
import { snapshotMeterRows } from "../pm-meter-copy.ts";
import { pmSnapshotMeter } from "../pm-meter-model.ts";
import { daysText, hoursText, toleranceText } from "../pms-copy.ts";
import { type PmContentRow, pmDayText } from "../pms-model.ts";
import { routePathText, stopLabel, stopWorkText } from "../routes-copy.ts";
import { routeLocations } from "../routes-model.ts";
import { Icon } from "../shell/Icon.tsx";
import {
  EmptyView,
  LoadFailed,
  OfflineNote,
  SkeletonLines,
  TryAgain,
} from "../shell/States.tsx";
import type { IconId } from "../shell-model.ts";
import type { PmMeters } from "./usePmMeters.ts";
import type { Pms } from "./usePms.ts";

function useHeading() {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
  }, []);
  return ref;
}

/** The PM page's current version row; it opens Version history. */
export function PmVersionRow({
  version,
  timeZone,
  onOpen,
}: {
  version: Pick<PmVersionEntry, "number" | "created_by_name"> & {
    created_at: string | null;
  };
  timeZone: string;
  onOpen: () => void;
}) {
  return (
    <button type="button" className="pm-version-row" onClick={onOpen}>
      <Icon id="history" size={16} />
      <span className="pm-version-text">
        <span className="pm-version-title">
          {t("web.pm-contents.versionCurrent", { number: version.number })}
        </span>
        {version.created_at ? (
          <span className="pm-meta">
            {pmVersionStamp(
              {
                created_at: version.created_at,
                created_by_name: version.created_by_name,
              },
              timeZone,
            )}
          </span>
        ) : null}
      </span>
      <Icon id="chevron-right" size={16} />
    </button>
  );
}

function CarryRow({
  number,
  icon,
  title,
  meta,
}: {
  /** A step's place on the checklist, which the list itself says to a reader. */
  number?: number;
  icon: IconId;
  title: ReactNode;
  meta: ReactNode;
}) {
  return (
    <li className="pm-carry-row">
      {number === undefined ? null : (
        <span className="pm-carry-number" aria-hidden="true">
          {number}
        </span>
      )}
      <span className="pm-carry-icon" aria-hidden="true">
        <Icon id={icon} size={16} />
      </span>
      <span className="pm-carry-text">
        <span className="pm-carry-title">{title}</span>
        {meta ? <span className="pm-meta">{meta}</span> : null}
      </span>
    </li>
  );
}

export function stepMeta(step: ChecklistStepFields) {
  const limits = step.kind === "reading" ? limitsLine(step) : null;
  return [
    checklistStepKindLabels[step.kind],
    limits,
    step.required ? checklistCopy.required : null,
  ]
    .filter((x) => x)
    .join(" · ");
}

/** What a PM carries, read-only: on the PM page and in a version. */
export function PmCarries({
  checklist,
  instructions,
  parts,
  instructionStatus,
  pending = [],
  instructionsHeading = t("web.pm-contents.instructions"),
  onEdit,
}: {
  checklist: readonly ChecklistStepFields[];
  instructions: readonly PmIssuedInstruction[];
  parts: readonly PartUsed[];
  instructionStatus?: string | null;
  pending?: ReturnType<typeof pendingPmInstructions>;
  instructionsHeading?: string;
  onEdit?: (section: PmContentRow) => void;
}) {
  const sections = pmChecklistSections(checklist);
  function heading(
    row: PmContentRow,
    icon: IconId,
    label: string,
    n: number,
    empty: string,
  ) {
    const line = (
      <>
        <Icon id={icon} size={16} />
        <span>{label}</span>{" "}
        {n > 0 ? (
          <span className="pm-carry-count">{n}</span>
        ) : (
          <span className="pm-carry-missing">{empty}</span>
        )}
      </>
    );
    return (
      <h3 className="pm-carry-head">
        {onEdit ? (
          <button
            type="button"
            onClick={() => onEdit(row)}
            aria-label={t("web.pm-contents.editRow", {
              label: `${label} ${n || empty}`,
            })}
          >
            {line}
            <Icon id="pencil" size={14} />
          </button>
        ) : (
          line
        )}
      </h3>
    );
  }
  return (
    <div className="pm-carries">
      {heading(
        "checklist",
        "checklist",
        t("web.pm-contents.checklist"),
        checklist.length,
        t("web.pm-contents.noSteps"),
      )}
      {checklist.length === 0
        ? null
        : sections.map((section) => (
            <div key={section.name} className="pm-carry-group">
              {section.name ? (
                <p className="pm-carry-section">{section.name}</p>
              ) : null}
              <ol className="pm-carry-list">
                {section.steps.map(({ index, step }) => (
                  <CarryRow
                    key={index}
                    number={index + 1}
                    icon={kindIcons[step.kind]}
                    title={step.title}
                    meta={stepMeta(step)}
                  />
                ))}
              </ol>
            </div>
          ))}
      {heading(
        "instructions",
        "doc",
        instructionsHeading,
        instructions.length + pending.length,
        instructionStatus ?? t("web.pm-contents.noInstructions"),
      )}
      {instructions.length === 0 && pending.length === 0 ? null : (
        <ul className="pm-carry-list">
          {instructions.map((i) => (
            <CarryRow
              key={i.document_id}
              icon="doc"
              title={i.title}
              meta={pmInstructionState(i)}
            />
          ))}
          {pending.map((row) => (
            <CarryRow
              key={row.id}
              icon="approval"
              title={row.title}
              meta={
                <>
                  {row.status}
                  {onEdit && row.review !== null ? (
                    <>
                      {" "}
                      <button
                        type="button"
                        className="audit-link"
                        onClick={() => onEdit("instructions")}
                      >
                        {documentWords.reviewVersion(row.review)}
                      </button>
                    </>
                  ) : null}
                </>
              }
            />
          ))}
        </ul>
      )}
      {heading(
        "parts",
        "part",
        t("web.pm-contents.parts"),
        parts.length,
        t("web.pm-contents.noPlannedParts"),
      )}
      {parts.length === 0 ? null : (
        <ul className="pm-carry-list">
          {parts.map((p, index) => (
            <CarryRow
              key={index}
              icon="part"
              title={pmPartLine(p)}
              meta={null}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function VersionCrumbs({
  pms,
  title,
  current,
  onHistory,
}: {
  pms: Pms;
  title: string | null;
  current: string;
  onHistory?: () => void;
}) {
  const id = "id" in pms.screen ? pms.screen.id : null;
  return (
    <header className="sheet-head pm-head">
      <ol className="sheet-crumbs is-chevron at-crumbs pm-crumbs">
        <li>
          <button type="button" className="at-crumb" onClick={pms.openList}>
            {t("web.pms.title")}
          </button>
        </li>
        {id ? (
          <li>
            <button
              type="button"
              className="at-crumb"
              onClick={() => pms.openPm(id)}
            >
              {title ?? t("web.pms.crumbRecord")}
            </button>
          </li>
        ) : null}
        {onHistory ? (
          <li>
            <button type="button" className="at-crumb" onClick={onHistory}>
              {t("web.pm-contents.history")}
            </button>
          </li>
        ) : null}
        <li aria-current="page">{current}</li>
      </ol>
    </header>
  );
}

type Read = Pms["versions"] | Pms["version"];

function Missing({
  read,
  online,
  heading,
  loading,
  failedTitle,
  offlineTitle,
  offlineBody,
}: {
  read: Read;
  online: boolean;
  heading: ReactNode;
  loading: string;
  failedTitle: string;
  offlineTitle: string;
  offlineBody: string;
}) {
  if (read.failed === "role_refused" || read.failed === "not_found")
    return (
      <EmptyView
        className="pm-empty"
        title={t("web.pms.accessTitle")}
        body={t("web.pms.accessBody")}
      />
    );
  if (!online)
    return (
      <LoadFailed
        className="pm-empty"
        offline
        title={offlineTitle}
        body={offlineBody}
        onRetry={read.reload}
      />
    );
  if (read.failed)
    return (
      <LoadFailed
        className="pm-empty"
        title={failedTitle}
        body={t("web.pms.loadFailedBody")}
        onRetry={read.reload}
        busy={read.busy}
      />
    );
  return (
    <div className="pm-skeleton-page">
      {heading}
      <p className="pm-meta">{loading}</p>
      <SkeletonLines rows={3} widths={["60%", "60%", "60%"]} label={loading} />
    </div>
  );
}

function SavedNote({
  read,
  online,
  timeZone,
  offlineText,
  failedTitle,
  failedText,
}: {
  read: Read;
  online: boolean;
  timeZone: string;
  offlineText: (when: string) => string;
  failedTitle: string;
  failedText: (when: string) => string;
}) {
  const saved = read.saved;
  if (!saved) return null;
  const when = pmSavedAt(saved.at, timeZone);
  if (!online)
    return <OfflineNote className="pm-note" body={offlineText(when)} />;
  if (!read.failed) return null;
  return (
    <div className="pm-form-note is-alert" role="status">
      <Icon id="alert" size={16} />
      <div>
        <p className="pm-form-note-title">{failedTitle}</p>
        <p>{failedText(when)}</p>
      </div>
      <TryAgain onClick={read.reload} busy={read.busy} />
    </div>
  );
}

export function PmVersionHistory({
  pms,
  id,
  timeZone,
}: {
  pms: Pms;
  id: string;
  timeZone: string;
}) {
  const heading = useHeading();
  const opened = pms.detail.saved?.value ?? pms.route?.value ?? null;
  const title = opened?.pm.title ?? null;
  const versions = pms.versions.saved?.value ?? null;
  const current = versions?.[0]?.number ?? null;
  const h1 = (
    <h1 className="hum-type-title-page" tabIndex={-1} ref={heading}>
      {t("web.pm-contents.history")}
    </h1>
  );
  return (
    <section className="shell-sheet pm-sheet">
      <VersionCrumbs
        pms={pms}
        title={title}
        current={t("web.pm-contents.history")}
      />
      <div className="pm-body pm-versions">
        {versions ? (
          <>
            <div className="pm-setup-head">
              {h1}
              {title ? <p className="pm-list-site">{title}</p> : null}
            </div>
            <SavedNote
              read={pms.versions}
              online={pms.online}
              timeZone={timeZone}
              offlineText={(when) =>
                t("web.pm-contents.historyOfflineFrom", { when })
              }
              failedTitle={t("web.pm-contents.historyFailedTitle")}
              failedText={(when) =>
                t("web.pm-contents.historySavedFrom", { when })
              }
            />
            {versions.length === 0 ? (
              <EmptyView
                className="pm-empty"
                title={t("web.pm-contents.historyEmpty")}
                body={t("web.pm-contents.historyEmptyBody")}
              />
            ) : (
              <ol className="pm-version-list">
                {versions.map((v) => (
                  <li key={v.id}>
                    <button
                      type="button"
                      className="pm-version-row"
                      onClick={() => pms.openVersion(id, v.number)}
                    >
                      <Icon id="history" size={16} />
                      <span className="pm-version-text">
                        <span className="pm-version-title">
                          {v.number === current
                            ? t("web.pm-contents.versionCurrent", {
                                number: v.number,
                              })
                            : t("web.pm-contents.versionRow", {
                                number: v.number,
                              })}
                        </span>
                        <span className="pm-meta">
                          {pmVersionStamp(v, timeZone)}
                        </span>
                        {pmVersionIntervalNote(v) ? (
                          <span className="pm-meta">
                            {pmVersionIntervalNote(v)}
                          </span>
                        ) : null}
                      </span>
                      <Icon id="chevron-right" size={16} />
                    </button>
                  </li>
                ))}
              </ol>
            )}
          </>
        ) : (
          <Missing
            read={pms.versions}
            online={pms.online}
            heading={h1}
            loading={t("web.pm-contents.historyLoading")}
            failedTitle={t("web.pm-contents.historyLoadFailedTitle")}
            offlineTitle={t("web.pm-contents.historyOfflineTitle")}
            offlineBody={t("web.pm-contents.historyOfflineBody")}
          />
        )}
      </div>
    </section>
  );
}

/** The stops a route's version holds, in walking order (#522). */
function VersionStops({
  stops,
  pms,
}: {
  stops: readonly RouteStop[];
  pms: Pms;
}) {
  const nameOf = (id: string) => {
    const now = pms.route?.value.pm.stops.find((s) => s.asset_id === id);
    const asset = pms.lookups?.assets.find((a) => a.id === id);
    return stopLabel(
      now ?? {
        asset_name: asset?.name ?? null,
        asset_code: asset?.code ?? null,
      },
    );
  };
  return (
    <div className="pm-carries">
      {stops.map((stop, at) => (
        <div key={stop.asset_id} className="pm-carry-group">
          <h3 className="pm-carry-head">{`${at + 1} · ${nameOf(stop.asset_id)}`}</h3>
          <p className="pm-meta">{stopWorkText(stop)}</p>
          <ol className="pm-carry-list">
            {stop.checklist.map((step, index) => (
              <CarryRow
                key={index}
                number={index + 1}
                icon={kindIcons[step.kind]}
                title={step.title}
                meta={stepMeta(step)}
              />
            ))}
          </ol>
        </div>
      ))}
    </div>
  );
}

function SnapshotSettings({
  snapshot,
  pms,
  meter,
}: {
  snapshot: PmSnapshot;
  pms: Pms;
  meter: { name: string; unit: string } | null;
}) {
  const share = snapshot.tolerance_share ?? pms.siteShare ?? PM_DEFAULT_SHARE;
  const subType = snapshot.sub_type_id
    ? pms.lookups?.subTypes.find((s) => s.id === snapshot.sub_type_id)?.name
    : null;
  const crew = snapshot.default_crew_id
    ? pms.lookups?.crews.find((c) => c.id === snapshot.default_crew_id)?.name
    : null;
  const schedule: [string, string] = [
    t("web.pms.schedule"),
    snapshot.mode === "fixed"
      ? t("web.pms.mode.fixed")
      : t("web.pms.mode.floating"),
  ];
  const meterRows = snapshotMeterRows(snapshot, meter);
  const { interval_days, start_on, lead_days } = snapshot;
  const rows: [string, string, boolean?][] = [
    ...(meterRows
      ? [...meterRows, schedule]
      : interval_days !== null && start_on !== null && lead_days !== null
        ? [
            [t("web.pms.trigger"), t("web.pms.triggerTime")] as [
              string,
              string,
            ],
            [t("web.pms.interval"), daysText(interval_days), true] as [
              string,
              string,
              boolean,
            ],
            schedule,
            [
              t("web.pms.startDate"),
              pmDayText(start_on, undefined, true),
              true,
            ] as [string, string, boolean],
            [t("web.pms.leadTime"), daysText(lead_days), true] as [
              string,
              string,
              boolean,
            ],
          ]
        : [schedule]),
    [
      t("web.pms.toleranceWindow"),
      toleranceText({
        share,
        source: snapshot.tolerance_share === null ? "site" : "pm",
        days: 0,
      }),
    ],
    [t("web.pms.urgency"), urgencyLabels[snapshot.urgency]],
    [
      t("web.pms.estimatedHours"),
      snapshot.estimated_hours === null
        ? t("web.pms.notSet")
        : hoursText(snapshot.estimated_hours),
      snapshot.estimated_hours !== null,
    ],
    [
      t("web.pms.defaultCrew"),
      snapshot.default_crew_id ? (crew ?? "") : t("web.pms.notSet"),
    ],
    [t("web.pms.workType"), t("web.pms.workTypePreventive")],
  ];
  if (subType) rows.push([t("web.pms.subType"), subType]);
  if (snapshot.location_id) {
    const places = routeLocations(pms.lookups?.locations ?? []);
    const place = places.find((l) => l.id === snapshot.location_id);
    if (place) rows.push([t("web.routes.location"), routePathText(place)]);
  }
  return (
    <dl className="pm-settings">
      {rows
        .filter(([, value]) => value !== "")
        .map(([term, value, mono]) => (
          <div key={term}>
            <dt>{term}</dt>
            <dd className={mono ? "wo-mono-reading" : undefined}>{value}</dd>
          </div>
        ))}
    </dl>
  );
}

export function PmVersionPage({
  pms,
  id,
  number,
  from,
  pmMeters,
  timeZone,
  onOpenWorkOrder,
}: {
  pms: Pms;
  id: string;
  number: number;
  from: { workOrderId: string; code: string } | undefined;
  /** For the meter a version names, when the PM's own meter is another. */
  pmMeters: PmMeters;
  timeZone: string;
  onOpenWorkOrder: (id: string) => void;
}) {
  const heading = useHeading();
  const version = pms.version.saved?.value ?? null;
  const detail = pms.detail.saved?.value ?? null;
  const pm = detail?.pm.id === id ? detail.pm : null;
  const assetId = pm?.asset_id ?? "";
  const { setAssetId } = pmMeters;
  useEffect(() => setAssetId(assetId), [assetId, setAssetId]);
  const meter = version
    ? pmSnapshotMeter(
        version.snapshot.meter_id,
        pm,
        pmMeters.assetId === assetId
          ? pmMeters.meters.list.saved?.value
          : undefined,
      )
    : null;
  const title =
    version?.snapshot.title ?? (detail ?? pms.route?.value)?.pm.title ?? null;
  const stops = version?.snapshot.checkpoints;
  const name = t("web.pm-contents.versionRow", { number });
  const h1 = (
    <h1 className="hum-type-title-page" tabIndex={-1} ref={heading}>
      {name}
    </h1>
  );
  return (
    <section className="shell-sheet pm-sheet">
      {from ? (
        <header className="sheet-head pm-head">
          <button
            type="button"
            className="at-crumb pm-back"
            onClick={() => onOpenWorkOrder(from.workOrderId)}
          >
            <Icon id="chevron-right" size={14} />
            {t("web.pm-contents.backToOrder", { code: from.code })}
          </button>
        </header>
      ) : (
        <VersionCrumbs
          pms={pms}
          title={title}
          current={name}
          onHistory={() => pms.openVersions(id)}
        />
      )}
      <div className="pm-body pm-versions">
        {version ? (
          <>
            <div className="pm-setup-head">
              {h1}
              {title ? <p className="pm-list-site">{title}</p> : null}
              <p className="pm-meta">{pmVersionStamp(version, timeZone)}</p>
            </div>
            <SavedNote
              read={pms.version}
              online={pms.online}
              timeZone={timeZone}
              offlineText={(when) =>
                t("web.pm-contents.versionOfflineFrom", { when })
              }
              failedTitle={t("web.pm-contents.versionFailedTitle")}
              failedText={(when) =>
                t("web.pm-contents.versionSavedFrom", { when })
              }
            />
            <p className="pm-state-note" role="note">
              <Icon id="lock" size={16} />
              <span>{t("web.pm-contents.versionReadOnly")}</span>
            </p>
            <section className="pm-section" aria-labelledby="pm-v-schedule">
              <h2 id="pm-v-schedule" className="hum-type-title-section">
                {t("web.pm-contents.scheduleAndDefaults")}
              </h2>
              <SnapshotSettings
                snapshot={version.snapshot}
                pms={pms}
                meter={meter}
              />
            </section>
            <section className="pm-section" aria-labelledby="pm-v-contents">
              <h2 id="pm-v-contents" className="hum-type-title-section">
                {stops
                  ? t("web.routes.checkpoints")
                  : t("web.pm-contents.contents")}
              </h2>
              {stops ? (
                <VersionStops stops={stops} pms={pms} />
              ) : (
                <PmCarries
                  checklist={version.snapshot.checklist}
                  instructions={version.snapshot.instructions}
                  parts={version.snapshot.parts}
                  instructionsHeading={t("web.pm-contents.issuedInstructions")}
                />
              )}
            </section>
          </>
        ) : (
          <Missing
            read={pms.version}
            online={pms.online}
            heading={h1}
            loading={t("web.pm-contents.versionLoading")}
            failedTitle={t("web.pm-contents.versionLoadFailedTitle")}
            offlineTitle={t("web.pm-contents.versionOfflineTitle")}
            offlineBody={t("web.pm-contents.versionOfflineBody")}
          />
        )}
      </div>
    </section>
  );
}
