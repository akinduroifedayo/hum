import { isObject } from "./parse.ts";
import { pmSearchFinds } from "./pms.ts";
import {
  MAX_REPORT_NAME,
  type ReportAccess,
  type ReportField,
  type ReportGrant,
  type ReportGrantAccess,
  ReportProblem,
} from "./report-builder.ts";
import { grantAccessOf } from "./report-parse.ts";

export const MAX_REPORT_TAGS = 20;
export const MAX_REPORT_TAG = 40;

export type ReportPerson = Pick<ReportGrant, "person_id" | "name">;

/** A report its reader can open now, and how they keep it. Others see none of that. */
export interface ReportLibraryItem {
  report_id: string;
  name: string;
  access: ReportAccess;
  owner: ReportPerson;
  favorite: boolean;
  tags: string[];
  /** When the reader last opened it, null when they never have. */
  opened_at: string | null;
  /** The folders open to the reader that hold it: their own, and shared ones. */
  folder_ids: string[];
}

/** Its owner puts reports in it and shares it; that opens no report to anyone. */
export interface ReportFolder {
  id: string;
  /** Goes up with each saved change. */
  revision: number;
  name: string;
  access: "owner" | "viewer";
  owner: ReportPerson;
  shared: boolean;
}

export interface ReportLibrary {
  reports: ReportLibraryItem[];
  folders: ReportFolder[];
}

/** Only the parts sent change. A null folder takes the report out of its folder. */
export interface ReportLibraryChange {
  favorite?: boolean;
  tags?: string[];
  folder_id?: string | null;
  opened?: true;
}

/** What to save over the revision last read; 0 makes it. */
export type SaveReportFolder = Pick<ReportFolder, "name" | "revision">;

/** Someone the folder or the report is shared with, and their access to the report now. */
export interface ReportRightsPerson extends ReportPerson {
  access: ReportGrantAccess | null;
  /** The most their crews, roles and site give, before any block. */
  group_access: ReportGrantAccess | null;
  /** Shut out, whatever grants reach them. */
  blocked: boolean;
  in_folder: boolean;
}
/** Null for a reader who doesn't own the report: only its owner learns who can open it. */
export type ReportRights = ReportRightsPerson[] | null;

export interface ReportRightsChoice {
  person_id: string;
  access: ReportGrantAccess | null;
}
export interface ReportRightsStep extends ReportPerson {
  from: ReportGrantAccess | null;
  to: ReportGrantAccess | null;
}

const rank = (access: ReportGrantAccess | null) =>
  access === null ? 0 : access === "viewer" ? 1 : 2;

/**
 * Who gains and loses rights if the owner confirms these choices. Moving a
 * report changes nobody's, so without a choice both lists are empty. Each
 * choice is then confirmed on its own, as a grant or a revocation. It sets
 * only the person's own grant: a group's still counts, and a block still wins.
 */
export function reportRightsChange(
  people: readonly ReportRightsPerson[],
  choices: readonly ReportRightsChoice[] = [],
): { gains: ReportRightsStep[]; loses: ReportRightsStep[] } {
  const steps = people.flatMap(
    ({ person_id, name, access, group_access, blocked }) => {
      const choice = choices.find((each) => each.person_id === person_id);
      if (!choice || blocked) return [];
      const to =
        rank(choice.access) > rank(group_access) ? choice.access : group_access;
      return [{ person_id, name, from: access, to }];
    },
  );
  return {
    gains: steps.filter(({ from, to }) => rank(to) > rank(from)),
    loses: steps.filter(({ from, to }) => rank(to) < rank(from)),
  };
}

export interface ReportLibraryFilter {
  text?: string;
  library?: "personal" | "shared";
  favorite?: true;
  tag?: string;
  /** Null finds the reports in no folder. */
  folder_id?: string | null;
}

const sameTag = (a: string, b: string) =>
  a.toLocaleLowerCase() === b.toLocaleLowerCase();

/** The reports that pass every part of the filter, in the order given. */
export const findReports = (
  reports: readonly ReportLibraryItem[],
  { text = "", library, favorite, tag, folder_id }: ReportLibraryFilter,
): ReportLibraryItem[] =>
  reports.filter(
    (report) =>
      pmSearchFinds(text, [report.name, report.owner.name, ...report.tags]) &&
      (library === undefined ||
        (library === "personal") === (report.access === "owner")) &&
      (!favorite || report.favorite) &&
      (tag === undefined || report.tags.some((own) => sameTag(own, tag))) &&
      (folder_id === undefined ||
        (folder_id === null
          ? report.folder_ids.length === 0
          : report.folder_ids.includes(folder_id))),
  );

/** The reports the reader opened, the latest first. */
export const recentReports = (
  reports: readonly ReportLibraryItem[],
  limit: number,
): ReportLibraryItem[] =>
  reports
    .flatMap((report) =>
      report.opened_at === null
        ? []
        : [{ report, at: Date.parse(report.opened_at) }],
    )
    .sort((a, b) => b.at - a.at)
    .slice(0, limit)
    .map(({ report }) => report);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function objectOf(value: unknown, field: ReportField): Record<string, unknown> {
  if (!isObject(value)) throw new ReportProblem(field);
  return value;
}

function listOf<T>(
  value: unknown,
  read: (each: unknown) => T,
  field: ReportField,
): T[] {
  if (!Array.isArray(value)) throw new ReportProblem(field);
  return value.map(read);
}

function uuidOf(value: unknown, field: ReportField): string {
  if (typeof value !== "string" || !UUID.test(value))
    throw new ReportProblem(field);
  return value.toLowerCase();
}

function flagOf(value: unknown, field: ReportField): boolean {
  if (typeof value !== "boolean") throw new ReportProblem(field);
  return value;
}

function oneOf<T extends string>(
  value: unknown,
  known: readonly T[],
  field: ReportField,
): T {
  const found = known.find((each) => each === value);
  if (found === undefined) throw new ReportProblem(field);
  return found;
}

function textOf(value: unknown, max: number, field: ReportField): string {
  const text = typeof value === "string" ? value.trim() : "";
  if (text.length === 0 || text.length > max || /[\p{Cc}\p{Cs}]/u.test(text))
    throw new ReportProblem(field);
  return text;
}

function revisionOf(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
    throw new ReportProblem("revision");
  return value;
}

function tagsOf(value: unknown): string[] {
  const tags = listOf(
    value,
    (each) => textOf(each, MAX_REPORT_TAG, "tags"),
    "tags",
  );
  if (
    tags.length > MAX_REPORT_TAGS ||
    tags.some((tag, at) => tags.slice(0, at).some((one) => sameTag(one, tag)))
  )
    throw new ReportProblem("tags");
  return tags;
}

export function parseReportLibraryChange(body: unknown): ReportLibraryChange {
  const { favorite, tags, folder_id, opened, ...rest } = objectOf(
    body,
    "definition",
  );
  const change: ReportLibraryChange = {};
  if (favorite !== undefined) change.favorite = flagOf(favorite, "favorite");
  if (tags !== undefined) change.tags = tagsOf(tags);
  if (folder_id !== undefined)
    change.folder_id = folder_id === null ? null : uuidOf(folder_id, "folder");
  if (opened !== undefined) {
    if (opened !== true) throw new ReportProblem("opened");
    change.opened = opened;
  }
  if (Object.keys(rest).length > 0 || Object.keys(change).length === 0)
    throw new ReportProblem("definition");
  return change;
}

export function parseSaveReportFolder(body: unknown): SaveReportFolder {
  const { name, revision, ...rest } = objectOf(body, "definition");
  if (Object.keys(rest).length > 0) throw new ReportProblem("definition");
  return {
    name: textOf(name, MAX_REPORT_NAME, "name"),
    revision: revisionOf(revision),
  };
}

function personOf(value: unknown): ReportPerson {
  const { person_id, name } = objectOf(value, "id");
  if (typeof name !== "string") throw new ReportProblem("name");
  return { person_id: uuidOf(person_id, "id"), name };
}

function openedAt(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== "string" || Number.isNaN(Date.parse(value)))
    throw new ReportProblem("opened");
  return value;
}

export function parseReportLibraryItem(value: unknown): ReportLibraryItem {
  const given = objectOf(value, "definition");
  return {
    report_id: uuidOf(given.report_id, "id"),
    name: textOf(given.name, MAX_REPORT_NAME, "name"),
    access: oneOf(given.access, ["viewer", "editor", "owner"], "access"),
    owner: personOf(given.owner),
    favorite: flagOf(given.favorite, "favorite"),
    tags: tagsOf(given.tags),
    opened_at: openedAt(given.opened_at),
    folder_ids: listOf(
      given.folder_ids,
      (each) => uuidOf(each, "folder"),
      "folder",
    ),
  };
}

export function parseReportFolder(value: unknown): ReportFolder {
  const given = objectOf(value, "folder");
  return {
    id: uuidOf(given.id, "id"),
    revision: revisionOf(given.revision),
    name: textOf(given.name, MAX_REPORT_NAME, "name"),
    access: oneOf(given.access, ["owner", "viewer"], "access"),
    owner: personOf(given.owner),
    shared: flagOf(given.shared, "access"),
  };
}

export function parseReportLibrary(body: unknown): ReportLibrary {
  const { reports, folders } = objectOf(body, "definition");
  return {
    reports: listOf(reports, parseReportLibraryItem, "definition"),
    folders: listOf(folders, parseReportFolder, "folder"),
  };
}

export const parseReportFolderPeople = (body: unknown): ReportPerson[] =>
  listOf(objectOf(body, "folder").people, personOf, "folder");

export function parseReportRights(body: unknown): ReportRights {
  const { people } = objectOf(body, "access");
  if (people === null) return null;
  const accessOf = (value: unknown): ReportGrantAccess | null =>
    value === null ? null : grantAccessOf(value);
  return listOf(
    people,
    (each): ReportRightsPerson => {
      const { access, group_access, blocked, in_folder } = objectOf(
        each,
        "access",
      );
      return {
        ...personOf(each),
        access: accessOf(access),
        group_access: accessOf(group_access),
        blocked: flagOf(blocked, "access"),
        in_folder: flagOf(in_folder, "folder"),
      };
    },
    "access",
  );
}
