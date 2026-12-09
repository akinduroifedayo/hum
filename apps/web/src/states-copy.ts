// The words the shared state blocks in shell/States.tsx show (DESIGN.md Empty,
// Loading, Error and Offline).
import { t } from "@hum/i18n/web";

export const statesCopy = {
  loadFailed: t("web.states.loadFailed"),
  tryAgain: t("web.states.tryAgain"),
  noConnection: t("web.states.noConnection"),
  serverBody: t("web.states.serverBody"),
  connectWorkOrders: t("web.states.connectWorkOrders"),
  connectGuestWork: t("web.states.connectGuestWork"),
};
