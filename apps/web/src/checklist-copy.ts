// Checklists in the work order sheet (#171; DESIGN "Checklists (#148)" and
// "Quiet Flow states (#171)"). Shared wording (the count line, the
// outside-limits line, the frozen line) comes from `@hum/session`.
import { t } from "@hum/i18n/web";

export const checklistCopy = {
  heading: t("web.checklist-copy.checklistCopy.heading"),
  empty: t("web.checklist-copy.checklistCopy.empty"),
  emptyRead: t("web.checklist-copy.checklistCopy.emptyRead"),
  required: t("web.checklist-copy.checklistCopy.required"),
  stepLabel: (n: number) =>
    t("web.checklist-copy.checklistCopy.stepLabel", { n }),
  noSection: t("web.checklist-copy.checklistCopy.noSection"),

  // Building (148-01–08).
  addStep: t("web.checklist-copy.checklistCopy.addStep"),
  editStep: (n: number) =>
    t("web.checklist-copy.checklistCopy.editStep", { n }),
  removeStep: (n: number) =>
    t("web.checklist-copy.checklistCopy.removeStep", { n }),
  section: t("web.checklist-copy.checklistCopy.section"),
  title: t("web.checklist-copy.checklistCopy.title"),
  titlePlaceholder: t("web.checklist-copy.checklistCopy.titlePlaceholder"),
  type: t("web.checklist-copy.checklistCopy.type"),
  requiredLabel: t("web.checklist-copy.checklistCopy.requiredLabel"),
  minimum: t("web.checklist-copy.checklistCopy.minimum"),
  maximum: t("web.checklist-copy.checklistCopy.maximum"),
  unit: t("web.checklist-copy.checklistCopy.unit"),
  unitPlaceholder: "mm/s",
  optional: t("web.checklist-copy.checklistCopy.optional"),
  optionalLabel: (label: string) =>
    t("web.checklist-copy.checklistCopy.optionalLabel", { label }),
  saveStep: t("web.checklist-copy.checklistCopy.saveStep"),
  saving: t("web.checklist-copy.checklistCopy.saving"),
  cancel: t("web.checklist-copy.checklistCopy.cancel"),
  needsConnection: t("web.checklist-copy.checklistCopy.needsConnection"),
  added: (n: number) => t("web.checklist-copy.checklistCopy.added", { n }),
  addedOutOfOrder: t("web.checklist-copy.checklistCopy.addedOutOfOrder"),
  saved: (n: number) => t("web.checklist-copy.checklistCopy.saved", { n }),
  removed: (n: number) => t("web.checklist-copy.checklistCopy.removed", { n }),

  // Field problems, beside the field (148-08).
  titleBlank: t("web.checklist-copy.checklistCopy.titleBlank"),
  titleLong: t("web.checklist-copy.checklistCopy.titleLong"),
  sectionLong: t("web.checklist-copy.checklistCopy.sectionLong"),
  unitLong: t("web.checklist-copy.checklistCopy.unitLong"),
  notNumber: t("web.checklist-copy.checklistCopy.notNumber"),
  outOfRange: t("web.checklist-copy.checklistCopy.outOfRange"),
  limitsReversed: t("web.checklist-copy.checklistCopy.limitsReversed"),

  // Templates (148-01, 30, 39).
  saveTemplate: t("web.checklist-copy.checklistCopy.saveTemplate"),
  templateName: t("web.checklist-copy.checklistCopy.templateName"),
  saveTemplateAction: t("web.checklist-copy.checklistCopy.saveTemplateAction"),
  templateSaved: (name: string) =>
    t("web.checklist-copy.checklistCopy.templateSaved", { name }),
  templateNameBlank: t("web.checklist-copy.checklistCopy.templateNameBlank"),
  templateNameLong: t("web.checklist-copy.checklistCopy.templateNameLong"),
  useTemplate: t("web.checklist-copy.checklistCopy.useTemplate"),
  template: t("web.checklist-copy.checklistCopy.template"),
  chooseTemplate: t("web.checklist-copy.checklistCopy.chooseTemplate"),
  templateOption: (name: string, steps: number) =>
    `${name} · ${steps === 1 ? t("web.checklist-copy.checklistCopy.templateOption") : t("web.checklist-copy.checklistCopy.templateOption.2", { steps })}`,
  applyTemplate: t("web.checklist-copy.checklistCopy.applyTemplate"),
  applied: (name: string, steps: number) =>
    t("web.checklist-copy.checklistCopy.applied.3", {
      value:
        steps === 1
          ? t("web.checklist-copy.checklistCopy.applied")
          : t("web.checklist-copy.checklistCopy.applied.2", { steps }),
      name,
    }),
  noTemplates: (site: string) =>
    t("web.checklist-copy.checklistCopy.noTemplates", { site }),
  loadingTemplates: t("web.checklist-copy.checklistCopy.loadingTemplates"),
  templatesFailed: t("web.checklist-copy.checklistCopy.templatesFailed"),
  applyHelp: t("web.checklist-copy.checklistCopy.applyHelp"),

  // The record (148-14–22; Quiet Flow states).
  pass: t("web.checklist-copy.checklistCopy.pass"),
  fail: t("web.checklist-copy.checklistCopy.fail"),
  withinLimits: t("web.checklist-copy.checklistCopy.withinLimits"),
  outsideLimits: t("web.checklist-copy.checklistCopy.outsideLimits"),
  noted: t("web.checklist-copy.checklistCopy.noted"),
  reading: t("web.checklist-copy.checklistCopy.reading"),
  saveResult: t("web.checklist-copy.checklistCopy.saveResult"),
  signOff: t("web.checklist-copy.checklistCopy.signOff"),
  signedOffToast: t("web.checklist-copy.checklistCopy.signedOffToast"),
  signOffHelp: t("web.checklist-copy.checklistCopy.signOffHelp"),
  readingInvalid: t("web.checklist-copy.checklistCopy.readingInvalid"),
  noteInvalid: t("web.checklist-copy.checklistCopy.noteInvalid"),
  raiseFollowUp: t("web.checklist-copy.checklistCopy.raiseFollowUp"),
  by: (name: string, at: string) => `${name} · ${at}`,
  followUpUploading: t("web.checklist-copy.checklistCopy.followUpUploading"),

  // Loading.
  loading: t("web.checklist-copy.checklistCopy.loading"),
  failed: t("web.checklist-copy.checklistCopy.failed"),
  loadFailedTitle: t("web.checklist-copy.checklistCopy.loadFailedTitle"),
  loadOfflineBody: t("web.checklist-copy.checklistCopy.loadOfflineBody"),

  // Close-out (DESIGN "Close-out and follow-up").
  blockTitle: (n: number) =>
    n === 1
      ? t("web.checklist-copy.checklistCopy.blockTitle")
      : t("web.checklist-copy.checklistCopy.blockTitle.2", { n }),
  blockBody: t("web.checklist-copy.checklistCopy.blockBody"),
  goToStep: (n: number) =>
    t("web.checklist-copy.checklistCopy.goToStep", { n }),

  refused: {
    checklist_signed_off: t(
      "web.checklist-copy.checklistCopy.refused.checklist_signed_off",
    ),
    checklist_signer_required: t(
      "web.checklist-copy.checklistCopy.refused.checklist_signer_required",
    ),
    checklist_incomplete: t(
      "web.checklist-copy.checklistCopy.refused.checklist_incomplete",
    ),
    checklist_result_invalid: t(
      "web.checklist-copy.checklistCopy.refused.checklist_result_invalid",
    ),
    checklist_step_removed: t(
      "web.checklist-copy.checklistCopy.refused.checklist_step_removed",
    ),
    checklist_frozen: t(
      "web.checklist-copy.checklistCopy.refused.checklist_frozen",
    ),
    checklist_order_changed: t(
      "web.checklist-copy.checklistCopy.refused.checklist_order_changed",
    ),
    checklist_empty: t(
      "web.checklist-copy.checklistCopy.refused.checklist_empty",
    ),
    checklist_step_invalid: t(
      "web.checklist-copy.checklistCopy.refused.checklist_step_invalid",
    ),
    checklist_template_retired: t(
      "web.checklist-copy.checklistCopy.refused.checklist_template_retired",
    ),
    checklist_template_name_taken: t(
      "web.checklist-copy.checklistCopy.refused.checklist_template_name_taken",
    ),
  },
} as const;
