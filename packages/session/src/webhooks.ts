import type { NotificationKind } from "./notifications.ts";
import type { Role } from "./roles.ts";

/**
 * What the webhook routes take and answer (#1490; Webhook rules 1, 2, 4 and 7
 * to 9), shared by the server and the web app. Times are ISO 8601.
 */

/** What a site lets webhooks reach inside its own network, on self-host. */
export type PrivateAddresses = "refused" | "https" | "http";

export interface WebhookSettings {
  name: string;
  address: string;
  /** Kinds from the one event list. None is allowed. */
  events: readonly string[];
  /** One of `accounts`, or an account of its own with this role. */
  account: { id: string } | { role: string };
}

/**
 * Made by the client once for each change, and sent again when it retries.
 * A removal carries it as `?intent=`.
 */
export interface WebhookIntent {
  intent: string;
}
/** For a new webhook the intent is its id. */
export type WebhookCreate = WebhookSettings & WebhookIntent;
export type WebhookEdit = WebhookSettings &
  WebhookIntent & {
    /** The version the Admin was changing. */
    version: number;
  };
export interface PrivateAddressesChange extends WebhookIntent {
  private_addresses: PrivateAddresses;
  /** The version read with the setting; 0 when it was never set. */
  version: number;
  /** The webhooks the Admin was told will fail, by id. */
  confirmed?: readonly string[];
}

export interface WebhookAccount {
  id: string;
  name: string;
  /** At this site. Empty when it has no access here, so nothing is sent. */
  roles: Role[];
}

export interface WebhookView {
  id: string;
  version: number;
  name: string;
  /** Null only after a restore, which can't bring it back. */
  address: string | null;
  events: NotificationKind[];
  /** `dedicated`: made for this webhook, and its role is changed here. */
  account: WebhookAccount & { dedicated: boolean };
  off: {
    reason: "restore" | "paused" | "failures";
    since: string;
    /** Who paused it. */
    by_name?: string | null;
    /** The delivery that switched it off, while the log still has it. */
    failed?: { tries: number; first_at: string; last: WebhookAnswer };
  } | null;
  last_accepted_at?: string | null;
  /** Deliveries the log has as `retry`, once one of them has had an answer. */
  retrying?: { count: number; last: WebhookAnswer };
  /** Skipped since it went off, as the log lists for `skipped_since_off`. */
  skipped_count?: number;
  /** The site's automation rules that call it, in the order they run, on or not. */
  called_by: { id: string; name: string }[];
  /** The log's `failed` and `skipped`, which can be sent by hand while it is on. */
  resendable_count: number;
  secret_issued_at: string | null;
  /** The secret it replaced, while that still works. A new one waits until then. */
  old_secret_works_until: string | null;
  updated_at: string;
  updated_by_name: string | null;
}

export interface WebhookList {
  webhooks: WebhookView[];
}
export interface WebhookDetail {
  webhook: WebhookView;
}
export interface WebhookAccounts {
  accounts: WebhookAccount[];
}

export interface WebhookSaved {
  webhook: WebhookView;
  /** The intent was applied before, and nothing was done now. */
  replayed: boolean;
}

/** The answer to a create, a new secret and a switch-on. */
export interface WebhookSecretIssued extends WebhookSaved {
  /**
   * The new signing secret, only in the first answer to the intent that made
   * it. Null means it was made and is never shown again: if it didn't arrive,
   * a new one can be asked for now, or from `webhook.old_secret_works_until`.
   */
  secret: string | null;
}

export interface WebhookRemoved {
  replayed: boolean;
}

export interface PrivateAddressesView {
  private_addresses: PrivateAddresses;
  version: number;
}
/** What the operator's file says the install is, or that it doesn't say. */
export type WebhookInstall = "self_host" | "cloud" | "unstated";

/** Only a stated self-host has the setting. */
export type PrivateAddressesAnswer =
  | { setting: PrivateAddressesView }
  | { setting: null; install: Exclude<WebhookInstall, "self_host"> };
export interface PrivateAddressesSaved {
  setting: PrivateAddressesView;
  replayed: boolean;
}

export type WebhookAddressRefusal =
  | "invalid_address"
  | "https_required"
  | "cloud_internal"
  | "private_address"
  /** Kept for a special use, or public and private at once. */
  | "unexpected_address"
  | "not_found";

export type WebhookSetupError =
  | {
      error:
        | "not_found"
        | "role_refused"
        | "bad_request"
        /** The intent already did something else, or what it did has changed since. */
        | "intent_conflict"
        /** The site's private setting changed since it was read. */
        | "settings_changed"
        /** It ended, has no role here, acts for a person or isn't one to choose. */
        | "account_unavailable"
        /** No key on this server, or not the one the secret was sealed with. */
        | "webhook_secret_unavailable"
        /** The address couldn't be checked this time. Try again. */
        | "address_no_answer"
        | "webhook_on"
        | "webhook_off"
        | "workspace_read_only"
        | "delivery_unavailable"
        /** Hum Cloud never sends to private addresses. */
        | "cloud_install"
        /** Nor does an install whose operator hasn't said which it is. */
        | "install_unstated";
    }
  | {
      error: "invalid";
      field: "name" | "address" | "events" | "role";
      problem: "blank" | "too_long" | "unknown" | "requester_no_sign_in";
    }
  | { error: "address_refused"; reason: WebhookAddressRefusal }
  | {
      error: "address_refused";
      reason: "certificate";
      problem: "expired" | "not_yet_valid" | "wrong_name" | "untrusted";
      /** With `expired`, unless Hum can't tell or it is the issuer's that expired. */
      expired_at?: string;
    }
  /** Someone else changed the webhook since it was read. */
  | { error: "changed"; by_name: string | null; at: string }
  /** The secret before this one still works, so a second new one waits. */
  | { error: "rotation_waits"; until: string }
  /** Webhooks that send inside the network and would fail. */
  | {
      error: "webhooks_need_private";
      webhooks: { id: string; name: string }[];
    };

export interface WebhookVersionIntent extends WebhookIntent {
  version: number;
}
export interface WebhookTestAnswer {
  outcome: "accepted" | "not_accepted" | "no_answer";
  at: string;
  status: number | null;
  replayed: boolean;
}
export type WebhookResult = "accepted" | "retry" | "failed" | "skipped";
export interface WebhookLogQuery {
  webhook_id?: string;
  /** Any of these. Sent as `result=failed,skipped`. */
  result?: readonly WebhookResult[];
  /** Only what `webhook_id` skipped since it went off, or all it skipped while it is on. */
  skipped_since_off?: boolean;
  before?: string;
  limit?: number;
}
export interface WebhookLogRow {
  id: string;
  webhook_id: string;
  name: string;
  removed: boolean;
  event: string;
  record_table: string | null;
  record_id: string | null;
  created_at: string;
  made_at: string | null;
  reached_at: string;
  result: WebhookResult;
  skipped: string | null;
  attempts: number;
  /** No try recorded, but an automatic send may have reached the receiver. */
  possible_dispatch?: true;
  next_try: string | null;
  outcome: WebhookTry["outcome"] | null;
  status: number | null;
  refusal: string | null;
}
export interface WebhookTry {
  at: string;
  outcome: "accepted" | "not_accepted" | "no_answer" | "refused";
  status: number | null;
  refusal: string | null;
  manual: boolean;
  by_name: string | null;
}
/** How a try ended, and when it was sent. */
export type WebhookAnswer = Pick<
  WebhookTry,
  "at" | "outcome" | "status" | "refusal"
>;
export interface WebhookLog {
  deliveries: WebhookLogRow[];
  total: number;
  skipped_count: number;
  /** When the webhook went off, for `skipped_since_off`. Null while it is on. */
  off_since: string | null;
  next: string | null;
}
export interface WebhookLogDetail {
  delivery: WebhookLogRow;
  tries: WebhookTry[];
}
export interface WebhookResend extends WebhookIntent {
  ids: string[];
}
export interface WebhookResent {
  sent: string[];
  /** Not sent: its webhook changed, or its account may no longer see it. */
  skipped: string[];
  /** Not sent, because Hum ran out of time or couldn't build it. Left out when there are none. */
  unreached?: string[];
  replayed: boolean;
}
