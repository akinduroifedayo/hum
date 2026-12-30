import { t } from "@hum/i18n/web";
import {
  type DocumentFile,
  type DocumentSource,
  type DocumentTextProblem,
  fileSizeText,
  MAX_DOCUMENT_NOTE,
  MAX_DOCUMENT_TITLE,
} from "@hum/session";

/** Words for technical documents on the web (#172, DESIGN.md "Documents & Work Instructions"). */
export const words = {
  partFile: (name: string, file: string) =>
    t("web.documents-copy.words.partFile", { name, file }),
  documents: t("web.documents-copy.words.documents"),
  technical: t("web.documents-copy.words.technical"),
  findFile: t("web.documents-copy.words.findFile"),
  noFiles: t("web.documents-copy.words.noFiles"),
  earlier: t("web.documents-copy.words.earlier"),
  empty: t("web.documents-copy.words.empty"),
  add: t("web.documents-copy.words.add"),
  loading: t("web.documents-copy.words.loading"),
  refreshFailed: t("web.documents-copy.words.refreshFailed"),
  loadFailed: t("web.documents-copy.words.loadFailed"),
  loadFailedTitle: t("web.documents-copy.words.loadFailedTitle"),
  loadOfflineBody: t("web.documents-copy.words.loadOfflineBody"),
  tryAgain: t("web.documents-copy.words.tryAgain"),
  download: t("web.documents-copy.words.download"),
  open: (title: string) => t("web.documents-copy.words.open", { title }),
  openShort: t("web.documents-copy.words.openShort"),
  downloadTitle: (title: string) =>
    t("web.documents-copy.words.downloadTitle", { title }),
  needsUpdate: t("web.documents-copy.words.needsUpdate"),
  close: t("web.documents-copy.words.close"),
  moreActions: t("web.documents-copy.words.moreActions"),
  versionHistory: t("web.documents-copy.words.versionHistory"),
  newest: t("web.documents-copy.words.newest"),
  archived: t("web.documents-copy.words.archived"),
  archivedNote: t("web.documents-copy.words.archivedNote"),
  version: (n: number) => t("web.documents-copy.words.version", { n }),
  openVersion: (n: number) => t("web.documents-copy.words.openVersion", { n }),
  reviewVersion: (n: number) =>
    t("web.documents-copy.words.reviewVersion", { n }),
  versionBy: (file: DocumentFile, date: string) =>
    `${file.created_by_name || t("web.documents-copy.words.versionBy")} · ${date}`,
  uploadNewVersion: t("web.documents-copy.words.uploadNewVersion"),
  archive: t("web.documents-copy.words.archive"),
  archiveTitle: t("web.documents-copy.words.archiveTitle"),
  archiveBody: (title: string) =>
    t("web.documents-copy.words.archiveBody", { title }),
  cancel: t("web.documents-copy.words.cancel"),
  archiveFailed: t("web.documents-copy.words.archiveFailed"),
  fit: t("web.documents-copy.words.fit"),
  zoomIn: t("web.documents-copy.words.zoomIn"),
  zoomOut: t("web.documents-copy.words.zoomOut"),
  zoomLevel: (percent: number) => `${percent}%`,
  pageOf: (page: number, pages: number) =>
    t("web.documents-copy.words.pageOf", { page, pages }),
  viewerLoading: t("web.documents-copy.words.viewerLoading"),
  viewerFailed: t("web.documents-copy.words.viewerFailed"),
  downloadOnly: t("web.documents-copy.words.downloadOnly"),
  notesTitle: (n: number) =>
    n === 1
      ? t("web.documents-copy.words.notesTitle")
      : t("web.documents-copy.words.notesTitle.2", { n }),
  noteAgainst: (version: number, name: string) =>
    t("web.documents-copy.words.noteAgainst.2", {
      version,
      value: name || t("web.documents-copy.words.noteAgainst"),
    }),
  notesSettle: t("web.documents-copy.words.notesSettle"),
  markNeedsUpdate: t("web.documents-copy.words.markNeedsUpdate"),
  noteLabel: t("web.documents-copy.words.noteLabel"),
  discardNote: (version: number) =>
    t("web.documents-copy.words.discardNote", { version }),
  noteHelp: t("web.documents-copy.words.noteHelp"),
  sendNote: t("web.documents-copy.words.sendNote"),
  noteSent: t("web.documents-copy.words.noteSent"),
  noteFailed: t("web.documents-copy.words.noteFailed"),
  chooseFile: t("web.documents-copy.words.chooseFile"),
  changeFile: t("web.documents-copy.words.changeFile"),
  titleLabel: t("web.documents-copy.words.titleLabel"),
  siteLimit: (bytes: number) =>
    t("web.documents-copy.words.siteLimit", {
      fileSizeText: fileSizeText(bytes),
    }),
  tooLarge: (bytes: number) =>
    t("web.documents-copy.words.tooLarge", {
      fileSizeText: fileSizeText(bytes),
    }),
  upload: t("web.documents-copy.words.upload"),
  uploading: (percent: number) =>
    t("web.documents-copy.words.uploading", { percent }),
  uploadFailed: t("web.documents-copy.words.uploadFailed"),
  noConnection: t("web.documents-copy.words.noConnectionStays"),
  noteNoConnection: t("web.documents-copy.words.noteNoConnectionStays"),
  added: (title: string) => t("web.documents-copy.words.added", { title }),
  newVersionAdded: (n: number) =>
    t("web.documents-copy.words.newVersionAdded", { n }),
  archivedToast: (title: string) =>
    t("web.documents-copy.words.archivedToast", { title }),
  instructionsAndDocuments: t(
    "web.documents-copy.words.instructionsAndDocuments",
  ),
  instructions: t("web.documents-copy.words.instructions"),
  instructionsCount: (n: number) =>
    t("web.documents-copy.words.instructionsCount", { n }),
  emptyInstructions: t("web.documents-copy.words.emptyInstructions"),
  addInstruction: t("web.documents-copy.words.addInstruction"),
  safetyProcedure: t("web.documents-copy.words.safetyProcedure"),
  safetyHelp: t("web.documents-copy.words.safetyHelp"),
  issuedWithWorkOrder: t("web.documents-copy.words.issuedWithWorkOrder"),
  waitingForApproval: (n: number) =>
    t("web.documents-copy.words.waitingForApproval", { n }),
  notShownOnFieldWork: t("web.documents-copy.words.notShownOnFieldWork"),
  approve: (n: number) => t("web.documents-copy.words.approve", { n }),
  approveBody: (n: number) => t("web.documents-copy.words.approveBody", { n }),
  approveFailed: t("web.documents-copy.words.approveFailed"),
  approveNotOffered: t("web.documents-copy.words.approveNotOffered"),
  approveMismatch: t("web.documents-copy.words.approveMismatch"),
  approveNeedsPdf: t("web.documents-copy.words.approveNeedsPdf"),
  approveNewer: (newer: number, n: number) =>
    t("web.documents-copy.words.approveNewer", { newer, n }),
  replacesImported: (n: number) =>
    t("web.documents-copy.words.replacesImported", { n }),
  replacesImportedNotPdf: (n: number) =>
    t("web.documents-copy.words.replacesImportedNotPdf", { n }),
  approvedToast: (n: number) =>
    t("web.documents-copy.words.approvedToast", { n }),
  versionSummary: (issued: number, newest: number | null) =>
    newest === null
      ? t("web.documents-copy.words.versionSummary", { issued })
      : t("web.documents-copy.words.versionSummary.2", { issued, newest }),
  use: (n: number) => t("web.documents-copy.words.use", { n }),
  useTitle: (code: string, n: number) =>
    t("web.documents-copy.words.useTitle", { n, code }),
  useBody: (code: string, from: number, to: number) =>
    t("web.documents-copy.words.useBody", { code, to, from, from2: from }),
  keepVersion: (n: number) => t("web.documents-copy.words.keepVersion", { n }),
  usedToast: (code: string, n: number) =>
    t("web.documents-copy.words.usedToast", { code, n }),
  workStarted: (code: string, n: number) =>
    t("web.documents-copy.words.workStarted", { code, n }),
  useFailed: t("web.documents-copy.words.useFailed"),
  keepOnPhones: t("web.documents-copy.words.keepOnPhones"),
  keepHelp: t("web.documents-copy.words.keepHelp"),
  keepFailed: t("web.documents-copy.words.keepFailed"),
  offlineNote: t("web.documents-copy.words.offlineNote"),
  sources: {
    asset: t("web.documents-copy.words.sources.asset"),
    parent: t("web.documents-copy.words.sources.parent"),
    asset_type: t("web.documents-copy.words.sources.asset_type"),
    location: t("web.documents-copy.words.sources.location"),
  } satisfies Record<DocumentSource, string>,
  sourceNamed: {
    parent: (name: string) =>
      t("web.documents-copy.words.sourceNamed.parent", { name }),
    asset_type: (name: string) =>
      t("web.documents-copy.words.sourceNamed.asset_type", { name }),
    location: (name: string) =>
      t("web.documents-copy.words.sourceNamed.location", { name }),
  } satisfies Record<
    Exclude<DocumentSource, "asset">,
    (name: string) => string
  >,
  problems: {
    required: (field: "title" | "note") =>
      field === "title"
        ? t("web.documents-copy.words.problems.required")
        : t("web.documents-copy.words.problems.required.2"),
    too_long: (field: "title" | "note") =>
      field === "title"
        ? t("web.documents-copy.words.problems.too_long", {
            MAX_DOCUMENT_TITLE: MAX_DOCUMENT_TITLE.toLocaleString("en-US"),
          })
        : t("web.documents-copy.words.problems.too_long.2", {
            MAX_DOCUMENT_NOTE: MAX_DOCUMENT_NOTE.toLocaleString("en-US"),
          }),
  } satisfies Record<DocumentTextProblem, (field: "title" | "note") => string>,
};
