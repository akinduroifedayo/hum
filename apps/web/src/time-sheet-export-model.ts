import type {
  TimeSheetExportRecord,
  TimeSheetPress,
} from "./time-sheet-export-api.ts";

export const EXPORT_POLL_MS = 10_000;
export const EXPORT_CONFIRM_MS = 15_000;

export type LocalPress = {
  kind: "starting" | "refused" | "unconfirmed";
  press: TimeSheetPress;
  /** The record version this outcome arrived over. A newer record outranks it (#692). */
  since: string | null;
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
  // A record of the press's own export answers it; any other record only outranks it.
  const local =
    view.local && view.local.press.pressId !== incoming.pressId
      ? view.local
      : null;
  return { ...emptyExport, record: incoming, local };
}

/** The press's newest outcome, arriving over whatever record the tab holds now. */
export function pressOutcome(
  view: TimeSheetExportView,
  kind: LocalPress["kind"],
  press: TimeSheetPress,
  since = view.record?.version ?? null,
): TimeSheetExportView {
  return { ...view, local: { kind, press, since }, downloadFailed: false };
}

/**
 * What the header and strip show (#692): a live record, else the newest outcome
 * since the tab's latest press, else the record.
 */
export function visibleExport(view: TimeSheetExportView): TimeSheetExportView {
  const { record, local } = view;
  if (!local) return view;
  const localWins =
    !activeExport(record) &&
    (!record ||
      (local.since !== null && BigInt(record.version) <= BigInt(local.since)));
  return localWins
    ? { ...view, record: null, downloaded: false, downloadFailed: false }
    : { ...view, local: null };
}

/** A press needs a synced tab with no live record and no press still starting. */
export function pressable(view: TimeSheetExportView) {
  return !activeExport(view.record) && view.local?.kind !== "starting";
}

export type SpokenExport = { title: string; failed: boolean };

/**
 * What the header's polite region says for a strip change: the text, "" to
 * clear it, or null to leave it. Exactly one source speaks each change, so a
 * title that just took focus speaks itself, and a press drops whatever the
 * open dialog was holding (#692).
 */
export function exportAnnouncement(
  was: SpokenExport,
  now: SpokenExport,
  {
    pressed,
    titleFocused,
    failureText,
  }: { pressed: boolean; titleFocused: boolean; failureText: string },
): string | null {
  if (pressed) return "";
  if (now.failed && !was.failed) return failureText;
  if (now.title !== was.title) return titleFocused ? "" : now.title;
  if (was.failed && !now.failed) return "";
  return null;
}
