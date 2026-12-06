const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

export const mediaCopy = {
  headingCount: (n: number) => `Photos and recordings · ${n}`,
  photo: (n: number) => `Photo ${n}`,
  openPhoto: (n: number) => `Open photo ${n} full size`,
  recording: "Recording",
  verifiedAt: (time: string) => `Uploaded and verified ${time}`,
  uploading: "Uploading",
  cleared: "Removed after the time this site keeps recordings.",
  deletedByAdmin: "Deleted by an admin.",
  playOnly:
    "Only the speaker and the site’s Supervisors, Managers and Admins can play this recording.",

  uploadingTitle: (photos: number, recordings: number) => {
    const parts = [
      photos > 0 ? plural(photos, "photo", "photos") : "",
      recordings > 0 ? plural(recordings, "recording", "recordings") : "",
    ].filter(Boolean);
    return `Uploading ${parts.join(" and ")}`;
  },
  verifiedCount: (verified: number, total: number) =>
    `${verified} of ${total} ${total === 1 ? "file" : "files"} verified`,
  closeWaits:
    "Close work order waits until every photo and recording is uploaded and verified, or marked missing.",

  deleteRecording: "Delete recording…",
  deleteTitle: "Delete this recording?",
  deleteIntro:
    "Hum removes the recording for everyone. The delete stays in the audit trail. It can’t be undone.",
  keepRecording: "Keep recording",
  confirmDelete: "Delete recording",
  deleting: "Deleting…",
  deleted: "Recording deleted.",
  deleteRefused: "Your role no longer allows this. Nothing was changed.",
  deleteFailed: "Hum couldn’t delete this recording. Try again.",
  noConnection:
    "No connection. Nothing is deleted until Hum answers; the web keeps nothing on this computer.",

  markMissing: "Mark missing…",
  markTitle: (kind: "photo" | "recording") => `Mark this ${kind} missing?`,
  markIntro:
    "Use this when the file can’t arrive, for example the phone was lost or broken. Nothing is deleted. If it arrives later, Hum attaches it and clears the mark.",
  reason: "Reason",
  markReasonHelp: (code: string) =>
    `People who open ${code} later will see it.`,
  markReasonBlank: (code: string) =>
    `Give a reason. People who open ${code} later will see it.`,
  keepWaiting: "Keep waiting",
  confirmMark: "Mark missing",
  marking: "Marking…",
  marked: "Marked missing. Close no longer waits for it.",
  missing: "Missing",
  markedBy: (name: string, role: string, time: string) =>
    `Marked missing by ${name}, ${role} · ${time}`,
  quoted: (reason: string) => `“${reason}”`,
  arrivedAfterMissing: "Arrived after it was marked missing",
  markRefused: "Your role no longer allows this. Nothing was changed.",
  markArrived: "The file arrived, so it isn’t missing. Nothing was changed.",
  markTaken: "Someone else marked it missing first. Nothing was changed.",
  markLocked:
    "This work order is closed or cancelled, so its files can’t be marked. Nothing was changed.",
  markFailed: "Hum couldn’t mark this file missing. Try again.",
  markNoConnection:
    "No connection. Nothing is marked until Hum answers; the web keeps nothing on this computer.",
} as const;
