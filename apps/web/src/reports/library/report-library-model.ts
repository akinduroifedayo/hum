import { t } from "@hum/i18n/web";
import {
  type BacklogView,
  backlogCopy,
  backlogReportCopy,
  can,
  choicesCover,
  groupReportChart,
  type HomePin,
  isPortableCombination,
  liveCrews,
  MAX_REPORT_NAME,
  MAX_REPORT_TAG,
  MAX_REPORT_TAGS,
  newReportChart,
  type PmComplianceViewSettings,
  type ReportActivityEntry,
  type ReportActivityEvent,
  type ReportActivityWho,
  type ReportAudience,
  type ReportDefinition,
  type ReportDependent,
  type ReportDependentAction,
  type ReportDependentChoice,
  type ReportGrantAccess,
  type ReportLibraryItem,
  type ReportReach,
  type ReportVersionSummary,
  type ReportViewDefinition,
  roleName,
  roles,
  type SavedBacklogView,
  type SavedPmComplianceView,
  type SavedReport,
  type SiteCrew,
  type SitePerson,
  showReportChartAs,
} from "@hum/session";
import {
  pmComplianceDatesText,
  pmCompliancePresentationText,
} from "../../pm-compliance-copy.ts";

/** What the page behind the library shows now, to save, pin or keep. */
export type CurrentReport =
  | { kind: "backlog"; view: BacklogView }
  | { kind: "pm_compliance"; settings: PmComplianceViewSettings }
  | {
      kind: "report";
      report: SavedReport;
      /** The viewer's own chart settings; null when nothing differs. */
      view: ReportViewDefinition | null;
      /** The viewer's own finished run of the published report, if there is one. */
      run_id: string | null;
    };

/** A new report to edit. Nothing is saved until its author saves it. */
export interface NewReport {
  name: string;
  definition: ReportDefinition;
}

export type ViewRow =
  | { kind: "backlog"; view: SavedBacklogView }
  | { kind: "pm_compliance"; view: SavedPmComplianceView };

export const viewRows = (
  backlog: readonly SavedBacklogView[],
  pm: readonly SavedPmComplianceView[],
): ViewRow[] =>
  [
    ...backlog.map((view): ViewRow => ({ kind: "backlog", view })),
    ...pm.map((view): ViewRow => ({ kind: "pm_compliance", view })),
  ].sort((a, b) => a.view.name.localeCompare(b.view.name));

export function viewMeta(row: ViewRow): string {
  const { filters } = row.view.settings;
  const count = Object.values(filters).filter((id) => id !== null).length;
  const own =
    row.kind === "backlog"
      ? [
          backlogCopy.title,
          backlogReportCopy.presentations[row.view.settings.presentation],
        ]
      : [
          t("web.pm-compliance.title"),
          pmCompliancePresentationText(row.view.settings.presentation),
          row.view.settings.range.kind === "days"
            ? t("web.report-library.pm.days", {
                count: row.view.settings.range.days,
              })
            : pmComplianceDatesText(
                row.view.settings.range.from,
                row.view.settings.range.to,
              ),
        ];
  return [
    ...own,
    ...(count > 0 ? [t("web.report-library.views.filters", { count })] : []),
  ].join(" · ");
}

export const sameName = (a: string, b: string): boolean =>
  a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();

/** A backlog view and a PM compliance view may share a name. */
export const viewNameTaken = (
  rows: readonly ViewRow[],
  kind: ViewRow["kind"],
  name: string,
  except?: string,
): boolean =>
  rows.some(
    (row) =>
      row.kind === kind &&
      row.view.id !== except &&
      sameName(row.view.name, name),
  );

export const linkedPinOf = (
  pins: readonly HomePin[],
  { kind, view }: ViewRow,
): HomePin | undefined =>
  pins.find(
    (pin) =>
      pin.kind === kind && pin.link === "linked" && pin.view_id === view.id,
  );

export const allTags = (reports: readonly ReportLibraryItem[]): string[] => {
  const found = new Map<string, string>();
  for (const tag of reports.flatMap(({ tags }) => tags))
    if (!found.has(tag.toLocaleLowerCase()))
      found.set(tag.toLocaleLowerCase(), tag);
  return [...found.values()].sort((a, b) => a.localeCompare(b));
};

/** The tags typed with commas between them, or why Hum can't keep them. */
export function readTags(
  text: string,
): { tags: string[] } | { problem: "too_many" | "too_long" } {
  const tags: string[] = [];
  for (const part of text.split(",")) {
    const tag = part.trim();
    if (tag && !tags.some((kept) => sameName(kept, tag))) tags.push(tag);
  }
  if (tags.some((tag) => tag.length > MAX_REPORT_TAG))
    return { problem: "too_long" };
  return tags.length > MAX_REPORT_TAGS ? { problem: "too_many" } : { tags };
}

const maySeeReports = ({ active, guest, roles: held }: SitePerson): boolean =>
  active && !guest && held.some((role) => can(role, "readSiteRecords"));

/** Who a report can be given to; the server checks each one again. */
export const peopleToChoose = (
  people: readonly SitePerson[],
  except: readonly string[],
): SitePerson[] =>
  people
    .filter((person) => maySeeReports(person) && !except.includes(person.id))
    .sort((a, b) => a.name.localeCompare(b.name));

export interface AudienceOption {
  key: string;
  audience: ReportAudience;
  label: string;
}

export const audienceKey = (audience: ReportAudience): string => {
  switch (audience.kind) {
    case "site":
      return "site";
    case "role":
      return `role:${audience.role}`;
    case "crew":
      return `crew:${audience.crew_id}`;
  }
};

export function audienceText(
  audience: ReportAudience,
  crewName: string | null | undefined,
): string {
  switch (audience.kind) {
    case "site":
      return t("web.report-library.share.site");
    case "role":
      return t("web.report-library.share.role", {
        role: roleName(audience.role),
      });
    case "crew":
      return t("web.report-library.share.crew", {
        crew: crewName ?? t("web.report-library.share.unknownCrew"),
      });
  }
}

export function audienceOptions(crews: readonly SiteCrew[]): AudienceOption[] {
  const option = (
    audience: ReportAudience,
    crewName?: string,
  ): AudienceOption => ({
    key: audienceKey(audience),
    audience,
    label: audienceText(audience, crewName),
  });
  return [
    option({ kind: "site" }),
    ...roles
      .filter((role) => can(role, "readSiteRecords"))
      .map((role) => option({ kind: "role", role })),
    ...liveCrews(crews).map(({ id, name }) =>
      option({ kind: "crew", crew_id: id }, name),
    ),
  ];
}

export const accessText = (access: ReportGrantAccess | null): string => {
  switch (access) {
    case "viewer":
      return t("web.report-library.access.viewer");
    case "editor":
      return t("web.report-library.access.editor");
    case null:
      return t("web.report-library.access.none");
  }
};

export const reachText = (
  through: readonly ReportReach[],
  crews: readonly SiteCrew[],
): string =>
  through
    .map(({ audience }) =>
      audience.kind === "person"
        ? t("web.report-library.share.direct")
        : audienceText(
            audience,
            audience.kind === "crew"
              ? crews.find(({ id }) => id === audience.crew_id)?.name
              : null,
          ),
    )
    .join(" · ");

export function versionChangesText({
  changes,
}: Pick<ReportVersionSummary, "changes">): string {
  if (!changes) return t("web.report-library.versions.first");
  const count = (change: "added" | "changed" | "removed") =>
    changes.charts.filter((chart) => chart.change === change).length;
  const added = count("added");
  const changed = count("changed");
  const removed = count("removed");
  const parts = [
    changes.renamed_from !== null &&
      t("web.report-library.versions.renamed", { name: changes.renamed_from }),
    added > 0 && t("web.report-library.versions.added", { count: added }),
    changed > 0 && t("web.report-library.versions.changed", { count: changed }),
    removed > 0 && t("web.report-library.versions.removed", { count: removed }),
    changes.rearranged && t("web.report-library.versions.rearranged"),
    changes.pages_changed && t("web.report-library.versions.pages"),
    changes.dates_changed && t("web.report-library.versions.dates"),
    changes.combined_changed && t("web.report-library.versions.combined"),
  ].filter((part): part is string => typeof part === "string");
  return parts.length > 0
    ? parts.join(" · ")
    : t("web.report-library.versions.none");
}

export function activityEventText(event: ReportActivityEvent): string {
  switch (event) {
    case "created":
      return t("web.report-library.activity.created");
    case "changed":
      return t("web.report-library.activity.changed");
    case "removed":
      return t("web.report-library.activity.removed");
    case "restored":
      return t("web.report-library.activity.restored");
    case "transferred":
      return t("web.report-library.activity.transferred");
    case "access_given":
      return t("web.report-library.activity.accessGiven");
    case "access_changed":
      return t("web.report-library.activity.accessChanged");
    case "access_removed":
      return t("web.report-library.activity.accessRemoved");
    case "blocked":
      return t("web.report-library.activity.blocked");
    case "unblocked":
      return t("web.report-library.activity.unblocked");
  }
}

const activityWhoText = (who: ReportActivityWho): string =>
  who.kind === "person"
    ? who.name
    : audienceText(who, who.kind === "crew" ? who.name : null);

/** Who or what an entry is about, past its title; null when the title says it all. */
export function activityDetailText(entry: ReportActivityEntry): string | null {
  switch (entry.event) {
    case "created":
    case "changed":
    case "removed":
    case "restored":
      return null;
    case "transferred":
      return t("web.report-library.activity.fromTo", {
        from: entry.from.name,
        to: entry.to.name,
      });
    case "access_given":
      return t("web.report-library.activity.access", {
        who: activityWhoText(entry.who),
        access: accessText(entry.now),
      });
    case "access_changed":
      return t("web.report-library.activity.accessFromTo", {
        who: activityWhoText(entry.who),
        was: accessText(entry.was),
        now: accessText(entry.now),
      });
    case "access_removed":
    case "blocked":
    case "unblocked":
      return activityWhoText(entry.who);
  }
}

export interface Named {
  id: string;
  name: string;
}

/** One of each id, by name, the first name found winning. */
export function namedOnce(all: readonly Named[]): Named[] {
  const found = new Map<string, string>();
  for (const { id, name } of all) if (!found.has(id)) found.set(id, name);
  return [...found]
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** `Copy of …`, cut to what Hum can save. */
export const copyName = (name: string): string =>
  t("web.report-library.duplicate.name", { name })
    .slice(0, MAX_REPORT_NAME)
    .trim();

/** How many combined cards a template of the report can't keep. */
export const templateLeavesOut = ({ combined }: ReportDefinition): number =>
  (combined ?? []).filter((each) => !isPortableCombination(each)).length;

/** What the owner has picked so far for something that depends on the report. */
export interface DependentDraft {
  action: ReportDependentAction;
  report: string;
  chart: string;
  name: string;
}

export const dependentKey = ({
  kind,
  id,
}: Pick<ReportDependent, "kind" | "id">): string => `${kind}:${id}`;

function choiceOf(
  { kind, id, revision }: ReportDependent,
  { action, report, chart, name }: DependentDraft,
): ReportDependentChoice | null {
  const title = name.trim();
  switch (action) {
    case "leave":
    case "remove":
      return { kind, id, action };
    case "replace":
      if (!report) return null;
      if (kind !== "pin") return { kind, id, action, report };
      return chart && revision !== undefined
        ? { kind, id, action, revision, report, chart }
        : null;
    case "copy":
      if (!title) return null;
      if (kind !== "pin") return { kind, id, action, name: title };
      return revision === undefined
        ? null
        : { kind, id, action, revision, name: title };
  }
}

/** A choice for every dependent, or null while one is still open. */
export function trashChoices(
  dependents: readonly ReportDependent[],
  drafts: Readonly<Record<string, DependentDraft>>,
): ReportDependentChoice[] | null {
  const choices = dependents.flatMap((dependent) => {
    const draft = drafts[dependentKey(dependent)];
    const choice =
      draft && dependent.actions.includes(draft.action)
        ? choiceOf(dependent, draft)
        : null;
    return choice ? [choice] : [];
  });
  return choicesCover(dependents, choices) ? choices : null;
}

export const starterIds = ["backlog_priority", "pm_crew"] as const;
export type StarterId = (typeof starterIds)[number];

export const starterName = (id: StarterId): string =>
  id === "backlog_priority"
    ? t("web.report-library.templates.backlogByPriority")
    : t("web.report-library.templates.pmByCrew");

export function starterReport(id: StarterId, newId: () => string): NewReport {
  const chart =
    id === "backlog_priority"
      ? groupReportChart(newReportChart(newId(), "backlog_count"), "priority")
      : groupReportChart(newReportChart(newId(), "pm_compliance"), "crew");
  return {
    name: starterName(id),
    definition: { charts: [showReportChartAs(chart, "bar")] },
  };
}

const SIGNED_OUT = ["signed_out", "session_ended", "access_ended"];
export const isSignedOut = (error: string): boolean =>
  SIGNED_OUT.includes(error);

/** Someone saved a newer one, so what is on screen must be read again. */
export const isStale = (error: string): boolean =>
  error === "changed" || error.endsWith("_changed");

export function libraryErrorText(error: string): string {
  if (error === "name_taken" || error.endsWith("_name_taken"))
    return t("web.report-library.error.nameTaken");
  if (isStale(error)) return t("web.report-library.error.changed");
  switch (error) {
    case "no_connection":
      return t("web.report-library.error.offline");
    case "not_found":
      return t("web.report-library.error.notFound");
    case "access_refused":
    case "role_refused":
      return t("web.report-library.error.refused");
    case "person_not_here":
      return t("web.report-library.error.personNotHere");
    case "person_blocked":
      return t("web.report-library.error.personBlocked");
    case "owner_active":
      return t("web.report-library.error.ownerActive");
    case "audience_not_here":
      return t("web.report-library.error.audienceNotHere");
    case "replacement_refused":
      return t("web.report-library.error.replacementRefused");
    case "nothing_to_capture":
      return t("web.report-library.error.nothingToCapture");
    case "chart_unresolved":
      return t("web.report-library.error.chartUnresolved");
    case "view_outdated":
      return t("web.report-library.error.viewOutdated");
    default:
      return t("web.report-library.error.other");
  }
}
