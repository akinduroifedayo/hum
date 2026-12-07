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
  documents: "Documents",
  documentsCount: (n: number) => `Documents · ${n}`,
  technical: "Technical documents",
  technicalCount: (n: number) => `Technical documents · ${n}`,
  empty: "No technical documents yet",
  add: "Add technical document",
  loading: "Loading documents",
  refreshFailed: "Couldn't refresh documents. Showing the last list.",
  loadFailed: "Couldn't load documents.",
  tryAgain: "Try again",
  download: "Download",
  open: (title: string) => `Open ${title}`,
  openShort: "Open",
  downloadTitle: (title: string) => `Download ${title}`,
  needsUpdate: "Needs update",
  close: "Close",
  moreActions: "More document actions",
  versionHistory: "Version history",
  newest: "Newest",
  archived: "Archived",
  archivedNote:
    "This document is archived. It is out of everyday views, and its versions still open from history.",
  version: (n: number) => `v${n}`,
  openVersion: (n: number) => `Open v${n}`,
  reviewVersion: (n: number) => `Review v${n}`,
  versionBy: (file: DocumentFile, date: string) =>
    `${file.created_by_name || "Someone"} · ${date}`,
  uploadNewVersion: "Upload new version",
  archive: "Archive document",
  archiveTitle: "Archive this document?",
  archiveBody: (title: string) =>
    `${title} leaves everyday views. Nothing is deleted: every version stays in its history and the audit trail.`,
  cancel: "Cancel",
  archiveFailed: "Couldn't archive the document. Try again.",
  fit: "Fit",
  zoomIn: "Zoom in",
  zoomOut: "Zoom out",
  zoomLevel: (percent: number) => `${percent}%`,
  pageOf: (page: number, pages: number) => `Page ${page} of ${pages}`,
  viewerLoading: "Loading file",
  viewerFailed: "Couldn't open this file.",
  downloadOnly: "This file type opens outside Hum.",
  notesTitle: (n: number) => (n === 1 ? "1 open note" : `${n} open notes`),
  noteAgainst: (version: number, name: string) =>
    `On v${version} · ${name || "Someone"}`,
  notesSettle: "Uploading a new version settles these notes.",
  markNeedsUpdate: "Mark Needs update",
  noteLabel: "What needs to change",
  noteHelp: "People who can change this document see your note.",
  sendNote: "Send note",
  noteSent: "Note sent. People who can change this document will see it.",
  noteFailed: "Couldn't send the note. Try again.",
  chooseFile: "Choose file",
  changeFile: "Change file",
  titleLabel: "Title",
  siteLimit: (bytes: number) =>
    `Files up to ${fileSizeText(bytes)} on this site.`,
  tooLarge: (bytes: number) =>
    `File is too large. This site accepts files up to ${fileSizeText(bytes)}.`,
  upload: "Upload",
  uploading: (percent: number) => `Uploading · ${percent}%`,
  uploadFailed:
    "Upload stopped. Your file and title are kept. Try again to send the rest.",
  noConnection: "No connection. Your file and title are kept.",
  added: (title: string) => `${title} added`,
  newVersionAdded: (n: number) => `v${n} uploaded. It is now the newest.`,
  archivedToast: (title: string) => `${title} archived`,
  instructionsAndDocuments: "Instructions and documents",
  instructions: "Work instructions",
  instructionsCount: (n: number) => `Work instructions · ${n}`,
  emptyInstructions: "No work instructions yet",
  addInstruction: "Add work instruction",
  safetyProcedure: "Safety procedure",
  safetyHelp:
    "A Supervisor, Manager or Admin approves each version before field work sees it.",
  issuedWithWorkOrder: "Issued with work order",
  waitingForApproval: (n: number) => `v${n} waiting for approval`,
  notShownOnFieldWork: "Waiting for approval · not shown on field work",
  approve: (n: number) => `Approve v${n}`,
  approveBody: (n: number) =>
    `Check v${n} before approving. Field work sees only approved versions.`,
  approveFailed: "Couldn't approve this version. Try again.",
  approveNotOffered:
    "You can't approve this version now. Hum's answer changed; ask an admin if that's wrong.",
  approveMismatch:
    "What's on screen doesn't match Hum's file. Open it again, then approve.",
  approveNeedsPdf: "Upload this procedure as a PDF or image to approve it.",
  approveNewer: (newer: number, n: number) =>
    `v${newer} is newer. This approves v${n} only.`,
  approvedToast: (n: number) => `v${n} approved`,
  versionSummary: (issued: number, newest: number | null) =>
    newest === null
      ? `Issued v${issued}`
      : `Issued v${issued} · Newest v${newest}`,
  use: (n: number) => `Use v${n}`,
  useTitle: (code: string, n: number) => `Use v${n} on ${code}?`,
  useBody: (code: string, from: number, to: number) =>
    `People on ${code} will open v${to} instead of v${from}. If work starts first, it keeps v${from}.`,
  keepVersion: (n: number) => `Keep v${n}`,
  usedToast: (code: string, n: number) => `${code} moved to v${n}`,
  workStarted: (code: string, n: number) =>
    `Work started on ${code}, so it keeps v${n}.`,
  useFailed: "Couldn't change the version. Try again.",
  keepOnPhones: "Keep on phones",
  keepHelp:
    "Phones keep the newest version for the people assigned to work on this asset.",
  keepFailed: "Couldn't change Keep on phones. Try again.",
  offlineNote:
    "No connection. Adding, approving and changing documents need a connection; the web keeps nothing on this computer.",
  sources: {
    asset: "On this asset",
    parent: "Parent assets",
    asset_type: "Asset type",
    location: "Location",
  } satisfies Record<DocumentSource, string>,
  sourceNamed: {
    parent: (name: string) => `From ${name}`,
    asset_type: (name: string) => `From asset type ${name}`,
    location: (name: string) => `From location ${name}`,
  } satisfies Record<
    Exclude<DocumentSource, "asset">,
    (name: string) => string
  >,
  problems: {
    required: (field: "title" | "note") =>
      field === "title" ? "Enter a title." : "Enter a note.",
    too_long: (field: "title" | "note") =>
      field === "title"
        ? `Use ${MAX_DOCUMENT_TITLE} characters or fewer.`
        : `Use ${MAX_DOCUMENT_NOTE} characters or fewer.`,
  } satisfies Record<DocumentTextProblem, (field: "title" | "note") => string>,
};
