import { t } from "@hum/i18n/server";
import { t as sessionText } from "@hum/i18n/session";
import {
  isNotificationKind,
  isRole,
  localClock,
  NOTIFICATION_EVENTS,
  notificationWhat,
  type RequestState,
  requestLink,
  roleName,
  STOP_EMAILS_HASH,
} from "@hum/session";
import type { PoolClient } from "pg";
import { mayDo, rolesAt } from "./access.ts";
import { accountLinkLive } from "./account-mail.ts";
import {
  APPROVAL_UPGRADE_SUMMARY,
  isApprovalKind,
  stillTold,
} from "./approval-notices.ts";
import { latestCommentVersion } from "./comments.ts";
import { fullExportMailLive } from "./full-exports.ts";
import { enqueueMail, type MailMessage } from "./mail-delivery.ts";
import type { DueMail } from "./mail-dispatch.ts";
import {
  notificationEmail,
  requesterDecisionEmail,
  requesterMessageEmail,
} from "./mail-templates.ts";
import {
  DUE_ROW_GONE,
  type NotificationView,
  notificationView,
} from "./notification-inbox.ts";
import {
  canRead,
  type NotificationMailer,
  opensOnWeb,
  type RequesterMail,
  summaryReadable,
} from "./notifications.ts";
import { wakeText } from "./push.ts";
import { emailRecipients } from "./push-rules.ts";
import { reportMailLive } from "./report-schedules.ts";
import { requestTokenOf } from "./requests.ts";

/**
 * Staff notification email (#413, Notifications rule 8). The dispatcher
 * hands each new notification a person chose email for to `enqueue`, which
 * writes the message from the inbox's own view of the row and queues it
 * sealed in the same transaction (`enqueueMail`). Just before sending,
 * `mayEmail` asks again whether the person may still read the record and
 * still wants the email.
 */

export interface EmailPlace {
  site_name: string;
  time_zone: string;
  organisation_name: string;
}

async function placeOf(
  db: PoolClient,
  site: string,
): Promise<EmailPlace | undefined> {
  const { rows } = await db.query<EmailPlace>(
    `SELECT s.name AS site_name, s.time_zone, o.name AS organisation_name
     FROM site s JOIN organisation o ON o.id = s.organisation_id
     WHERE s.id = $1`,
    [site],
  );
  return rows[0];
}

export function createNotificationMailer({
  secretKey,
  publicUrl,
}: {
  secretKey: Buffer;
  /** Hum's web address (`HUM_PUBLIC_URL`), which the button opens. */
  publicUrl: string;
}): NotificationMailer {
  return {
    async enqueue(db, mail) {
      const view = await notificationView(
        db,
        mail.personId,
        mail.notificationId,
      );
      if (!view || "error" in view) return;
      const place = await placeOf(db, mail.siteId);
      if (!place) return;
      await enqueueMail(db, secretKey, {
        id: mail.notificationId,
        siteId: mail.siteId,
        event: mail.kind,
        record: mail.record,
        recipientPersonId: mail.personId,
        recipientAddress: mail.address,
        message: notificationMessage(view, place, publicUrl),
      });
    },

    async enqueueRequester(db, mail) {
      const found = (
        await db.query<{
          address: string;
          state: RequestState;
          description: string;
          reject_reason: string | null;
          about: string;
          code: string;
          site_name: string;
          organisation_name: string;
        }>(
          `SELECT e.address, r.state, r.description, r.reject_reason,
                  coalesce(a.name, hum_location_name(l, $3)) AS about,
                  CASE WHEN a.id IS NULL THEN l.code ELSE a.code END AS code,
                  s.name AS site_name, o.name AS organisation_name
           FROM request_email e
           JOIN request r ON r.id = e.request_id
           JOIN site s ON s.id = r.site_id
           JOIN organisation o ON o.id = s.organisation_id
           JOIN location l ON l.id = r.location_id
           LEFT JOIN asset a ON a.id = r.asset_id
           WHERE e.request_id = $1 AND e.site_id = $2
             AND e.deleted_at IS NULL AND e.stopped_at IS NULL
             AND r.deleted_at IS NULL`,
          [
            mail.requestId,
            mail.siteId,
            sessionText("session.records.unplacedAssets"),
          ],
        )
      ).rows[0];
      if (!found) return;
      const statusUrl = requestLink(
        publicUrl,
        await requestTokenOf(db, mail.requestId),
      );
      const place = {
        organisationName: found.organisation_name,
        siteName: found.site_name,
        about: found.about,
        statusUrl,
        stopUrl: `${statusUrl}${STOP_EMAILS_HASH}`,
      };
      let message: MailMessage;
      if (mail.kind === "request_decided") {
        if (found.state === "sent") return;
        message = requesterDecisionEmail({
          ...place,
          state: found.state,
          code: found.code,
          quote:
            found.state === "rejected"
              ? (found.reject_reason ?? "")
              : found.description,
        });
      } else {
        const versionId = mail.payload.version_id;
        if (typeof versionId !== "string") return;
        const words = (
          await db.query<{
            body: string;
            author_name: string;
            author_role: string | null;
          }>(
            `SELECT v.body, c.author_name, c.author_role
             FROM comment_version v JOIN comment c ON c.id = v.comment_id
             WHERE v.id::text = $1 AND c.request_id = $2 AND c.to_requester
               AND v.kind <> 'withdraw' AND ${latestCommentVersion("v")}`,
            [versionId, mail.requestId],
          )
        ).rows[0];
        if (!words) return;
        message = requesterMessageEmail({
          ...place,
          state: found.state,
          authorName: words.author_name,
          authorRole:
            words.author_role && isRole(words.author_role)
              ? roleName(words.author_role)
              : null,
          body: words.body,
        });
      }
      await enqueueMail(db, secretKey, {
        id: mail.eventId,
        siteId: mail.siteId,
        event: mail.kind,
        record: { table: "request", id: mail.requestId },
        recipientAddress: found.address,
        message,
      });
    },
  };
}

/**
 * The upgrade's summary written again just before it is sent, so its number is
 * of what still waits for the person then. Null for any other email.
 */
export function composeSummary(
  mail: DueMail,
  publicUrl: string,
): ((db: PoolClient) => Promise<MailMessage | "refused">) | null {
  const person = mail.recipient_person_id;
  if (mail.event !== APPROVAL_UPGRADE_SUMMARY || !person) return null;
  return async (db) => {
    const view = await notificationView(db, person, mail.id);
    const place = await placeOf(db, mail.site_id);
    return !view || "error" in view || !place
      ? "refused"
      : notificationMessage(view, place, publicUrl);
  };
}

export function isRequesterMail(
  mail: Pick<DueMail, "event" | "recipient_person_id">,
): mail is DueMail & { event: RequesterMail["kind"] } {
  return (
    !mail.recipient_person_id &&
    (mail.event === "request_decided" || mail.event === "requester_message")
  );
}

async function requesterMayEmail(db: PoolClient, mail: DueMail) {
  if (mail.record_table !== "request" || !mail.record_id) return false;
  const live = await db.query(
    `SELECT 1 FROM request_email e JOIN request r ON r.id = e.request_id
     WHERE e.request_id = $1 AND e.site_id = $2 AND e.address = $3
       AND e.deleted_at IS NULL AND e.stopped_at IS NULL AND r.deleted_at IS NULL`,
    [mail.record_id, mail.site_id, mail.recipient_address],
  );
  if ((live.rowCount ?? 0) === 0) return false;
  if (mail.event !== "requester_message") return true;
  const message = await db.query(
    `SELECT 1 FROM hum_event ev
     JOIN comment_version v ON v.id::text = ev.payload->>'version_id'
     JOIN comment c ON c.id = v.comment_id
     WHERE ev.id = $1 AND c.request_id = $2
       AND v.kind <> 'withdraw' AND ${latestCommentVersion("v")}`,
    [mail.id, mail.record_id],
  );
  return (message.rowCount ?? 0) > 0;
}

/** The email for one notification: what the inbox row says, a link and why. */
export function notificationMessage(
  view: NotificationView,
  place: EmailPlace,
  publicUrl: string,
): Required<MailMessage> {
  const wake = wakeText(view);
  // Due work (#748 ruling): the one email at a shift start says what its
  // push says, the push title as the subject and the push body as the line.
  // So does an approval's: its words already say who, in whole sentences.
  if (view.kind === "work_due" || isApprovalKind(view.kind))
    return notificationEmail({
      organisationName: place.organisation_name,
      siteName: place.site_name,
      heading: wake.title,
      summary: "",
      whatLine: wake.body,
      reason: reasonFor(view, place.site_name),
      recordUrl: recordUrl(publicUrl, view),
      settingsUrl: webUrl(publicUrl, { page: "notification-settings" }),
    });
  const what = notificationWhat(view.what.kind, view.what.params);
  const time = localClock(new Date(view.at), place.time_zone).clock;
  const actor = view.actor;
  const whatLine = !actor
    ? t("server.mail.notification.whatAt", { what, time })
    : actor.role && isRole(actor.role)
      ? t("server.mail.notification.whatBy", {
          what,
          who: actor.name,
          role: roleName(actor.role),
          time,
        })
      : t("server.mail.notification.whatByNoRole", {
          what,
          who: actor.name,
          time,
        });
  return notificationEmail({
    organisationName: place.organisation_name,
    siteName: place.site_name,
    heading: wake.title,
    summary: wake.body,
    whatLine,
    reason: reasonFor(view, place.site_name),
    recordUrl: recordUrl(publicUrl, view),
    settingsUrl: webUrl(publicUrl, { page: "notification-settings" }),
  });
}

/** Why the person was told, from the event's recipient rule. */
function reasonFor(view: NotificationView, siteName: string): string {
  if (view.kind === "webhook_switched_off")
    return t("server.mail.notification.reason.role", { site: siteName });
  const tell = NOTIFICATION_EVENTS[view.kind].tell;
  switch (tell.kind) {
    case "assigned":
      return view.what.params.crew
        ? t("server.mail.notification.reason.assignedToCrew", {
            crew: view.what.params.crew,
          })
        : t("server.mail.notification.reason.assigned");
    case "workPeople":
      return t("server.mail.notification.reason.workPeople");
    case "mentioned":
      return t("server.mail.notification.reason.mentioned");
    case "siteRoles":
    case "mayDo":
      return t("server.mail.notification.reason.role", { site: siteName });
    case "raiser":
      return t("server.mail.notification.reason.raiser");
    default:
      return t("server.mail.notification.reason.chosen");
  }
}

/**
 * Hum's web address for email links, from `HUM_PUBLIC_URL`: an absolute
 * http(s) address, without trailing slashes. Null when unset or unusable,
 * so the server starts without notification email instead of failing
 * while it writes one.
 */
export function webAddress(raw: string | undefined): string | null {
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  url.search = "";
  url.hash = "";
  return url.href.replace(/\/+$/, "");
}

/**
 * The button's link. A request's says so (`record=request`), so web can
 * show the request's own failure screens before the lookup answers, and a
 * mention's names its comment (`comment=`) for the page to land on (#706).
 */
function recordUrl(publicUrl: string, view: NotificationView): string {
  if (view.record_table !== "request")
    return webUrl(publicUrl, { notification: view.id });
  return webUrl(publicUrl, {
    notification: view.id,
    record: "request",
    ...(view.comment_id ? { comment: view.comment_id } : {}),
  });
}

/**
 * A link into the web app, which reads it after sign-in: `notification`
 * opens that notification's record the way the inbox row does, and
 * `page=notification-settings` opens the person's notification settings.
 */
function webUrl(publicUrl: string, query: Record<string, string>): string {
  const url = new URL(`${publicUrl}/`);
  for (const [key, value] of Object.entries(query))
    url.searchParams.set(key, value);
  return url.href;
}

/**
 * Asked again just before each send: the person may still read the record
 * (access ended or a role taken away means no, rule 7) and open it on web, still has email on
 * for the event and still signs in with the address it was queued for. A
 * due-work reminder also needs its row still in the inbox (not done, not
 * superseded by a later shift's) and its shift not yet over (#748), and an
 * approval's a person it is still for (#1488).
 * Invites and password resets have no record: they send while the link
 * they carry still works (`accountLinkLive`). A full export's email sends
 * while the person may still download one (`fullExportMailLive`).
 */
export async function mayEmail(
  mail: DueMail,
  db: PoolClient,
  now: Date = new Date(),
): Promise<boolean> {
  if (mail.event === "invite" || mail.event === "password_reset")
    return accountLinkLive(db, mail);
  if (mail.event === "report_schedule") return reportMailLive(db, mail);
  if (mail.event === "full_export") return fullExportMailLive(db, mail);
  if (mail.event === "webhook_switched_off") {
    const person = mail.recipient_person_id;
    if (!person || mail.record_table !== "webhook" || !mail.record_id)
      return false;
    // A recovery or a later switch-off makes this incident's alert stale.
    const live = await db.query(
      `SELECT 1 FROM notification n
       JOIN webhook w ON w.id=n.record_id AND w.site_id=n.site_id
       JOIN site s ON s.id=w.site_id AND s.deleted_at IS NULL
       JOIN person p ON p.id=n.person_id AND p.organisation_id=s.organisation_id
       JOIN login l ON l.person_id=p.id
       WHERE n.id=$1 AND n.person_id=$2 AND n.site_id=$3 AND n.record_id=$4
         AND n.kind='webhook_switched_off' AND n.record_table='webhook'
         AND w.deleted_at IS NULL AND w.off_reason='failures' AND w.off_since=n.first_event_at
         AND p.deleted_at IS NULL AND p.access_ended_at IS NULL
         AND NOT EXISTS (SELECT FROM agent WHERE id=p.id)
         AND l.deleted_at IS NULL AND l.email=$5`,
      [mail.id, person, mail.site_id, mail.record_id, mail.recipient_address],
    );
    return (
      live.rowCount === 1 &&
      mayDo(await rolesAt(db, person, mail.site_id), "setUpWebhooks")
    );
  }
  if (isRequesterMail(mail)) return requesterMayEmail(db, mail);
  const person = mail.recipient_person_id;
  if (
    !person ||
    !mail.record_table ||
    !mail.record_id ||
    !isNotificationKind(mail.event)
  )
    return false;
  // A PM summary (#524) sends while the person can read any of its orders, and
  // the upgrade's while any of its approvals waits for them (`stillTold`).
  const reads =
    mail.event === APPROVAL_UPGRADE_SUMMARY ||
    (mail.event === "pm_work_orders_summary"
      ? (await summaryReadable(db, person, mail.id)).length > 0
      : await canRead(db, person, mail.record_table, mail.record_id));
  if (
    !reads ||
    !(await opensOnWeb(db, person, mail.record_table, mail.site_id)) ||
    !(await stillTold(db, person, mail.id))
  )
    return false;
  if (mail.event === "work_due") {
    const live = await db.query(
      `SELECT 1 FROM notification n
       WHERE n.id = $1 AND n.person_id = $2 AND NOT ${DUE_ROW_GONE}
         AND EXISTS (SELECT 1 FROM notification_item i JOIN hum_event e ON e.id = i.event_id
                     WHERE i.notification_id = n.id
                       AND (e.payload->>'shift_end')::timestamptz > $3)`,
      [mail.id, person, now],
    );
    if ((live.rowCount ?? 0) === 0) return false;
  }
  const to = await emailRecipients(db, mail.event, mail.site_id, [person]);
  return to.get(person) === mail.recipient_address;
}
