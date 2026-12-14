import { t } from "@hum/i18n/mobile";

/** The words a route's list rows and page add to the PM screens (#522). */
export const routeCopy = {
  group: t("mobile.routes.group"),
  kind: t("mobile.routes.kind"),
  kinds: {
    all: t("mobile.routes.kinds.all"),
    assets: t("mobile.routes.kinds.assets"),
    routes: t("mobile.routes.kinds.routes"),
  },
  assetPmCount: (count: number) => t("mobile.routes.assetPmCount", { count }),
  routeCount: (count: number) => t("mobile.routes.routeCount", { count }),
  alsoOn: (count: number) => t("mobile.routes.alsoOn", { count }),
  search: t("mobile.routes.search"),
  noMatchesBody: t("mobile.routes.noMatchesBody"),
  emptyTitle: t("mobile.routes.emptyTitle"),
  emptyBody: t("mobile.routes.emptyBody"),
  checkpointCount: (count: number) =>
    t("mobile.routes.checkpointCount", { count }),
  line: (location: string, checkpoints: string, interval: string) =>
    t("mobile.routes.line", { location, checkpoints, interval }),
  pageLine: (location: string, interval: string) =>
    t("mobile.routes.pageLine", { location, interval }),
  locationUnknown: t("mobile.routes.locationUnknown"),
  nextDueOn: (date: string) => t("mobile.routes.nextDueOn", { date }),
  noNextDue: t("mobile.routes.noNextDue"),
  orderOpen: (code: string) => t("mobile.routes.orderOpen", { code }),
  orderOpenDue: (order: string, date: string) =>
    t("mobile.routes.orderOpenDue", { order, date }),
  orderOpenNoCode: t("mobile.routes.orderOpenNoCode"),
  orderDue: (date: string) => t("mobile.routes.orderDue", { date }),
  endedNote: t("mobile.routes.endedNote"),
  assigned: t("mobile.routes.assigned"),
  noOutcome: t("mobile.routes.noOutcome"),
  inDays: (count: number) => t("mobile.routes.inDays", { count }),
  today: t("mobile.routes.today"),
  daysAgo: (count: number) => t("mobile.routes.daysAgo", { count }),
  everyWeekday: (weekday: string) =>
    t("mobile.routes.everyWeekday", { weekday }),
  resumes: t("mobile.routes.resumes"),
  nextDue: t("mobile.routes.nextDue"),
  openOrder: t("mobile.routes.openOrder"),
  noOrder: t("mobile.routes.noOrder"),
  wasCancelled: (code: string) => t("mobile.routes.wasCancelled", { code }),
  doneOf: (done: number, total: number) =>
    t("mobile.routes.doneOf", { done, total }),
  lastOutcome: t("mobile.routes.lastOutcome"),
  checkpoints: t("mobile.routes.checkpoints"),
  steps: (count: number) => t("mobile.routes.steps", { count }),
  readings: (count: number) => t("mobile.routes.readings", { count }),
  noWork: t("mobile.routes.noWork"),
  leftOut: t("mobile.routes.leftOut"),
  retired: (asset: string) => t("mobile.routes.retired", { asset }),
  unnamedAsset: t("mobile.routes.unnamedAsset"),
  history: t("mobile.routes.history"),
  noHistory: t("mobile.routes.noHistory"),
  noHistoryBody: t("mobile.routes.noHistoryBody"),
  showAllCycles: (count: number) => t("mobile.routes.showAllCycles", { count }),
  noWorkOrder: t("mobile.routes.noWorkOrder"),
  skipCycle: t("mobile.routes.skipCycle"),
  activity: t("mobile.routes.activity"),
};
