// Every word the web notification inbox shows (#413, DESIGN.md "Notifications (#409)").
import { t } from "@hum/i18n/web";

export const notificationsCopy = {
  title: t("web.notifications.title"),
  bellLabel: (unread: string) => t("web.notifications.bellLabel", { unread }),
  close: t("web.notifications.close"),
  markAllRead: t("web.notifications.markAllRead"),
  filterLabel: t("web.notifications.filterLabel"),
  filters: {
    all: t("web.notifications.filter.all"),
    unread: t("web.notifications.filter.unread"),
    mentions: t("web.notifications.filter.mentions"),
  },
  unreadCount: (unread: string) =>
    t("web.notifications.filter.unreadCount", { unread }),
  waiting: t("web.notifications.waiting"),
  requests: t("web.notifications.requests"),
  waitingSub: (count: number, age: string) =>
    t("web.notifications.waitingSub", { count, age }),
  needReview: (count: number) => t("web.notifications.needReview", { count }),
  nothingToReview: t("web.notifications.nothingToReview"),
  today: t("web.notifications.today"),
  earlier: t("web.notifications.earlier"),
  yesterday: t("web.notifications.yesterday"),
  upgradeOrders: (count: number) =>
    t("web.notifications.upgradeOrders", { count }),
  moreOrders: t("web.notifications.moreOrders"),
  ordersFailed: t("web.notifications.ordersFailed"),
  updates: (count: number) => t("web.notifications.updates", { count }),
  /** `program` is the badge and name, which the row draws in its place. */
  programMentioned: (program: string, code: string) =>
    t("web.notifications.programMentioned", { program, code }),
  who: (name: string, role: string) =>
    t("web.notifications.who", { name, role }),
  /** Who, on a row Hum itself sent: due or overdue work (#748 ruling). */
  hum: t("web.notifications.hum"),
  unread: t("web.notifications.unread"),
  everyDevice: t("web.notifications.everyDevice"),
  openFullList: t("web.notifications.openFullList"),
  back: t("web.notifications.back"),
  emptyMentions: t("web.notifications.emptyMentions"),
  noUnread: t("web.notifications.noUnread"),
  showAll: t("web.notifications.showAll"),
  emptyTitle: t("web.notifications.emptyTitle"),
  emptyBody: t("web.notifications.emptyBody"),
  emptyWaiting: t("web.notifications.emptyWaiting"),
  loading: t("web.notifications.loading"),
  loadFailedTitle: t("web.notifications.loadFailedTitle"),
  loadFailedBody: t("web.notifications.loadFailedBody"),
  loadOfflineBody: t("web.notifications.loadOfflineBody"),
  loadOlder: t("web.notifications.loadOlder"),
  loadingOlder: t("web.notifications.loadingOlder"),
  olderFailed: t("web.notifications.olderFailed"),
};
