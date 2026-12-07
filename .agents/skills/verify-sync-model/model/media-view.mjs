// Plain-English labels for the pstack statechart run on HumMedia.cfg: one file on a work order.
export const title = "A work order's file and the Missing mark (WO rule 20)";

export const state = (v) => {
  const order =
    v.status === "closed"
      ? "Closed"
      : v.status === "complete"
        ? "Complete"
        : "Open";
  const auto = v.autoClose ? " (closes automatically)" : "";
  if (v.held === 2) return `${order}${auto}, file attached`;
  if (v.missing) return `${order}${auto}, file marked Missing`;
  return `${order}${auto}, file uploading`;
};

const LABELS = {
  HumVerifiesFile: "the last part arrives and Hum verifies it",
  SomeoneMarksMissing: "a Supervisor marks it Missing, with a reason",
  SupervisorCloses: "a Supervisor closes the work order",
  TechCompletes: "the technician marks it Complete",
};

export const step = (action) => LABELS[action] ?? action;
