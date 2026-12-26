import { t } from "@hum/i18n/web";
import {
  mayHere,
  nameProblem,
  type Role,
  roleName,
  roles,
  type Session,
  siteClock,
  siteDay,
  siteDayTime,
  type WebhookAccount,
  type WebhookSettings,
} from "@hum/session";
import type { WebhookTested } from "./webhook-sending-api.ts";
import type { SiteWebhook } from "./webhooks-api.ts";

/** The site's Admins, the only ones the entry is there for. */
export function maySetUpWebhooks(session: Session): boolean {
  return mayHere(session, "setUpWebhooks");
}

export interface SiteTime {
  timeZone: string;
  now: Date;
}

/** `14:05` today, `Thu 24 Dec, 14:05` on any other day. */
export function clockOrDay(at: string, { timeZone, now }: SiteTime): string {
  return siteDay(at, timeZone, now).kind === "today"
    ? siteClock(at, timeZone)
    : siteDayTime(at, timeZone);
}

const dayOf = (at: string, timeZone: string) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone,
    day: "numeric",
    month: "short",
  }).format(new Date(at));

/** The `Runs as` choice that makes, or already has, an account of its own. */
export const OWN_ACCOUNT = "own";

export interface WebhookDraft {
  name: string;
  address: string;
  /** An account's id, `OWN_ACCOUNT`, or empty while nothing is chosen. */
  runsAs: string;
  /** For an account of its own. */
  role: Role | "";
  events: readonly string[];
}
export type WebhookField = "name" | "address" | "runsAs" | "role" | "events";
export type WebhookProblems = Partial<Record<WebhookField, string>>;

export function draftOf(webhook: SiteWebhook | null): WebhookDraft {
  if (!webhook)
    return { name: "", address: "", runsAs: "", role: "", events: [] };
  const { name, address, events, account } = webhook;
  return {
    name,
    address,
    events,
    runsAs: account.dedicated ? OWN_ACCOUNT : account.id,
    role: account.dedicated ? (account.roles[0] ?? "") : "",
  };
}

export function draftProblems(draft: WebhookDraft): WebhookProblems {
  const name = nameProblem(draft.name);
  return {
    ...(name === "blank"
      ? { name: t("web.webhooks.error.noName") }
      : name
        ? { name: t("web.webhooks.error.longName") }
        : {}),
    ...(draft.address.trim() === ""
      ? { address: t("web.webhooks.error.noAddress") }
      : {}),
    ...(draft.runsAs === ""
      ? { runsAs: t("web.webhooks.error.noAccount") }
      : draft.runsAs === OWN_ACCOUNT && draft.role === ""
        ? { role: t("web.webhooks.error.noRole") }
        : {}),
  };
}

export function settingsOf(draft: WebhookDraft): WebhookSettings {
  return {
    name: draft.name.trim(),
    address: draft.address.trim(),
    events: [...draft.events].sort(),
    account:
      draft.runsAs === OWN_ACCOUNT
        ? { role: draft.role }
        : { id: draft.runsAs },
  };
}

export function draftChanged(draft: WebhookDraft, from: WebhookDraft): boolean {
  return JSON.stringify(settingsOf(draft)) !== JSON.stringify(settingsOf(from));
}

/** A Requester reads nothing but their own requests, so a webhook as one would send nothing. */
export const webhookRoles: readonly Role[] = roles.filter(
  (role) => role !== "Requester",
);

const withRoles = ({ name, roles: held }: WebhookAccount) =>
  [name, held.map(roleName).join(", ")].filter(Boolean).join(" · ");

export function accountOptions(
  accounts: readonly WebhookAccount[],
  webhook: SiteWebhook | null,
): { value: string; label: string }[] {
  const own = webhook?.account;
  // One that lost its role here is still what this webhook runs as.
  const missing =
    own && !own.dedicated && !accounts.some(({ id }) => id === own.id);
  return [
    ...(missing ? [own, ...accounts] : accounts).map((account) => ({
      value: account.id,
      label: withRoles(account),
    })),
    {
      value: OWN_ACCOUNT,
      label: own?.dedicated
        ? t("web.webhooks.ownAccount")
        : t("web.webhooks.newAccount"),
    },
  ];
}

/** The roles the draft would send with, or null while that isn't chosen. */
export function draftRoles(
  draft: WebhookDraft,
  accounts: readonly WebhookAccount[],
  webhook: SiteWebhook | null,
): readonly Role[] | null {
  if (draft.runsAs === OWN_ACCOUNT) return draft.role ? [draft.role] : null;
  const known = [...accounts, ...(webhook ? [webhook.account] : [])];
  return known.find(({ id }) => id === draft.runsAs)?.roles ?? null;
}

export function rolesText(held: readonly Role[]): string {
  return held.map(roleName).join(", ");
}

const ENDS = 14;
const WHOLE = 48;

/** An address cut in the middle, so its host and its end show. */
export function shortAddress(address: string): string {
  if (address.length <= WHOLE) return address;
  const [host = ""] = /^[a-z]+:\/\/[^/?#]*/i.exec(address) ?? [];
  const rest = address.slice(host.length);
  return rest.length <= ENDS + 2 ? address : `${host}/…${rest.slice(-ENDS)}`;
}

/** Until when the secret before this one works, or null once it doesn't. */
export function oldSecretUntil(
  webhook: Pick<SiteWebhook, "old_secret_works_until">,
  now: Date,
): string | null {
  const until = webhook.old_secret_works_until;
  return until !== null && Date.parse(until) > now.getTime() ? until : null;
}

export interface WebhookRow {
  state: string;
  amber: boolean;
  /** For a screen reader: the webhook and its state. */
  spoken: string;
  notes: { text: string; amber: boolean }[];
  facts: string;
  /** The button on the row itself. */
  action: "resume" | "switch-on" | "issue" | "edit" | null;
}

export function webhookRow(webhook: SiteWebhook, at: SiteTime): WebhookRow {
  const { name, account, off } = webhook;
  const until = oldSecretUntil(webhook, at.now);
  const accepted = webhook.last_accepted_at;
  const day = off ? dayOf(off.since, at.timeZone) : "";
  const states = {
    on: {
      state: t("web.webhooks.state.on"),
      spoken: t("web.webhooks.spoken.on", { name }),
      action: null,
    },
    paused: {
      state: t("web.webhooks.state.paused", { day }),
      spoken: t("web.webhooks.spoken.paused", { name }),
      action: "resume",
    },
    failures: {
      state: t("web.webhooks.state.failures", { day }),
      spoken: t("web.webhooks.spoken.failures", { name }),
      action: "switch-on",
    },
    restore: {
      state: t("web.webhooks.state.restore", { day }),
      spoken: t("web.webhooks.spoken.restore", { name }),
      action: "issue",
    },
  } as const;
  const reason = off?.reason ?? "on";
  const shown = states[reason];
  return {
    ...shown,
    action: shown.action ?? (account.roles.length === 0 ? "edit" : null),
    amber: reason === "failures" || reason === "restore",
    notes: [
      ...(reason === "restore"
        ? [{ text: t("web.webhooks.oldSecretGone"), amber: true }]
        : []),
      ...(off && webhook.skipped_count
        ? [
            {
              text: t("web.webhooks.skipped", { count: webhook.skipped_count }),
              amber: false,
            },
          ]
        : []),
      ...(account.roles.length === 0
        ? [
            {
              text: t("web.webhooks.noAccess", { account: account.name }),
              amber: true,
            },
          ]
        : []),
      ...(until
        ? [{ text: oldSecretText(until, at.timeZone), amber: false }]
        : []),
    ],
    facts: [
      t("web.webhooks.events", { count: webhook.events.length }),
      t("web.webhooks.runsAsFact", {
        account: [account.name, ...account.roles.map(roleName)].join(", "),
      }),
      accepted
        ? t("web.webhooks.lastAccepted", { time: clockOrDay(accepted, at) })
        : null,
    ]
      .filter(Boolean)
      .join(" · "),
  };
}

export function oldSecretText(until: string, timeZone: string): string {
  return t("web.webhooks.oldSecret", { time: siteDayTime(until, timeZone) });
}

/** Why a test has to wait, or null when it can be sent. */
export function testWaits(webhook: SiteWebhook): string | null {
  if (webhook.off?.reason === "paused") return t("web.webhooks.test.paused");
  if (webhook.off?.reason === "restore") return t("web.webhooks.test.restore");
  return null;
}

export function testText(
  name: string,
  { outcome, status, at }: WebhookTested,
  timeZone: string,
): string {
  const time = siteClock(at, timeZone);
  switch (outcome) {
    case "accepted":
      return status === null
        ? t("web.webhooks.test.acceptedNoStatus", { name, time })
        : t("web.webhooks.test.accepted", { name, status, time });
    case "not_accepted":
      return status === null
        ? t("web.webhooks.test.notSent")
        : t("web.webhooks.test.refused", { status, time });
    case "no_answer":
      return t("web.webhooks.test.noAnswer", { time });
  }
}
