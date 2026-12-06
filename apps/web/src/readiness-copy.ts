/** Words for readiness on the work order page (#159). Never a status, and never "Blocked". */
export const readinessCopy = {
  heading: "Readiness",
  ready: "Ready",
  notReady: "Not ready",
  notChecked: "Not checked once work is Complete",
  none: "No readiness checks apply.",
  met: "Met",
  notMet: "Not met",
  metBy: (name: string, role: string, time: string) =>
    `Met by ${name}, ${role} · ${time}`,
  setBackBy: (name: string, role: string, time: string) =>
    `Set back to not met by ${name}, ${role} · ${time}`,
  addedBy: (name: string, role: string, time: string) =>
    `Added by ${name}, ${role} · ${time}`,
  quoted: (note: string) => `“${note}”`,
  markMet: "Mark met",
  setBack: "Set back to not met",
  choose: "Choose checks…",

  chooseTitle: (code: string) => `Readiness checks for ${code}`,
  chooseIntro:
    "Tick the checks this work order needs before it starts. Nothing applies until you tick it.",
  chooseLegend: "Checks that apply",
  saveChecks: "Save checks",
  saving: "Saving…",
  cancel: "Cancel",
  checksSaved: (code: string) => `Readiness checks saved on ${code}.`,

  setBackTitle: (check: string) => `Set ${check} back to not met?`,
  setBackIntro: (code: string) =>
    `${code} shows Not ready until someone marks it met again.`,
  note: "Note (optional)",
  noteHelp: "Say why, so the next person knows.",
  noteLong: "Keep the note to 500 characters.",
  confirmSetBack: "Set back to not met",
  markedMet: (check: string) => `${check} marked met.`,
  setBackDone: (check: string) => `${check} set back to not met.`,

  startTitle: (code: string) => `Start ${code} while not ready?`,
  startWarn: (checks: string) =>
    `These checks aren’t met: ${checks}. You can still start it.`,
  startAnyway: "Start anyway",
  dontStart: "Don’t start",
  startHeldTitle: (code: string) => `${code} can’t start yet`,
  startHeld: (others: string | null) =>
    `Permit or lockout isn’t met. A person must meet it before work starts.${others ? ` Also not met: ${others}.` : ""}`,
  close: "Close",
  started: (code: string) => `${code} started.`,

  refused: {
    work_order_permit_not_met: (code: string) =>
      `${code} can’t start until Permit or lockout is met. Nothing was changed.`,
    work_order_readiness_not_applicable: (code: string) =>
      `That check no longer applies to ${code}. Nothing was changed.`,
    work_order_readiness_choice_status: (code: string) =>
      `Checks on ${code} can only be chosen before work starts. Nothing was changed.`,
    work_order_readiness_not_assigned: (code: string) =>
      `Only the people on ${code}, a team lead, planner or supervisor mark Permit or lockout. Nothing was changed.`,
  },
  noConnection: "No connection. Readiness changes need Hum.",
} as const;
