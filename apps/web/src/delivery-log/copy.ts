import { t } from "@hum/i18n/web";

/** Words for the Admin delivery log (DESIGN.md "Delivery log (Notifications rule 11)"). */
export const deliveryLogCopy = {
  title: () => t("web.deliveryLog.title"),
  manage: () => t("web.deliveryLog.manage"),
  notifications: () => t("web.deliveryLog.notifications"),
  breadcrumb: () => t("web.deliveryLog.breadcrumb"),
  back: () => t("web.deliveryLog.back"),
  entries: (count: number) =>
    t("web.deliveryLog.entries", {
      count,
      shown: count.toLocaleString("en-US"),
    }),
  matches: (count: number) =>
    t("web.deliveryLog.matches", {
      count,
      shown: count.toLocaleString("en-US"),
    }),
  refresh: () => t("web.deliveryLog.refresh"),
  subtitle: (site: string) => t("web.deliveryLog.subtitle", { site }),
  ledgerLabel: (site: string) => t("web.deliveryLog.ledgerLabel", { site }),
  filters: () => t("web.deliveryLog.filters"),
  columns: {
    when: () => t("web.deliveryLog.column.when"),
    channel: () => t("web.deliveryLog.column.channel"),
    event: () => t("web.deliveryLog.column.event"),
    recipient: () => t("web.deliveryLog.column.recipient"),
    record: () => t("web.deliveryLog.column.record"),
    outcome: () => t("web.deliveryLog.column.outcome"),
  },
  outcomeTip: () => t("web.deliveryLog.outcomeTip"),
  push: () => t("web.deliveryLog.channel.push"),
  email: () => t("web.deliveryLog.channel.email"),
  invite: () => t("web.deliveryLog.event.invite"),
  passwordReset: () => t("web.deliveryLog.event.passwordReset"),
  scheduledReport: () => t("web.deliveryLog.event.scheduledReport"),
  fullExport: () => t("web.deliveryLog.event.fullExport"),
  requesterUpdate: () => t("web.deliveryLog.event.requesterUpdate"),
  outsideHum: () => t("web.deliveryLog.outsideHum"),
  request: () => t("web.deliveryLog.request"),
  reportSchedule: (report: string, schedule: string) =>
    t("web.deliveryLog.reportSchedule", { report, schedule }),
  noRecord: () => t("web.deliveryLog.noRecord"),
  noEvent: () => t("web.deliveryLog.noEvent"),
  dayToday: (day: string) => t("web.deliveryLog.dayToday", { day }),
  stackedLine: (time: string, channel: string, event: string) =>
    t("web.deliveryLog.stackedLine", { time, channel, event }),
  outcome: {
    sent: () => t("web.deliveryLog.outcome.sent"),
    delivered: () => t("web.deliveryLog.outcome.delivered"),
    failed: () => t("web.deliveryLog.outcome.failed"),
    not_sent: () => t("web.deliveryLog.outcome.notSent"),
  },
  mailOff: () => t("web.deliveryLog.detail.mailOff"),
  noSealedKey: () => t("web.deliveryLog.detail.noSealedKey"),
  push_failure: {
    relay_unreachable: () => t("web.deliveryLog.detail.relayUnreachable"),
    relay_rate_limited: () => t("web.deliveryLog.detail.relayRateLimited"),
    invalid_device: () => t("web.deliveryLog.detail.invalidDevice"),
  },
  reasonHint: (reason: string, hint: string) =>
    t("web.deliveryLog.detail.reasonHint", { reason, hint }),
  mail: {
    connect: (server: string | null) =>
      server
        ? t("web.deliveryLog.mail.connect", { server })
        : t("web.deliveryLog.mail.connectNoServer"),
    connectHint: () => t("web.deliveryLog.mail.connectHint"),
    timeout: () => t("web.deliveryLog.mail.timeout"),
    timeoutHint: () => t("web.deliveryLog.mail.timeoutHint"),
    auth: (code: string | null) =>
      code
        ? t("web.deliveryLog.mail.auth", { code })
        : t("web.deliveryLog.mail.authNoCode"),
    authHint: () => t("web.deliveryLog.mail.authHint"),
    starttls: (server: string | null) =>
      server
        ? t("web.deliveryLog.mail.starttls", { server })
        : t("web.deliveryLog.mail.starttlsNoServer"),
    starttlsHint: () => t("web.deliveryLog.mail.starttlsHint"),
    tls: (server: string | null) =>
      server
        ? t("web.deliveryLog.mail.tls", { server })
        : t("web.deliveryLog.mail.tlsNoServer"),
    tlsHint: () => t("web.deliveryLog.mail.tlsHint"),
    certificate: () => t("web.deliveryLog.mail.certificate"),
    certificateHint: () => t("web.deliveryLog.mail.certificateHint"),
    sender: (code: string | null) =>
      code
        ? t("web.deliveryLog.mail.sender", { code })
        : t("web.deliveryLog.mail.senderNoCode"),
    senderHint: () => t("web.deliveryLog.mail.senderHint"),
    refused: (code: string) => t("web.deliveryLog.mail.refused", { code }),
    interrupted: () => t("web.deliveryLog.mail.interrupted"),
    interruptedHint: () => t("web.deliveryLog.mail.interruptedHint"),
    interruptedRestored: () => t("web.deliveryLog.mail.interruptedRestored"),
    unknown: () => t("web.deliveryLog.mail.unknown"),
    settingsHint: () => t("web.deliveryLog.mail.settingsHint"),
  },
  tried: (count: number) => t("web.deliveryLog.tried", { count }),
  sealed: () => t("web.deliveryLog.sealed"),
  filter: {
    outcome: () => t("web.deliveryLog.filter.outcome"),
    channel: () => t("web.deliveryLog.filter.channel"),
    person: () => t("web.deliveryLog.filter.person"),
    report: () => t("web.deliveryLog.filter.report"),
    schedule: () => t("web.deliveryLog.filter.schedule"),
    allReports: () => t("web.deliveryLog.filter.allReports"),
    allSchedules: () => t("web.deliveryLog.filter.allSchedules"),
    unavailable: () => t("web.deliveryLog.filter.unavailable"),
    chip: (label: string, value: string) =>
      t("web.deliveryLog.filter.chip", { label, value }),
    all: () => t("web.deliveryLog.filter.all"),
    anyone: () => t("web.deliveryLog.filter.anyone"),
    allOutcomes: () => t("web.deliveryLog.filter.allOutcomes"),
    search: () => t("web.deliveryLog.filter.search"),
    searching: () => t("web.deliveryLog.filter.searching"),
    noPeople: () => t("web.deliveryLog.filter.noPeople"),
    searchFailed: () => t("web.deliveryLog.filter.searchFailed"),
    clear: (label: string) => t("web.deliveryLog.filter.clear", { label }),
    more: (count: number) => t("web.deliveryLog.filter.more", { count }),
    fewer: () => t("web.deliveryLog.filter.fewer"),
  },
  clearFilters: () => t("web.deliveryLog.clearFilters"),
  showing: (shown: number, total: number) =>
    t("web.deliveryLog.showing", {
      shown: shown.toLocaleString("en-US"),
      total: total.toLocaleString("en-US"),
    }),
  loadOlder: () => t("web.deliveryLog.loadOlder"),
  loadingOlder: () => t("web.deliveryLog.loadingOlder"),
  olderRemoved: () => t("web.deliveryLog.olderRemoved"),
  olderFailed: () => t("web.deliveryLog.olderFailed"),
  tryAgain: () => t("web.deliveryLog.tryAgain"),
  emptyTitle: () => t("web.deliveryLog.emptyTitle"),
  emptyBody: (site: string) => t("web.deliveryLog.emptyBody", { site }),
  noMatches: () => t("web.deliveryLog.noMatches"),
  failedTitle: () => t("web.deliveryLog.failedTitle"),
  failedBody: () => t("web.deliveryLog.failedBody"),
  offline: (time: string) => t("web.deliveryLog.offline", { time }),
  offlineNothing: () => t("web.deliveryLog.offlineNothing"),
  loading: () => t("web.deliveryLog.loading"),
};
