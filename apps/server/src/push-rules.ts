import {
  type CrewShift,
  effectiveChannels,
  type NotificationChoices,
  type NotificationKind,
  type PushQuiet,
  pushHeld,
  type QuietHours,
  type SiteNotificationDefaults,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { crewOnShiftAt } from "./shift-instants.ts";

/**
 * Reads what decides a push (#413, Notifications rules 4 and 5): a
 * person's choices and quiet hours, the site's defaults and the shifts of
 * the person's crews there. The dispatcher and the settings screens share
 * these readers, so both say the same thing.
 */

type Db = Pool | PoolClient;

export interface PersonNotificationSetting {
  id: string | null;
  version: number;
  choices: NotificationChoices;
  own: QuietHours | null;
  any_hour_urgent: boolean;
}

const NO_SETTING: PersonNotificationSetting = {
  id: null,
  version: 0,
  choices: {},
  own: null,
  any_hour_urgent: false,
};

export async function personSettings(
  db: Db,
  personIds: readonly string[],
): Promise<Map<string, PersonNotificationSetting>> {
  const res = await db.query<{
    id: string;
    person_id: string;
    version: number;
    choices: NotificationChoices;
    quiet_from: string | null;
    quiet_to: string | null;
    quiet_time_zone: string | null;
    any_hour_urgent: boolean;
  }>(
    `SELECT id, person_id, version, choices, quiet_from, quiet_to, quiet_time_zone,
            any_hour_urgent
     FROM person_notification_setting
     WHERE person_id = ANY($1::uuid[]) AND deleted_at IS NULL`,
    [personIds],
  );
  const out = new Map<string, PersonNotificationSetting>();
  for (const id of personIds) out.set(id, NO_SETTING);
  for (const row of res.rows)
    out.set(row.person_id, {
      id: row.id,
      version: row.version,
      choices: row.choices,
      own:
        row.quiet_from && row.quiet_to && row.quiet_time_zone
          ? {
              from: row.quiet_from,
              to: row.quiet_to,
              time_zone: row.quiet_time_zone,
            }
          : null,
      any_hour_urgent: row.any_hour_urgent,
    });
  return out;
}

export interface SiteNotificationSetting {
  id: string | null;
  version: number;
  defaults: SiteNotificationDefaults;
}

export async function siteDefaults(
  db: Db,
  siteId: string | null,
): Promise<SiteNotificationSetting> {
  if (siteId === null) return { id: null, version: 0, defaults: {} };
  const res = await db.query<SiteNotificationSetting>(
    `SELECT id, version, defaults FROM site_notification_setting
     WHERE site_id = $1 AND deleted_at IS NULL`,
    [siteId],
  );
  return res.rows[0] ?? { id: null, version: 0, defaults: {} };
}

export interface PersonCrew {
  id: string;
  name: string;
  shift: (CrewShift & { name: string }) | null;
}

export interface SiteCrews {
  time_zone: string;
  /** Each person's live crews at the site, by name. */
  byPerson: Map<string, PersonCrew[]>;
}

/** The live crews at a site that hold these people, with their live shifts. */
export async function crewsAt(
  db: Db,
  siteId: string,
  personIds: readonly string[],
): Promise<SiteCrews> {
  const res = await db.query<{
    time_zone: string;
    person_id: string | null;
    crew_id: string | null;
    crew_name: string | null;
    shift_name: string | null;
    start_time: string | null;
    end_time: string | null;
    rotation_kind: "weekly" | "cycle" | null;
    days_of_week: number[] | null;
    cycle_pattern: boolean[] | null;
    effective_on: string | null;
  }>(
    `SELECT s.time_zone, m.person_id, c.id AS crew_id, c.name AS crew_name,
            sh.name AS shift_name, sh.start_time, sh.end_time, sh.rotation_kind,
            sh.days_of_week, sh.cycle_pattern, sh.effective_on::text AS effective_on
     FROM site s
     LEFT JOIN site_crew c ON c.site_id = s.id AND c.deleted_at IS NULL
                          AND c.archived_at IS NULL
     LEFT JOIN LATERAL (SELECT value AS person_id FROM jsonb_array_elements_text(c.member_ids)) m
       ON m.person_id = ANY($2::text[])
     LEFT JOIN site_shift sh ON sh.id = c.shift_id AND sh.deleted_at IS NULL
                            AND sh.archived_at IS NULL
     WHERE s.id = $1
     ORDER BY c.name, c.id`,
    [siteId, personIds],
  );
  const byPerson = new Map<string, PersonCrew[]>();
  for (const row of res.rows) {
    if (!row.person_id || !row.crew_id || !row.crew_name) continue;
    const crews = byPerson.get(row.person_id) ?? [];
    crews.push({
      id: row.crew_id,
      name: row.crew_name,
      shift:
        row.shift_name &&
        row.start_time &&
        row.end_time &&
        row.rotation_kind &&
        row.effective_on
          ? {
              name: row.shift_name,
              start_time: row.start_time,
              end_time: row.end_time,
              rotation_kind: row.rotation_kind,
              days_of_week: row.days_of_week,
              cycle_pattern: row.cycle_pattern,
              effective_on: row.effective_on,
            }
          : null,
    });
    byPerson.set(row.person_id, crews);
  }
  return { time_zone: res.rows[0]?.time_zone ?? "UTC", byPerson };
}

/**
 * What rule 5 needs for one person at one site. A person whose crews there
 * have no shift is treated as in no crew: there is no shift to be off.
 */
export function pushQuietOf(
  setting: PersonNotificationSetting,
  crews: SiteCrews | null,
  personId: string,
): PushQuiet {
  const shifts = (crews?.byPerson.get(personId) ?? []).flatMap((c) =>
    c.shift ? [c.shift] : [],
  );
  return {
    own: setting.own,
    crews:
      crews && shifts.length > 0
        ? { shifts, time_zone: crews.time_zone }
        : null,
    any_hour_urgent: setting.any_hour_urgent,
  };
}

export type PushDecision = "push" | "held" | "off";

/**
 * For each person newly told of one event at one site: push it now, hold
 * it in the inbox (off shift or quiet hours), or not push at all (their
 * choice, else the site default, else rule 3). Due-work shifts use the same
 * instant boundaries as the due-work sweep, including the DST fold.
 */
export async function pushDecisions(
  db: Db,
  kind: NotificationKind,
  siteId: string | null,
  personIds: readonly string[],
  now: Date,
): Promise<Map<string, PushDecision>> {
  const out = new Map<string, PushDecision>();
  if (personIds.length === 0) return out;
  // One after another: inside the dispatcher's transaction they share a client.
  const settings = await personSettings(db, personIds);
  const site = await siteDefaults(db, siteId);
  const crews = siteId ? await crewsAt(db, siteId, personIds) : null;
  for (const person of personIds) {
    const setting = settings.get(person) ?? NO_SETTING;
    const channels = effectiveChannels(
      kind,
      setting.choices,
      site.defaults,
      false,
    );
    if (!channels.push) {
      out.set(person, "off");
      continue;
    }
    const quiet = pushQuietOf(setting, crews, person);
    const held =
      kind === "work_due" && quiet.crews
        ? !crewOnShiftAt(quiet.crews.shifts, now, quiet.crews.time_zone) ||
          pushHeld(kind, { ...quiet, crews: null }, now)
        : pushHeld(kind, quiet, now);
    out.set(person, held ? "held" : "push");
  }
  return out;
}

/** Whether a site has a mail service set up (#684, Notifications rule 1). */
export async function siteHasMail(db: Db, siteId: string): Promise<boolean> {
  const mail = await db.query(
    "SELECT 1 FROM site_mail_setting WHERE site_id = $1 AND deleted_at IS NULL",
    [siteId],
  );
  return (mail.rowCount ?? 0) > 0;
}

/**
 * Who of the people newly told of one event at one site gets an email
 * (#413, Notifications rules 4 and 8), with the address to send to: the
 * site has a mail service, the person's choice, else the site default, says
 * email (rule 3 never does), and they sign in with an email. Quiet hours and
 * shifts hold pushes only; an email waits in the mailbox by itself.
 */
export async function emailRecipients(
  db: Db,
  kind: NotificationKind,
  siteId: string,
  personIds: readonly string[],
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (personIds.length === 0) return out;
  if (!(await siteHasMail(db, siteId))) return out;
  const settings = await personSettings(db, personIds);
  const site = await siteDefaults(db, siteId);
  const logins = await db.query<{ person_id: string; email: string }>(
    `SELECT person_id, email FROM login
     WHERE person_id = ANY($1::uuid[]) AND deleted_at IS NULL`,
    [personIds],
  );
  const emailOf = new Map(logins.rows.map((r) => [r.person_id, r.email]));
  for (const person of personIds) {
    const email = emailOf.get(person);
    const setting = settings.get(person) ?? NO_SETTING;
    if (
      email &&
      effectiveChannels(kind, setting.choices, site.defaults, true).email
    )
      out.set(person, email);
  }
  return out;
}
