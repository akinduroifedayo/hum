import { t } from "@hum/i18n/server";
import type { LinkKind } from "@hum/session";
import { fontFamilies, radius, resolveColor } from "@hum/tokens";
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
