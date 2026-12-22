import {
  parseReportFolder,
  parseReportFolderPeople,
  parseReportLibrary,
  parseReportLibraryItem,
  parseReportRights,
  type ReportFolder,
  type ReportLibrary,
  type ReportLibraryChange,
  type ReportLibraryItem,
  type ReportPerson,
  type ReportRights,
  type SaveReportFolder,
} from "@hum/session";
import { type Answer, type ApiOptions, apiCaller } from "../auth/api.ts";
import { type ComplianceError, parseError } from "../pm-compliance/api.ts";

type Reply<T> = Promise<Answer<T, ComplianceError>>;

export interface ReportLibraryApi {
  read(): Reply<ReportLibrary>;
  change(report: string, change: ReportLibraryChange): Reply<ReportLibraryItem>;
  saveFolder(id: string, folder: SaveReportFolder): Reply<ReportFolder>;
  removeFolder(id: string): Reply<undefined>;
  people(folder: string): Reply<ReportPerson[]>;
  share(folder: string, person: string): Reply<ReportPerson[]>;
  unshare(folder: string, person: string): Reply<ReportPerson[]>;
  rights(folder: string, report: string): Reply<ReportRights>;
}

export function reportLibraryApi(
  baseUrl: string,
  token: string,
  siteId: string,
  options: ApiOptions = {},
): ReportLibraryApi {
  const call = apiCaller(baseUrl, parseError, options);
  const at = (...rest: string[]) =>
    ["/api/sites", ...[siteId, ...rest].map(encodeURIComponent)].join("/");
  const signed = { secret: true, token };
  return {
    read: () =>
      call(
        at("report-library"),
        { method: "GET", ...signed },
        parseReportLibrary,
      ),
    change: (report, change) =>
      call(
        at("report-library", report),
        { method: "PATCH", ...signed, body: change },
        parseReportLibraryItem,
      ),
    saveFolder: (id, folder) =>
      call(
        at("report-folders", id),
        { method: "PUT", ...signed, body: folder },
        parseReportFolder,
      ),
    removeFolder: (id) =>
      call(
        at("report-folders", id),
        { method: "DELETE", ...signed },
        () => undefined,
      ),
    people: (folder) =>
      call(
        at("report-folders", folder, "people"),
        { method: "GET", ...signed },
        parseReportFolderPeople,
      ),
    share: (folder, person) =>
      call(
        at("report-folders", folder, "people", person),
        { method: "PUT", ...signed },
        parseReportFolderPeople,
      ),
    unshare: (folder, person) =>
      call(
        at("report-folders", folder, "people", person),
        { method: "DELETE", ...signed },
        parseReportFolderPeople,
      ),
    rights: (folder, report) =>
      call(
        at("report-folders", folder, "reports", report, "rights"),
        { method: "GET", ...signed },
        parseReportRights,
      ),
  };
}
