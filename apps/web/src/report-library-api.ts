import {
  parseReportFolder,
  parseReportFolderPeople,
  parseReportLibrary,
  parseReportLibraryItem,
  parseReportRights,
  type ReportLibraryChange,
  type SaveReportFolder,
} from "@hum/session";
import { createCaller, type Fetch, humFetch } from "./api-call.ts";
import { parseReportError } from "./pm-compliance-api.ts";

export function createReportLibraryApi(fetchImpl: Fetch = humFetch) {
  const call = createCaller(fetchImpl, parseReportError);
  const at = (site: string, ...rest: string[]) =>
    ["/api/sites", ...[site, ...rest].map(encodeURIComponent)].join("/");
  return {
    read: (site: string) =>
      call(at(site, "report-library"), { method: "GET" }, parseReportLibrary),
    change: (site: string, report: string, change: ReportLibraryChange) =>
      call(
        at(site, "report-library", report),
        { method: "PATCH", body: change },
        parseReportLibraryItem,
      ),
    /** Keep one id for a new folder, so a repeat after a lost answer is safe. */
    saveFolder: (site: string, id: string, folder: SaveReportFolder) =>
      call(
        at(site, "report-folders", id),
        { method: "PUT", body: folder },
        parseReportFolder,
      ),
    removeFolder: (site: string, id: string) =>
      call(
        at(site, "report-folders", id),
        { method: "DELETE" },
        () => undefined,
      ),
    people: (site: string, folder: string) =>
      call(
        at(site, "report-folders", folder, "people"),
        { method: "GET" },
        parseReportFolderPeople,
      ),
    share: (site: string, folder: string, person: string) =>
      call(
        at(site, "report-folders", folder, "people", person),
        { method: "PUT" },
        parseReportFolderPeople,
      ),
    unshare: (site: string, folder: string, person: string) =>
      call(
        at(site, "report-folders", folder, "people", person),
        { method: "DELETE" },
        parseReportFolderPeople,
      ),
    /** What `reportRightsChange` previews; each change is confirmed as a grant. */
    rights: (site: string, folder: string, report: string) =>
      call(
        at(site, "report-folders", folder, "reports", report, "rights"),
        { method: "GET" },
        parseReportRights,
      ),
  };
}
