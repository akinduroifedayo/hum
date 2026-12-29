import { t } from "@hum/i18n/web";
import {
  mayHere,
  type NotificationKind,
  nameProblem,
  neverSent,
  peopleOnly,
  type Role,
  roleName,
  roles,
  rolesSee,
  type Session,
  siteClock,
  siteDay,
  siteDayTime,
  type WebhookAccount,
  type WebhookAnswer,
  type WebhookEventGroupId,
  type WebhookInstall,
  type WebhookSettings,
  type WebhookTestAnswer,
} from "@hum/session";
import type { WebhookLogFilters } from "./webhooks/delivery/api.ts";
import { answerText } from "./webhooks/delivery/model.ts";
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

/**
 * A webhook saved before Hum refused `peopleOnly` can still hold one. It never
 * sent anything, the picker can't show it, and sending it back refuses the save.
 */
const mayAskFor = (kind: string) => !peopleOnly.has(kind as NotificationKind);

export function draftOf(webhook: SiteWebhook | null): WebhookDraft {
  if (!webhook)
    return { name: "", address: "", runsAs: "", role: "", events: [] };
  const { name, address, events, account } = webhook;
  return {
    name,
    address: address ?? "",
    events: events.filter(mayAskFor),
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
  ownRole: WebhookDraft["role"],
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
        ? withRoles({ ...own, roles: ownRole ? [ownRole] : [] })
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

/** Why nothing is sent for a group of events, or null when some of it is. */
export function groupNote(
  group: WebhookEventGroupId,
  held: readonly Role[] | null,
  makesRecords: boolean,
): string | null {
  if (neverSent(group)) return t("web.webhooks.neverSent");
  return held && held.length > 0 && !rolesSee(held, group, makesRecords)
    ? t("web.webhooks.cantSee", { role: rolesText(held) })
    : null;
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

/** `Last answer: 503 at 13:42.`, or Hum's own reason when it sent nothing. */
function lastAnswerText(
  last: WebhookAnswer,
  { timeZone, now }: SiteTime,
  install: WebhookInstall,
): string {
  if (last.outcome === "refused") return answerText(last, install) ?? "";
  const time = siteClock(last.at, timeZone);
  const day =
    siteDay(last.at, timeZone, now).kind === "today"
      ? null
      : dayOf(last.at, timeZone);
  if (last.outcome === "no_answer" || last.status === null)
    return day
      ? t("web.webhooks.noAnswerByDay", { day, time })
      : t("web.webhooks.test.noAnswer", { time });
  const status = String(last.status);
  return day
    ? t("web.webhooks.lastAnswerOn", { status, day, time })
    : t("web.webhooks.lastAnswer", { status, time });
}

const DAY_MS = 24 * 60 * 60 * 1000;

function triedText(tries: number, from: string, to: string): string {
  const days = Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);
  return t("web.webhooks.triedAbout", {
    count: Math.round(tries / 10) * 10,
    span: t("web.webhooks.days", { count: Math.max(1, days) }),
  });
}

/** What can be sent by hand, and the log that lists exactly those. */
export function resendableLink({
  id,
  off,
  resendable_count: count,
}: SiteWebhook): WebhookLink | null {
  return off || count === 0
    ? null
    : {
        text: t("web.webhooks.resendable", { count }),
        opens: { webhookId: id, results: ["failed", "skipped"] },
      };
}

export interface WebhookLink {
  text: string;
  /** The deliveries it counts, in the log. */
  opens: WebhookLogFilters;
}

export interface WebhookRow {
  state: string;
  amber: boolean;
  /** For a screen reader: the webhook and its state. */
  spoken: string;
  notes: { text: string; amber: boolean; opens?: WebhookLogFilters }[];
  facts: string;
  /** The button on the row itself. */
  action: "resume" | "switch-on" | "issue" | "edit" | null;
}

export function webhookRow(
  webhook: SiteWebhook,
  at: SiteTime,
  install: WebhookInstall,
): WebhookRow {
  const { id, name, account, off, retrying } = webhook;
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
      state: off?.by_name
        ? t("web.webhooks.state.pausedBy", { name: off.by_name, day })
        : t("web.webhooks.state.paused", { day }),
      spoken: t("web.webhooks.spoken.paused", { name }),
      action: "resume",
    },
    failures: {
      state: t("web.webhooks.state.switchedOff"),
      spoken: t("web.webhooks.spoken.failures", { name }),
      action: "switch-on",
    },
    restore: {
      state: t("web.webhooks.state.restore", { day }),
      spoken: t("web.webhooks.spoken.restore", { name }),
      action: webhook.address === null ? "edit" : "issue",
    },
  } as const;
  const reason = off?.reason ?? "on";
  const shown = states[reason];
  return {
    ...shown,
    action: shown.action ?? (account.roles.length === 0 ? "edit" : null),
    amber: reason === "failures" || reason === "restore",
    notes: [
      ...(!off && retrying && retrying.count > 0
        ? [
            {
              text: [
                t("web.webhooks.retrying", { count: retrying.count }),
                lastAnswerText(retrying.last, at, install),
              ].join(" "),
              amber: true,
              opens: {
                webhookId: id,
                results: ["retry"],
              } satisfies WebhookLogFilters,
            },
          ]
        : []),
      ...(off?.failed
        ? [
            {
              text: [
                triedText(
                  off.failed.tries,
                  off.failed.first_at,
                  off.failed.last.at,
                ),
                lastAnswerText(off.failed.last, at, install),
              ].join(" "),
              amber: true,
            },
          ]
        : []),
      ...(reason === "restore"
        ? [{ text: t("web.webhooks.oldSecretGone"), amber: true }]
        : []),
      ...(webhook.address === null
        ? [{ text: t("web.webhooks.error.noAddress"), amber: true }]
        : []),
      ...(off && webhook.skipped_count
        ? [
            {
              text: t("web.webhooks.skipped", { count: webhook.skipped_count }),
              amber: false,
              opens: {
                webhookId: id,
                results: [],
                skippedSinceOff: webhook.skipped_count,
              } satisfies WebhookLogFilters,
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
  { outcome, status, at }: WebhookTestAnswer,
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
