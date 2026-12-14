import { t } from "@hum/i18n/mobile";

/** The phone's own words around Hum's PM draft; the shared ones are `pmDraftReviewCopy`. */
export const draftsCopy = {
  actionName: (action: string, label: string) =>
    t("mobile.pm-drafts.copy.actionName", { action, label }),
  save: t("mobile.pm-drafts.copy.save"),
  unreachable: t("mobile.pm-drafts.copy.unreachable"),
  invalid: t("mobile.pm-drafts.copy.invalid"),
  notAllowed: t("mobile.pm-drafts.copy.notAllowed"),
  documentsFailed: t("mobile.pm-drafts.copy.documentsFailed"),
  readOnly: t("mobile.pm-drafts.copy.readOnly"),
  noPageText: t("mobile.pm-drafts.copy.noPageText"),
  loadingDocuments: t("mobile.pm-drafts.copy.loadingDocuments"),
  loadingDocument: t("mobile.pm-drafts.copy.loadingDocument"),
  marked: (quote: string) => t("mobile.pm-drafts.copy.marked", { quote }),
  savedTitle: t("mobile.pm-drafts.copy.savedTitle"),
};
