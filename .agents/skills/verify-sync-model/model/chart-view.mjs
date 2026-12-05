// Plain-English labels for the pstack statechart run on chart.cfg: one phone's edit,
// as the phone shows it, and as the review queue holds it once it arrived late.
const late = {
  open: "In the review queue",
  accept: "Accepted, in Undo time",
  accepted: "Applied as its author",
};

export const title = "Hum offline sync: one phone's edit";

export const state = (v) => {
  if (v.stored.e1 === "late") return late[v.review.e1];
  const st = v.st.e1;
  if (st === "none") return "Nothing saved";
  if (st === "saved") return "Saved on device";
  if (st === "queued") return "Queued";
  if (st === "uploading") return "Uploading";
  return v.pulled.e1 ? "Synced" : "Uploading";
};

export const group = (v) => (v.stored.e1 === "late" ? "Late entry" : "Sync");
export const colors = { Sync: "blue", "Late entry": "orange" };

const LABELS = {
  YouSave: "you save",
  SavedTimerFires: "4 seconds pass",
  LaneSendsBatch: "the phone sends it",
  PushAnswered: "Hum's answer arrives",
  PushGetsNoAnswer: "no answer comes",
  YouSignIn: "you sign in again",
  LanePulls: "the phone pulls Hum's copy",
  HumQueuesLateEntry:
    "Hum keeps it as a late entry [it was queued before access ended]",
  ReviewerAccepts: "a Supervisor accepts",
  HumFinalizesAccept: "the Undo time ends",
};

export const step = (action) => LABELS[action] ?? action;
