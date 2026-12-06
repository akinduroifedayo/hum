// Plain-English labels for the pstack statechart run on HumMedia.cfg: one file on a work order.
export const title = "A work order's file and the Missing mark (WO rule 20)";

export const state = (v) => {
  const order = v.status === "closed" ? "Closed" : "Open";
  if (v.held === 2) return `${order}, file attached`;
  if (v.missing) return `${order}, file marked Missing`;
  return `${order}, file uploading`;
};

const LABELS = {
  HumVerifiesFile: "the last part arrives and Hum verifies it",
  SomeoneMarksMissing: "a Supervisor marks it Missing, with a reason",
  SupervisorCloses: "a Supervisor closes the work order",
};

export const step = (action) => LABELS[action] ?? action;
