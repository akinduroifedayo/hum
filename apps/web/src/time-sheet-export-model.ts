import type {
  TimeSheetExportRecord,
  TimeSheetPress,
} from "./time-sheet-export-api.ts";

export const EXPORT_POLL_MS = 10_000;
export const EXPORT_CONFIRM_MS = 15_000;

export type LocalPress = {
  kind: "starting" | "refused" | "unconfirmed";
  press: TimeSheetPress;
};

export interface TimeSheetExportView {
  record: TimeSheetExportRecord | null;
  local: LocalPress | null;
  downloaded: boolean;
  downloadFailed: boolean;
  downloading: boolean;
}

export const emptyExport: TimeSheetExportView = {
  record: null,
  local: null,
  downloaded: false,
  downloadFailed: false,
  downloading: false,
};

export function activeExport(record: TimeSheetExportRecord | null) {
  return record?.state === "counting" || record?.state === "preparing";
}

/** Versions describe server transitions. A slow read or replay can carry an old one. */
export function receiveExport(
  view: TimeSheetExportView,
  incoming: TimeSheetExportRecord | null,
): TimeSheetExportView {
  if (
    !incoming ||
    (view.record && BigInt(incoming.version) <= BigInt(view.record.version))
  )
    return view;
  return { ...emptyExport, record: incoming };
}
