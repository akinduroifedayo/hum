// Checklists in the work order sheet (#171; DESIGN "Checklists (#148)" and
// "Quiet Flow states (#171)"). Shared wording (the count line, the
// outside-limits line, the frozen line) comes from `@hum/session`.

export const checklistCopy = {
  heading: "Checklist",
  empty: "No steps yet. Add the first step, or start from a template.",
  emptyRead: "No checklist on this work order",
  required: "Required",
  stepLabel: (n: number) => `Step ${n}`,
  noSection: "Steps",

  // Building (148-01–08).
  addStep: "Add step",
  editStep: (n: number) => `Edit step ${n}`,
  removeStep: (n: number) => `Remove step ${n}`,
  section: "Section",
  title: "Step",
  titlePlaceholder: "What to check",
  type: "Type",
  requiredLabel: "Required before Complete",
  minimum: "Minimum",
  maximum: "Maximum",
  unit: "Unit",
  unitPlaceholder: "mm/s",
  optional: "optional",
  saveStep: "Save step",
  saving: "Saving…",
  cancel: "Cancel",
  needsConnection:
    "Needs a connection. What you typed stays here until you’re back online.",
  added: (n: number) => `Step ${n} added.`,
  addedOutOfOrder:
    "The step was saved at the end. Its position couldn’t be changed.",
  saved: (n: number) => `Step ${n} saved.`,
  removed: (n: number) => `Step ${n} removed.`,

  // Field problems, beside the field (148-08).
  titleBlank: "Say what to check.",
  titleLong: "Keep the step under 200 characters.",
  sectionLong: "Keep the section under 120 characters.",
  unitLong: "Keep the unit under 20 characters.",
  notNumber: "Enter a number, or leave it empty.",
  outOfRange: "That number is too large.",
  limitsReversed: "The maximum can’t be below the minimum.",

  // Templates (148-01, 30, 39).
  saveTemplate: "Save as template",
  templateName: "Template name",
  saveTemplateAction: "Save template",
  templateSaved: (name: string) => `Saved template “${name}”.`,
  templateNameBlank: "Name the template.",
  templateNameLong: "Keep the name under 120 characters.",
  useTemplate: "Use a template",
  template: "Template",
  chooseTemplate: "Choose a template…",
  templateOption: (name: string, steps: number) =>
    `${name} · ${steps === 1 ? "1 step" : `${steps} steps`}`,
  applyTemplate: "Add its steps",
  applied: (name: string, steps: number) =>
    `Added ${steps === 1 ? "1 step" : `${steps} steps`} from “${name}”.`,
  noTemplates: (site: string) =>
    `No templates at ${site} yet. Save one from a checklist.`,
  loadingTemplates: "Getting templates…",
  templatesFailed: "Couldn’t get the templates.",
  applyHelp:
    "Its steps go on the end. Later changes to the template leave this checklist as it is.",

  // The record (148-14–22; Quiet Flow states).
  pass: "Pass",
  fail: "Fail",
  withinLimits: "Within limits",
  outsideLimits: "Outside limits",
  noted: "Note",
  reading: "Reading",
  saveResult: "Record result",
  signOff: "Sign off",
  signedOffToast: "Checklist signed off.",
  signOffHelp:
    "Sign-off records your name and the time and closes the checklist to new results.",
  readingInvalid: "Enter a valid reading.",
  noteInvalid: "Enter a note of 2,000 characters or fewer.",
  raiseFollowUp: "Raise a follow-up",
  by: (name: string, at: string) => `${name} · ${at}`,
  followUpUploading: "Code given when it uploads",

  // Loading.
  loading: "Getting the checklist…",
  failed: "Couldn’t get the checklist.",
  offlineNever: "Connect to load the checklist.",
  tryAgain: "Try again",

  // Close-out (DESIGN "Close-out and follow-up").
  blockTitle: (n: number) =>
    n === 1
      ? "1 required step left on the checklist"
      : `${n} required steps left on the checklist`,
  blockBody: "Each required step needs a result before Complete.",
  goToStep: (n: number) => `Go to step ${n}`,

  refused: {
    checklist_signed_off: "This checklist has already been signed off.",
    checklist_signer_required:
      "The technician who completed the checklist must sign off.",
    checklist_incomplete:
      "Record a result for every required step before signing off.",
    checklist_result_invalid:
      "This result no longer fits the step. Check the checklist and try again.",
    checklist_step_removed: "This step was removed while you were looking.",
    checklist_frozen:
      "Results came in while you were editing, so existing steps stay as they are. You can still add steps.",
    checklist_order_changed:
      "The checklist changed while you were looking. Check it again.",
    checklist_empty: "Add a step before saving a template.",
    checklist_step_invalid: "A step couldn’t be read. Check the steps again.",
    checklist_template_retired: "That template is no longer offered.",
    checklist_template_name_taken:
      "A template at this site already has that name.",
  },
} as const;
