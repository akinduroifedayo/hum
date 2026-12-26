import { t } from "@hum/i18n/web";
import {
  siteClock,
  siteDay,
  type WebhookAddressRefusal,
  type WebhookInstall,
  type WebhookSetupError,
} from "@hum/session";
import type { Failure } from "./api-call.ts";
import {
  clockOrDay,
  oldSecretText,
  type SiteTime,
  type WebhookField,
} from "./webhooks-model.ts";

export type WebhookFailure = Failure<WebhookSetupError>;

/**
 * Whether the server may have done it all the same: its answer was lost on
 * the way, or came back broken.
 */
export function mayBeDone(failure: WebhookFailure): boolean {
  return (
    failure.error === "no_connection" ||
    (failure.error === "server_error" &&
      (failure.status < 400 || failure.status === 408 || failure.status >= 500))
  );
}

type Invalid = Extract<WebhookSetupError, { error: "invalid" }>;
type Certificate = Extract<WebhookSetupError, { reason: "certificate" }>;

const invalidWords: Record<
  Invalid["field"],
  Record<Exclude<Invalid["problem"], "requester_no_sign_in">, () => string>
> = {
  name: {
    blank: () => t("web.webhooks.error.noName"),
    too_long: () => t("web.webhooks.error.longName"),
    unknown: () => t("web.webhooks.error.longName"),
  },
  address: {
    blank: () => t("web.webhooks.error.noAddress"),
    too_long: () => t("web.webhooks.address.invalid"),
    unknown: () => t("web.webhooks.address.invalid"),
  },
  events: {
    blank: () => t("web.webhooks.error.unknownEvent"),
    too_long: () => t("web.webhooks.error.unknownEvent"),
    unknown: () => t("web.webhooks.error.unknownEvent"),
  },
  role: {
    blank: () => t("web.webhooks.error.noRole"),
    too_long: () => t("web.webhooks.error.noRole"),
    unknown: () => t("web.webhooks.error.noRole"),
  },
};

/** For an address inside a private network: what this install could do about it. */
export const privateAddressWords: Record<WebhookInstall, () => string> = {
  self_host: () => t("web.webhooks.address.private"),
  cloud: () => t("web.webhooks.address.privateOnCloud"),
  unstated: () => t("web.webhooks.address.privateUnstated"),
};

const addressWords: Record<
  WebhookAddressRefusal,
  (install: WebhookInstall) => string
> = {
  invalid_address: () => t("web.webhooks.address.invalid"),
  https_required: () => t("web.webhooks.address.https"),
  cloud_internal: () => t("web.webhooks.address.cloudInternal"),
  private_address: (install) => privateAddressWords[install](),
  unexpected_address: () => t("web.webhooks.address.special"),
  not_found: () => t("web.webhooks.address.notFound"),
};

const certificateWords: Record<Certificate["problem"], () => string> = {
  expired: () => t("web.webhooks.certificate.expired"),
  not_yet_valid: () => t("web.webhooks.certificate.early"),
  wrong_name: () => t("web.webhooks.certificate.wrongName"),
  untrusted: () => t("web.webhooks.certificate.untrusted"),
};

function certificateText(
  { problem, expired_at }: Certificate,
  timeZone: string,
): string {
  if (problem !== "expired" || !expired_at) return certificateWords[problem]();
  const day = siteDay(expired_at, timeZone, new Date(0));
  return day.kind === "date"
    ? t("web.webhooks.certificate.expiredOn", { day: day.text })
    : certificateWords.expired();
}

/**
 * What went wrong and what to do next, and the field it goes under, if any.
 * It never repeats the address.
 */
export function failureWords(
  failure: WebhookFailure,
  {
    site,
    install,
    ...at
  }: SiteTime & {
    site: string;
    install: WebhookInstall;
  },
): { field: WebhookField | null; text: string } {
  const general = (text: string) => ({ field: null, text });
  switch (failure.error) {
    case "no_connection":
      return general(t("web.webhooks.failure.noAnswer"));
    case "server_error":
      return general(
        mayBeDone(failure)
          ? t("web.webhooks.failure.noAnswer")
          : t("web.webhooks.failure.unknown"),
      );
    case "role_refused":
      return general(t("web.webhooks.onlyAdmin", { site }));
    case "not_found":
      return general(t("web.webhooks.failure.removed"));
    case "bad_request":
      return general(t("web.webhooks.failure.badRequest"));
    case "intent_conflict":
      return general(t("web.webhooks.failure.changedSince"));
    case "settings_changed":
      return general(t("web.webhooks.failure.settingChanged"));
    case "account_unavailable":
      return {
        field: "runsAs",
        text: t("web.webhooks.failure.accountUnavailable"),
      };
    case "webhook_secret_unavailable":
      return general(t("web.webhooks.failure.noSecretKey"));
    case "address_no_answer":
      return { field: "address", text: t("web.webhooks.address.noAnswer") };
    case "webhook_on":
      return general(t("web.webhooks.failure.alreadyOn"));
    case "webhook_off":
      return general(t("web.webhooks.failure.off"));
    case "workspace_read_only":
      return general(t("web.webhookLog.refused.readOnly"));
    case "delivery_unavailable":
      return general(t("web.webhookLog.refused.unavailable"));
    case "cloud_install":
      return general(t("web.webhooks.failure.cloud"));
    case "install_unstated":
      return general(t("web.webhooks.failure.unknown"));
    case "invalid":
      return {
        field: failure.field,
        text:
          failure.problem === "requester_no_sign_in"
            ? t("web.webhooks.error.requesterRole")
            : invalidWords[failure.field][failure.problem](),
      };
    case "address_refused":
      return {
        field: "address",
        text:
          failure.reason === "certificate"
            ? certificateText(failure, at.timeZone)
            : addressWords[failure.reason](install),
      };
    case "changed": {
      const time = clockOrDay(failure.at, at);
      return general(
        failure.by_name === null
          ? t("web.webhooks.failure.changedBySomeone", { time })
          : t("web.webhooks.failure.changedBy", {
              name: failure.by_name,
              time,
            }),
      );
    }
    case "rotation_waits":
      return general(oldSecretText(failure.until, at.timeZone));
    case "webhooks_need_private":
      return general(needPrivateText(failure.webhooks));
  }
}

export function needPrivateText(webhooks: readonly { name: string }[]): string {
  return t("web.webhooks.private.willFail", {
    count: webhooks.length,
    names: new Intl.ListFormat("en").format(webhooks.map(({ name }) => name)),
  });
}

/** `14:05` a day from now, for the dialog that issues a new secret. */
export function dayFromNow({ timeZone, now }: SiteTime): string {
  return siteClock(new Date(now.getTime() + 24 * 60 * 60 * 1000), timeZone);
}
