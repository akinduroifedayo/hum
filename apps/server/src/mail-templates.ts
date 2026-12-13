import { t } from "@hum/i18n/server";
import type { LinkKind } from "@hum/session";
import {
  type ColorTokenName,
  fontFamilies,
  radius,
  resolveColor,
} from "@hum/tokens";
import type { MailMessage } from "./mail-delivery.ts";

/**
 * A staff notification email (#413, Notifications rule 8, board 409-02
 * EMAIL · STAFF): the record's code and title, what happened, a button that
 * opens the record after sign-in, and why it came. Nothing else goes in it:
 * never notes, comment text, photos or costs. Pure, so a test reads exactly
 * what is sent. The HTML escapes every value and loads no remote images; the
 * text part says the same.
 */

export interface NotificationEmail {
  organisationName: string;
  siteName: string;
  /** The record's code and title (`WO-1042 Pump P-3 seal leak`); empty when it has neither. */
  heading: string;
  /** What happened, short, for the subject (`Assigned to you`). */
  summary: string;
  /** What happened, who did it and when (`Assigned to you by Priya Nair, Planner, at 09:41.`). */
  whatLine: string;
  /** Why the person got it, the end of `Why you got this: …`. */
  reason: string;
  recordUrl: string;
  settingsUrl: string;
}

const SUBJECT_MAX = 200;

const color = (name: Parameters<typeof resolveColor>[1]) =>
  resolveColor("light", name);

export function notificationEmail(
  mail: NotificationEmail,
): Required<MailMessage> {
  const heading = oneLine(mail.heading);
  const subject = clip(
    [heading, oneLine(mail.summary)].filter(Boolean).join(" · "),
    SUBJECT_MAX,
  );
  const place = t("server.mail.notification.place", {
    site: oneLine(mail.siteName),
    organisation: oneLine(mail.organisationName),
  });
  const whatLine = oneLine(mail.whatLine);
  const open = t("server.mail.notification.open");
  const signIn = t("server.mail.notification.signIn");
  const why = t("server.mail.notification.why", {
    reason: oneLine(mail.reason),
  });
  const change = t("server.mail.notification.change");
  const recordUrl = webLink(mail.recordUrl);
  const settingsUrl = webLink(mail.settingsUrl);

  const text = [
    place,
    "",
    ...(heading ? [heading] : []),
    whatLine,
    "",
    `${open}: ${recordUrl}`,
    "",
    signIn,
    why,
    `${change}: ${settingsUrl}`,
    "",
  ].join("\n");

  const sans = fontFamilies.sans;
  const hairline = color("border-hairline");
  // i18n-ignore: email markup and inline styles; every word comes from the catalog above
  const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:${color("bg-ground")}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${color("bg-ground")}">
<tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:${color("bg-sheet")};border:1px solid ${hairline};border-radius:${radius.sheet}px">
<tr><td style="padding:20px 28px;border-bottom:1px solid ${hairline};font:600 13px/18px ${sans};color:${color("text-secondary")}">${escapeHtml(place)}</td></tr>
${heading ? `<tr><td style="padding:28px 28px 0;font:600 22px/28px ${fontFamilies.display};color:${color("text-primary")}">${escapeHtml(heading)}</td></tr>\n` : ""}<tr><td style="padding:8px 28px 0;font:400 15px/22px ${sans};color:${color("text-secondary")}">${escapeHtml(whatLine)}</td></tr>
<tr><td style="padding:24px 28px 28px"><a href="${escapeHtml(recordUrl)}" style="display:inline-block;padding:12px 20px;border-radius:${radius.action}px;background:${color("btn-primary-bg")};color:${color("btn-primary-fg")};font:600 15px/20px ${sans};text-decoration:none">${escapeHtml(open)}</a></td></tr>
<tr><td style="padding:16px 28px 20px;border-top:1px solid ${hairline};font:400 13px/18px ${sans};color:${color("text-muted")}">
<p style="margin:0 0 8px">${escapeHtml(signIn)}</p>
<p style="margin:0">${escapeHtml(why)} <a href="${escapeHtml(settingsUrl)}" style="color:${color("text-primary")}">${escapeHtml(change)}</a></p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>
`;
  return { subject, text, html };
}

/**
 * An account email (#413, Foundation rule 1): the invite or reset link an
 * Admin would otherwise copy, sent through the site's mail service. It says
 * who sent it, where, the link and how long the link works, nothing else.
 */
export interface AccountEmail {
  kind: LinkKind;
  organisationName: string;
  siteName: string;
  /** Who added the person or asked for the link. */
  actorName: string;
  linkUrl: string;
}

const ACCOUNT_WORDS = {
  invite: {
    subject: "server.mail.account.invite.subject",
    line: "server.mail.account.invite.line",
    action: "server.mail.account.invite.action",
    lifetime: "server.mail.account.invite.lifetime",
  },
  reset: {
    subject: "server.mail.account.reset.subject",
    line: "server.mail.account.reset.line",
    action: "server.mail.account.reset.action",
    lifetime: "server.mail.account.reset.lifetime",
  },
} as const;

export function accountEmail(mail: AccountEmail): Required<MailMessage> {
  const words = ACCOUNT_WORDS[mail.kind];
  const organisation = oneLine(mail.organisationName);
  const site = oneLine(mail.siteName);
  const subject = clip(t(words.subject, { organisation }), SUBJECT_MAX);
  const place = t("server.mail.notification.place", { site, organisation });
  const line = t(words.line, { who: oneLine(mail.actorName), site });
  const action = t(words.action);
  const lifetime = t(words.lifetime);
  const ignore = t("server.mail.account.ignore");
  const linkUrl = webLink(mail.linkUrl);

  const text = [
    place,
    "",
    subject,
    line,
    "",
    `${action}: ${linkUrl}`,
    "",
    lifetime,
    ignore,
    "",
  ].join("\n");

  const sans = fontFamilies.sans;
  const hairline = color("border-hairline");
  // i18n-ignore: email markup and inline styles; every word comes from the catalog above
  const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:${color("bg-ground")}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${color("bg-ground")}">
<tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:${color("bg-sheet")};border:1px solid ${hairline};border-radius:${radius.sheet}px">
<tr><td style="padding:20px 28px;border-bottom:1px solid ${hairline};font:600 13px/18px ${sans};color:${color("text-secondary")}">${escapeHtml(place)}</td></tr>
<tr><td style="padding:28px 28px 0;font:600 22px/28px ${fontFamilies.display};color:${color("text-primary")}">${escapeHtml(subject)}</td></tr>
<tr><td style="padding:8px 28px 0;font:400 15px/22px ${sans};color:${color("text-secondary")}">${escapeHtml(line)}</td></tr>
<tr><td style="padding:24px 28px 28px"><a href="${escapeHtml(linkUrl)}" style="display:inline-block;padding:12px 20px;border-radius:${radius.action}px;background:${color("btn-primary-bg")};color:${color("btn-primary-fg")};font:600 15px/20px ${sans};text-decoration:none">${escapeHtml(action)}</a></td></tr>
<tr><td style="padding:16px 28px 20px;border-top:1px solid ${hairline};font:400 13px/18px ${sans};color:${color("text-muted")}">
<p style="margin:0 0 8px">${escapeHtml(lifetime)}</p>
<p style="margin:0">${escapeHtml(ignore)}</p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>
`;
  return { subject, text, html };
}

/**
 * The requester email (#288, Notifications rule 8 exception, `146-35` and
 * board 409-02 EMAIL · REQUESTER): to someone outside Hum who left an address
 * on the public form. A decision says the request's state; a message carries a
 * Planner's `To requester` words exactly. Both link to the status page, which
 * needs no sign-in, and to its `Stop emails` card. Nothing internal goes in.
 */
export type RequesterEmailState = "sent" | "approved" | "merged" | "rejected";

export interface RequesterEmailPlace {
  organisationName: string;
  siteName: string;
  /** The asset's name, or the place's when the request names no asset. */
  about: string;
  statusUrl: string;
  stopUrl: string;
}

export interface RequesterDecisionEmail extends RequesterEmailPlace {
  state: "approved" | "merged" | "rejected";
  /** The asset's code, or the place's: mono beside `about`. */
  code: string | null;
  /** The request's own words (Approved, Merged) or the planner's reason (Rejected). */
  quote: string;
}

export interface RequesterMessageEmail extends RequesterEmailPlace {
  state: RequesterEmailState;
  authorName: string;
  /** The role they posted in, already in words; null for none. */
  authorRole: string | null;
  body: string;
}

const REQUESTER_DECISION_WORDS = {
  approved: {
    subject: "server.mail.requester.subject.approved",
    headline: "server.mail.requester.headline.approved",
  },
  merged: {
    subject: "server.mail.requester.subject.merged",
    headline: "server.mail.requester.headline.merged",
  },
  rejected: {
    subject: "server.mail.requester.subject.rejected",
    headline: "server.mail.requester.headline.rejected",
  },
} as const;

const REQUESTER_STATE_WORDS = {
  sent: "server.mail.requester.state.sent",
  approved: "server.mail.requester.state.approved",
  merged: "server.mail.requester.state.merged",
  rejected: "server.mail.requester.state.rejected",
} as const;

/** The pill colours #146 gives each state: Rejected is never red. */
const STATE_PILL = {
  sent: ["signal-focus-bg", "signal-focus"],
  approved: ["signal-clear-bg", "signal-clear-text"],
  merged: ["signal-focus-bg", "signal-focus"],
  rejected: ["bg-tray", "text-secondary"],
} as const satisfies Record<
  RequesterEmailState,
  readonly [ColorTokenName, ColorTokenName]
>;

export function requesterDecisionEmail(
  mail: RequesterDecisionEmail,
): Required<MailMessage> {
  const words = REQUESTER_DECISION_WORDS[mail.state];
  const about = oneLine(mail.about);
  const site = oneLine(mail.siteName);
  const subject = clip(t(words.subject, { about }), SUBJECT_MAX);
  const place = t("server.mail.requester.place", {
    organisation: oneLine(mail.organisationName),
    site,
  });
  const pill = t(REQUESTER_STATE_WORDS[mail.state]);
  const headline = t(words.headline);
  const rejected = mail.state === "rejected";
  const label = t(
    rejected
      ? "server.mail.requester.reasonLead"
      : "server.mail.requester.yourRequest",
  );
  const code = mail.code === null ? null : oneLine(mail.code);
  const named = code
    ? t("server.mail.requester.named", { name: about, code })
    : about;
  const quote = t("server.mail.requester.quoted", { text: mail.quote });
  const again = rejected ? t("server.mail.requester.again", { about }) : "";
  const see = t("server.mail.requester.see");
  const orOpen = t("server.mail.requester.orOpen");
  const footer = t("server.mail.requester.decisionFooter", { site });
  const stop = t("server.mail.requester.stopRequest");
  const statusUrl = webLink(mail.statusUrl);
  const stopUrl = webLink(mail.stopUrl);

  const text = [
    place,
    "",
    pill,
    headline,
    "",
    label,
    ...(rejected ? [] : [named]),
    quote,
    "",
    ...(again ? [again, ""] : []),
    `${see}: ${statusUrl}`,
    "",
    footer,
    `${stop}: ${stopUrl}`,
    "",
  ].join("\n");

  const [pillBg, pillFg] = STATE_PILL[mail.state];
  const sans = fontFamilies.sans;
  const mono = fontFamilies.mono;
  // The reason card carries the slate rule the status page gives it (146-11).
  const card = rejected
    ? `padding:14px 16px;border-left:3px solid ${color("text-secondary")};border-radius:${radius.md}px;background:${color("bg-tray")}`
    : `padding:14px 16px;border-radius:${radius.md}px;background:${color("bg-tray")}`;
  // i18n-ignore: email markup and inline styles; every word comes from the catalog above
  const body = `<tr><td style="padding:28px 28px 0"><span class="hum-pill-${mail.state}" style="display:inline-block;padding:2px 10px;border-radius:${radius.pill}px;background:${color(pillBg)};color:${color(pillFg)};font:600 13px/18px ${sans}"><span class="hum-dot-${mail.state}" style="display:inline-block;width:6px;height:6px;margin:0 6px 1px 0;border-radius:3px;background:${color(pillFg)};vertical-align:middle"></span>${escapeHtml(pill)}</span></td></tr>
<tr><td class="hum-primary" style="padding:12px 28px 0;font:600 22px/28px ${fontFamilies.display};color:${color("text-primary")}">${escapeHtml(headline)}</td></tr>
<tr><td style="padding:16px 28px 0"><div class="hum-tray${rejected ? " hum-slate" : ""}" style="${card}">
<p class="${rejected ? "hum-secondary" : "hum-muted"}" style="margin:0 0 6px;font:${rejected ? "400 15px/22px" : "600 13px/18px"} ${sans};color:${color(rejected ? "text-secondary" : "text-muted")}">${escapeHtml(label)}</p>
${rejected ? "" : `<p class="hum-primary" style="margin:0 0 6px;font:600 15px/22px ${sans};color:${color("text-primary")}">${escapeHtml(about)}${code ? ` <span class="hum-muted" style="font:500 13px/18px ${mono};color:${color("text-muted")}">${escapeHtml(code)}</span>` : ""}</p>\n`}<p class="hum-primary" style="margin:0;font:400 15px/22px ${sans};color:${color("text-primary")}">${lines(quote)}</p>
</div></td></tr>
${again ? `<tr><td class="hum-secondary" style="padding:16px 28px 0;font:400 15px/22px ${sans};color:${color("text-secondary")}">${escapeHtml(again)}</td></tr>\n` : ""}<tr><td style="padding:24px 28px 0">${button(statusUrl, see)}</td></tr>
<tr><td class="hum-muted" style="padding:12px 28px 28px;font:400 13px/18px ${sans};color:${color("text-muted")}">${escapeHtml(orOpen)} ${link(statusUrl, statusUrl, `font-family:${mono};word-break:break-all`)}</td></tr>`;
  return {
    subject,
    text,
    html: requesterPage({ subject, place, body, footer, stop, stopUrl }),
  };
}

export function requesterMessageEmail(
  mail: RequesterMessageEmail,
): Required<MailMessage> {
  const about = oneLine(mail.about);
  const subject = clip(
    t("server.mail.requester.subject.message", { about }),
    SUBJECT_MAX,
  );
  const place = t("server.mail.requester.place", {
    organisation: oneLine(mail.organisationName),
    site: oneLine(mail.siteName),
  });
  const heading = t("server.mail.requester.about", { about });
  const who = oneLine(mail.authorName);
  const wrote = mail.authorRole
    ? t("server.mail.requester.wrote", { who, role: oneLine(mail.authorRole) })
    : t("server.mail.requester.wroteNoRole", { who });
  const status = t("server.mail.requester.status", {
    state: t(REQUESTER_STATE_WORDS[mail.state]),
  });
  const see = t("server.mail.requester.see");
  const footer = t("server.mail.requester.messageFooter");
  const stop = t("server.mail.requester.stopThese");
  const statusUrl = webLink(mail.statusUrl);
  const stopUrl = webLink(mail.stopUrl);

  // The message goes out word for word: never one-lined or clipped.
  const text = [
    place,
    "",
    heading,
    wrote,
    "",
    mail.body,
    "",
    status,
    `${see}: ${statusUrl}`,
    "",
    footer,
    `${stop}: ${stopUrl}`,
    "",
  ].join("\n");

  const sans = fontFamilies.sans;
  // i18n-ignore: email markup and inline styles; every word comes from the catalog above
  const body = `<tr><td class="hum-primary" style="padding:28px 28px 0;font:600 22px/28px ${fontFamilies.display};color:${color("text-primary")}">${escapeHtml(heading)}</td></tr>
<tr><td class="hum-secondary" style="padding:8px 28px 0;font:400 15px/22px ${sans};color:${color("text-secondary")}">${escapeHtml(wrote)}</td></tr>
<tr><td style="padding:12px 28px 0"><div class="hum-tray" style="padding:14px 16px;border-radius:${radius.md}px;background:${color("bg-tray")}"><p class="hum-primary" style="margin:0;font:400 15px/22px ${sans};color:${color("text-primary")}">${lines(mail.body)}</p></div></td></tr>
<tr><td class="hum-secondary" style="padding:16px 28px 0;font:600 15px/22px ${sans};color:${color("text-secondary")}">${escapeHtml(status)}</td></tr>
<tr><td style="padding:24px 28px 28px">${button(statusUrl, see)}</td></tr>`;
  return {
    subject,
    text,
    html: requesterPage({ subject, place, body, footer, stop, stopUrl }),
  };
}

/** Escaped text with each of its line breaks kept as a `<br>`. */
function lines(value: string): string {
  return escapeHtml(value).replace(/\r\n|\r|\n/g, "<br>\n");
}

/** A text link in the link colour, cobalt from today's tokens (`146-35`). */
function link(url: string, label: string, style = ""): string {
  // i18n-ignore: email markup and inline styles
  return `<a class="hum-link" href="${escapeHtml(url)}" style="color:${color("signal-focus")};${style}">${escapeHtml(label)}</a>`;
}

function button(url: string, label: string): string {
  // i18n-ignore: email markup and inline styles
  return `<a class="hum-button" href="${escapeHtml(url)}" style="display:inline-block;padding:12px 20px;border-radius:${radius.action}px;background:${color("btn-primary-bg")};color:${color("btn-primary-fg")};font:600 15px/20px ${fontFamilies.sans};text-decoration:none">${escapeHtml(label)}</a>`;
}

const dark = (name: ColorTokenName) => resolveColor("dark", name);

/** Light by default; a mail app that follows a dark setting gets the dark palette (`146-36`). */
function darkStyle(): string {
  const pills = (Object.keys(STATE_PILL) as RequesterEmailState[])
    .map((state) => {
      const [bg, fg] = STATE_PILL[state];
      // i18n-ignore: CSS, not words
      return `.hum-pill-${state}{background:${dark(bg)}!important;color:${dark(fg)}!important}.hum-dot-${state}{background:${dark(fg)}!important}`;
    })
    .join("");
  // i18n-ignore: CSS, not words
  return `<style>@media (prefers-color-scheme: dark){.hum-ground{background:${dark("bg-ground")}!important}.hum-sheet{background:${dark("bg-sheet")}!important;border-color:${dark("border-hairline")}!important}.hum-rule{border-color:${dark("border-hairline")}!important}.hum-tray{background:${dark("bg-tray")}!important}.hum-slate{border-color:${dark("text-secondary")}!important}.hum-primary{color:${dark("text-primary")}!important}.hum-link{color:${dark("signal-focus")}!important}.hum-secondary{color:${dark("text-secondary")}!important}.hum-muted{color:${dark("text-muted")}!important}.hum-button{background:${dark("btn-primary-bg")}!important;color:${dark("btn-primary-fg")}!important}${pills}}</style>`;
}

function requesterPage(page: {
  subject: string;
  place: string;
  body: string;
  footer: string;
  stop: string;
  stopUrl: string;
}): string {
  const sans = fontFamilies.sans;
  const hairline = color("border-hairline");
  // i18n-ignore: email markup and inline styles; every word comes from the catalog
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>${escapeHtml(page.subject)}</title>${darkStyle()}</head>
<body class="hum-ground" style="margin:0;padding:0;background:${color("bg-ground")}">
<table class="hum-ground" role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${color("bg-ground")}">
<tr><td align="center" style="padding:24px 12px">
<table class="hum-sheet" role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:${color("bg-sheet")};border:1px solid ${hairline};border-radius:${radius.sheet}px">
<tr><td class="hum-rule hum-primary" style="padding:20px 28px;border-bottom:1px solid ${hairline};font:600 13px/18px ${sans};color:${color("text-primary")}">${escapeHtml(page.place)}</td></tr>
${page.body}
<tr><td class="hum-rule hum-muted" style="padding:16px 28px 20px;border-top:1px solid ${hairline};font:400 13px/18px ${sans};color:${color("text-muted")}">
<p style="margin:0 0 8px">${escapeHtml(page.footer)}</p>
<p style="margin:0">${link(page.stopUrl, page.stop)}</p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>
`;
}

// i18n-ignore: HTML character references, not words
const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/** Text made safe for HTML content and double- or single-quoted attributes. */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => HTML_ESCAPES[c] as string);
}

/** One line: a header can't carry a line break, and the layout wants none. */
function oneLine(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function clip(value: string, max: number): string {
  const chars = [...value];
  return chars.length <= max ? value : `${chars.slice(0, max - 1).join("")}…`;
}

/** Hum builds both links from its public address; anything but http(s) is a bug. */
function webLink(url: string): string {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:")
    throw new Error("An email links only to Hum's web address");
  return parsed.href;
}
