import { randomUUID } from "node:crypto";
import type { IssuedLink } from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { hashToken } from "./auth.ts";
import { enqueueMail } from "./mail-delivery.ts";
import type { DueMail } from "./mail-dispatch.ts";
import { accountEmail } from "./mail-templates.ts";

/**
 * Account email (#413, Foundation rule 1): once a site has a mail service,
 * the invite or reset link an Admin copies is also emailed. People queue it
 * in the transaction that writes the link, so a rolled-back change sends
 * nothing; a newer link clears any older one still queued; and just before
 * sending, `accountLinkLive` asks whether the link still works.
 */

/** What the server needs to email links: the mail key and Hum's web address. */
export interface AccountMail {
  secretKey: Buffer;
  /** `HUM_PUBLIC_URL`, as `webAddress` reads it. */
  publicUrl: string;
}

/** The first of `sites`, in their order, with a mail service set up. */
export async function firstSiteWithMail(
  db: PoolClient,
  sites: readonly string[],
): Promise<string | null> {
  if (sites.length === 0) return null;
  const { rows } = await db.query<{ site_id: string }>(
    `SELECT site_id FROM site_mail_setting
     WHERE site_id = ANY($1::uuid[]) AND deleted_at IS NULL`,
    [sites],
  );
  const withMail = new Set(rows.map((r) => r.site_id));
  return sites.find((site) => withMail.has(site)) ?? null;
}

/** Queues the link to the person through the site's mail service; false when the site has none. */
export async function queueAccountEmail(
  db: PoolClient,
  mail: AccountMail,
  to: {
    siteId: string;
    personId: string;
    actorId: string;
    address: string;
    link: IssuedLink;
  },
): Promise<boolean> {
  const place = (
    await db.query<{
      site_name: string;
      organisation_name: string;
      actor_name: string;
    }>(
      `SELECT s.name AS site_name, o.name AS organisation_name, a.name AS actor_name
       FROM site s JOIN organisation o ON o.id = s.organisation_id
       JOIN person a ON a.id = $2 AND a.organisation_id = o.id
       WHERE s.id = $1`,
      [to.siteId, to.actorId],
    )
  ).rows[0];
  if (!place) return false;
  return enqueueMail(db, mail.secretKey, {
    id: randomUUID(),
    siteId: to.siteId,
    event: to.link.kind === "invite" ? "invite" : "password_reset",
    recipientPersonId: to.personId,
    recipientAddress: to.address,
    linkHash: hashToken(to.link.token),
    message: accountEmail({
      kind: to.link.kind,
      organisationName: place.organisation_name,
      siteName: place.site_name,
      actorName: place.actor_name,
      linkUrl: `${mail.publicUrl}/${to.link.kind}/${to.link.token}`,
    }),
  });
}

/**
 * A new link ends the old one, so an email still waiting with the old link
 * would only send a dead link: it never sends, and its sealed message goes.
 * As the dispatcher does for a send it may no longer make, an earlier failed
 * attempt stays visible in the delivery log.
 */
export async function dropAccountMail(
  db: PoolClient,
  personId: string,
): Promise<void> {
  await db.query(
    `UPDATE mail_queue q SET next_attempt_at = NULL, payload_ciphertext = NULL
     FROM mail_delivery d
     WHERE q.delivery_id = d.id AND d.recipient_person_id = $1
       AND d.event IN ('invite', 'password_reset')
       AND (d.outcome IS NULL OR d.outcome = 'failed')
       AND q.next_attempt_at IS NOT NULL`,
    [personId],
  );
}

/**
 * Asked just before an account email is sent: the person's access hasn't
 * ended (a guest's end date included), and the link the email carries is
 * still their unexpired link, at the address it was queued for. The queue
 * keeps that link's hash, never the link. A link used, cleared or replaced
 * since then sends nothing, even an email that was mid-send when a newer
 * link was issued and now comes back to retry.
 */
export async function accountLinkLive(
  db: Pool | PoolClient,
  mail: DueMail,
): Promise<boolean> {
  if (!mail.recipient_person_id) return false;
  const kind = mail.event === "invite" ? "invite" : "reset";
  const live = await db.query(
    `SELECT 1 FROM login l JOIN person p ON p.id = l.person_id
     JOIN mail_queue q ON q.delivery_id = $4 AND q.link_hash = l.link_hash
     WHERE l.person_id = $1 AND l.email = $2 AND l.link_kind = $3
       AND l.link_expires_at > clock_timestamp()
       AND l.deleted_at IS NULL AND p.deleted_at IS NULL AND p.access_ended_at IS NULL
       AND NOT EXISTS (
         SELECT 1 FROM site_guest g WHERE g.person_id = p.id
           AND (g.ended_reason IS NOT NULL OR clock_timestamp() >= hum_guest_ends_at(g)))`,
    [mail.recipient_person_id, mail.recipient_address, kind, mail.id],
  );
  return (live.rowCount ?? 0) > 0;
}
