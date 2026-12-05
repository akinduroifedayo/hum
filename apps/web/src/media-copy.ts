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
    "Close work order waits until every photo and recording is uploaded and verified.",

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
} as const;
