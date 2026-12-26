import { t } from "@hum/i18n/web";
import type { WebhookInstall, WebhookResult } from "@hum/session";
import { privateAddressWords } from "../../webhook-failure.ts";
import type { WebhookState } from "./api.ts";

/** Words for the webhook delivery log (DESIGN.md "Webhooks (#1459)"). */

const records: Record<string, () => string> = {
  work_order: () => t("web.webhookLog.record.work_order"),
  asset: () => t("web.webhookLog.record.asset"),
  document: () => t("web.webhookLog.record.document"),
  equipment_flag: () => t("web.webhookLog.record.equipment_flag"),
  request: () => t("web.webhookLog.record.request"),
  pm: () => t("web.webhookLog.record.pm"),
  part: () => t("web.webhookLog.record.part"),
  meter_reading: () => t("web.webhookLog.record.meter_reading"),
  location: () => t("web.webhookLog.record.location"),
  vendor: () => t("web.webhookLog.record.vendor"),
  purchase_request: () => t("web.webhookLog.record.purchase_request"),
  purchase_order: () => t("web.webhookLog.record.purchase_order"),
  report_run: () => t("web.webhookLog.record.report_run"),
  sync_conflict: () => t("web.webhookLog.record.sync_conflict"),
  agent: () => t("web.webhookLog.record.agent"),
  agent_proposal: () => t("web.webhookLog.record.agent_proposal"),
  agent_grant: () => t("web.webhookLog.record.agent_grant"),
  site: () => t("web.webhookLog.record.site"),
  home_default: () => t("web.webhookLog.record.home_default"),
  part_stock_alert: () => t("web.webhookLog.record.part_stock_alert"),
  part_transfer_site: () => t("web.webhookLog.record.part_transfer_site"),
};

const skips: Record<string, () => string> = {
  paused: () => t("web.webhookLog.skipped.paused"),
  workspace: () => t("web.webhookLog.skipped.workspace"),
  off: () => t("web.webhookLog.skipped.off"),
  removed: () => t("web.webhookLog.skipped.removed"),
  no_access: () => t("web.webhookLog.skipped.no_access"),
  unsubscribed: () => t("web.webhookLog.skipped.unsubscribed"),
  changed: () => t("web.webhookLog.skipped.changed"),
  no_secret: () => t("web.webhookLog.skipped.secret"),
  secret_unavailable: () => t("web.webhookLog.skipped.secret"),
};

/** The words the address gets when it is refused on save. */
const refusals: Record<string, () => string> = {
  invalid_address: () => t("web.webhooks.address.invalid"),
  https_required: () => t("web.webhooks.address.https"),
  expired: () => t("web.webhooks.certificate.expired"),
  not_yet_valid: () => t("web.webhooks.certificate.early"),
  wrong_name: () => t("web.webhooks.certificate.wrongName"),
  untrusted: () => t("web.webhooks.certificate.untrusted"),
  cloud_internal: () => t("web.webhooks.address.cloudInternal"),
  unexpected_address: () => t("web.webhooks.address.special"),
  not_found: () => t("web.webhooks.address.notFound"),
  too_large: () => t("web.webhookLog.refusal.too_large"),
};

export const webhookLogCopy = {
  title: () => t("web.webhookLog.title"),
  settings: () => t("web.webhookLog.settings"),
  webhooks: () => t("web.webhookLog.webhooks"),
  subtitle: (site: string) => t("web.webhookLog.subtitle", { site }),
  ledgerLabel: (site: string) => t("web.webhookLog.ledgerLabel", { site }),
  columns: {
    choose: () => t("web.webhookLog.column.choose"),
    webhook: () => t("web.webhookLog.column.webhook"),
    result: () => t("web.webhookLog.column.result"),
    nextTry: () => t("web.webhookLog.column.nextTry"),
  },
  chooseRow: (row: string) => t("web.webhookLog.chooseRow", { row }),
  chooseAll: () => t("web.webhookLog.chooseAll"),
  row: (webhook: string, event: string, time: string) =>
    t("web.webhookLog.row", { webhook, event, time }),
  entryLine: (time: string, webhook: string, event: string) =>
    t("web.webhookLog.entryLine", { time, webhook, event }),
  removedWebhook: (name: string) =>
    t("web.webhookLog.removedWebhook", { name }),
  testEvent: () => t("web.webhookLog.event.test"),
  unknownEvent: () => t("web.webhookLog.event.unknown"),
  record: (table: string) => records[table]?.() ?? null,
  openRecord: (record: string) => t("web.webhookLog.openRecord", { record }),
  result: {
    accepted: () => t("web.webhookLog.result.accepted"),
    retry: () => t("web.webhookLog.result.retry"),
    failed: () => t("web.webhookLog.result.failed"),
    skipped: () => t("web.webhookLog.result.skipped"),
  } satisfies Record<WebhookResult, () => string>,
  waiting: () => t("web.webhookLog.result.waiting"),
  answered: (status: number) =>
    t("web.webhookLog.answered", { status: String(status) }),
  noAnswer: () => t("web.webhookLog.noAnswer"),
  tried: (count: number) => t("web.webhookLog.triedTimes", { count }),
  skipped: (why: string | null) =>
    skips[why ?? ""]?.() ?? t("web.webhookLog.skipped.other"),
  refusal: (why: string | null, install: WebhookInstall) =>
    why === "private_address"
      ? privateAddressWords[install]()
      : (refusals[why ?? ""]?.() ?? t("web.webhookLog.refusal.other")),
  allResults: () => t("web.webhookLog.filter.allResults"),
  since: (time: string) => t("web.webhookLog.filter.since", { time }),
  anyTime: () => t("web.webhookLog.filter.anyTime"),
  allWebhooks: () => t("web.webhookLog.filter.allWebhooks"),
  emptyTitle: () => t("web.webhookLog.emptyTitle"),
  emptyBody: (site: string) => t("web.webhookLog.emptyBody", { site }),
  noMatches: () => t("web.webhookLog.noMatches"),
  failedTitle: () => t("web.webhookLog.failedTitle"),
  loading: () => t("web.webhookLog.loading"),
  offline: (time: string) => t("web.webhookLog.offline", { time }),
  olderRemoved: () => t("web.webhookLog.olderRemoved"),
  refusedTitle: (site: string) => t("web.webhookLog.refusedTitle", { site }),
  chosen: (count: number) => t("web.webhookLog.chosen", { count }),
  clearChosen: () => t("web.webhookLog.clearChosen"),
  sendAgain: () => t("web.webhookLog.sendAgain"),
  sendCount: (count: number) => t("web.webhookLog.sendCount", { count }),
  sending: () => t("web.webhookLog.sending"),
  confirmTitle: (count: number) => t("web.webhookLog.confirmTitle", { count }),
  confirmBody: () => t("web.webhookLog.confirmBody"),
  cancel: () => t("web.webhookLog.cancel"),
  wait: {
    offline: () => t("web.webhookLog.wait.offline"),
    readOnly: () => t("web.webhookLog.wait.readOnly"),
    off: (name: string, why: NonNullable<WebhookState["off"]>) =>
      why === "paused"
        ? t("web.webhookLog.wait.paused", { name })
        : why === "failures"
          ? t("web.webhookLog.wait.failures", { name })
          : t("web.webhookLog.wait.restore", { name }),
    tooMany: (max: number) => t("web.webhookLog.wait.tooMany", { max }),
    unsettled: () => t("web.webhookLog.wait.unsettled"),
  },
  sent: (count: number) => t("web.webhookLog.sent", { count }),
  alreadySent: (count: number) => t("web.webhookLog.alreadySent", { count }),
  sentAccepted: (count: number) => t("web.webhookLog.sentAccepted", { count }),
  sentNotAccepted: (count: number) =>
    t("web.webhookLog.sentNotAccepted", { count }),
  sentUnread: (count: number) => t("web.webhookLog.sentUnread", { count }),
  notSent: (count: number) => t("web.webhookLog.notSentNow", { count }),
  unreached: (count: number) => t("web.webhookLog.unreached", { count }),
  noReply: (count: number) => t("web.webhookLog.noReply", { count }),
  unfinished: (count: number) => t("web.webhookLog.unfinished", { count }),
  checkAgain: () => t("web.webhookLog.checkAgain"),
  checked: () => t("web.webhookLog.checked"),
  refused: {
    gone: () => t("web.webhookLog.refused.gone"),
    off: () => t("web.webhookLog.refused.off"),
    readOnly: () => t("web.webhookLog.refused.readOnly"),
    unavailable: () => t("web.webhookLog.refused.unavailable"),
    other: () => t("web.webhookLog.refused.other"),
  },
  dismiss: () => t("web.webhookLog.dismiss"),
  involved: () => t("web.webhookLog.involved"),
  happened: (happened: string, reached: string) =>
    t("web.webhookLog.happened", { happened, reached }),
  deliveryId: () => t("web.webhookLog.deliveryId"),
  copyId: () => t("web.webhookLog.copyId"),
  tries: () => t("web.webhookLog.tries"),
  noTries: () => t("web.webhookLog.noTries"),
  tryAt: (time: string) => t("web.webhookLog.try", { time }),
  tryBy: (name: string, time: string) =>
    t("web.webhookLog.tryBy", { name, time }),
  tryByHand: (time: string) => t("web.webhookLog.tryByHand", { time }),
  nextTry: (time: string) => t("web.webhookLog.nextTry", { time }),
  detailGone: () => t("web.webhookLog.detailGone"),
  detailFailed: () => t("web.webhookLog.detailFailed"),
  detailLoading: () => t("web.webhookLog.detailLoading"),
};
