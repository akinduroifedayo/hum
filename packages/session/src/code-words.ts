import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/session";
import type { AuditKind, AuditSource, auditActivityKinds } from "./audit.ts";
import type { Role } from "./roles.ts";

/**
 * Words for codes Hum stores and compares: the nine role names, the audit
 * trail's kinds, sources and activity kinds, and the asset type drawings. The
 * code stays as stored; these show it in the reader's language (spec:
 * Interface languages rule 4).
 */

export type AuditActivityKind =
  (typeof auditActivityKinds)[keyof typeof auditActivityKinds][number];

const ROLE_NAMES = perLanguage(
  (): Record<Role, string> => ({
    Requester: t("session.code-words.role.requester"),
    Viewer: t("session.code-words.role.viewer"),
    Technician: t("session.code-words.role.technician"),
    "Team lead": t("session.code-words.role.teamLead"),
    Planner: t("session.code-words.role.planner"),
    Storekeeper: t("session.code-words.role.storekeeper"),
    Supervisor: t("session.code-words.role.supervisor"),
    Manager: t("session.code-words.role.manager"),
    Admin: t("session.code-words.role.admin"),
  }),
);
const KIND_NAMES = perLanguage(
  (): Record<AuditKind, string> => ({
    Readings: t("session.meter.readings"),
    Assets: t("session.code-words.auditKind.assets"),
    Locations: t("session.code-words.auditKind.locations"),
    "Asset types": t("session.code-words.auditKind.assetTypes"),
    Sites: t("session.code-words.auditKind.sites"),
    "People and roles": t("session.code-words.auditKind.peopleAndRoles"),
    Flags: t("session.code-words.auditKind.flags"),
    "Work orders": t("session.code-words.auditKind.workOrders"),
    Documents: t("session.code-words.auditKind.documents"),
    Comments: t("session.code-words.auditKind.comments"),
    "Conflicts and review": t(
      "session.code-words.auditKind.conflictsAndReview",
    ),
    Parts: t("session.code-words.auditKind.parts"),
    Settings: t("session.code-words.auditKind.settings"),
  }),
);
const SOURCE_NAMES = perLanguage(
  (): Record<AuditSource, string> => ({
    Person: t("session.code-words.auditSource.person"),
    Import: t("session.code-words.auditSource.import"),
    "Sensor feed": t("session.code-words.auditSource.sensorFeed"),
    Agent: t("session.code-words.auditSource.agent"),
    Integration: t("session.code-words.auditSource.integration"),
    "Automation rule": t("session.code-words.auditSource.automationRule"),
    Hum: t("session.code-words.auditSource.hum"),
  }),
);
const ACTIVITY_NAMES = perLanguage(
  (): Record<AuditActivityKind, string> => ({
    "Field edits": t("session.code-words.auditActivity.fieldEdits"),
    "State and moves": t("session.code-words.auditActivity.stateAndMoves"),
    Flags: t("session.code-words.auditActivity.flags"),
    Readings: t("session.meter.readings"),
    Work: t("session.code-words.auditActivity.work"),
    Documents: t("session.code-words.auditActivity.documents"),
    Conflicts: t("session.code-words.auditActivity.conflicts"),
    Comments: t("session.code-words.auditActivity.comments"),
    Fields: t("session.code-words.auditActivity.fields"),
    "Defaults and drawing": t(
      "session.code-words.auditActivity.defaultsAndDrawing",
    ),
    Archive: t("session.code-words.auditActivity.archive"),
    "Roles and access": t("session.code-words.auditActivity.rolesAndAccess"),
    Details: t("session.code-words.auditActivity.details"),
    Placements: t("session.code-words.auditActivity.placements"),
    "Opening balances": t("session.code-words.auditActivity.openingBalances"),
  }),
);
const DRAWING_NAMES = perLanguage(
  (): Readonly<Record<string, string>> => ({
    "01": t("session.code-words.drawing.01"),
    "02": t("session.code-words.drawing.02"),
    "03": t("session.code-words.drawing.03"),
    "04": t("session.code-words.drawing.04"),
    "05": t("session.code-words.drawing.05"),
    "06": t("session.code-words.drawing.06"),
    "07": t("session.code-words.drawing.07"),
    "08": t("session.code-words.drawing.08"),
    "09": t("session.code-words.drawing.09"),
    "10": t("session.code-words.drawing.10"),
    "11": t("session.code-words.drawing.11"),
    "12": t("session.code-words.drawing.12"),
    "13": t("session.code-words.drawing.13"),
    "14": t("session.code-words.drawing.14"),
    "15": t("session.code-words.drawing.15"),
    "16": t("session.code-words.drawing.16"),
    "17": t("session.code-words.drawing.17"),
    "18": t("session.code-words.drawing.18"),
    "19": t("session.code-words.drawing.19"),
    "20": t("session.code-words.drawing.20"),
    "21": t("session.code-words.drawing.21"),
    "22": t("session.code-words.drawing.22"),
    "23": t("session.code-words.drawing.23"),
    "24": t("session.code-words.drawing.24"),
    "25": t("session.code-words.drawing.25"),
    "26": t("session.code-words.drawing.26"),
    "27": t("session.code-words.drawing.27"),
    "28": t("session.code-words.drawing.28"),
    "29": t("session.code-words.drawing.29"),
    "30": t("session.code-words.drawing.30"),
    "31": t("session.code-words.drawing.31"),
    "32": t("session.code-words.drawing.32"),
    "33": t("session.code-words.drawing.33"),
    "34": t("session.code-words.drawing.34"),
  }),
);

export const roleName = (role: Role): string => ROLE_NAMES[role];
export const auditKindName = (kind: AuditKind): string => KIND_NAMES[kind];
export const auditSourceName = (source: AuditSource): string =>
  SOURCE_NAMES[source];
export const auditActivityName = (kind: string): string =>
  Object.hasOwn(ACTIVITY_NAMES, kind)
    ? ACTIVITY_NAMES[kind as AuditActivityKind]
    : kind;
/** A starter drawing's name by its id, or undefined for an unknown id. */
export const drawingName = (id: string): string | undefined =>
  Object.hasOwn(DRAWING_NAMES, id) ? DRAWING_NAMES[id] : undefined;
