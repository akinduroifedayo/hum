import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  choosesEmail,
  effectiveChannels,
  NOTIFICATION_SETTING_KINDS,
  type NotificationChoices,
  type NotificationKind,
  type QuietHours,
  type QuietReason,
  quietReason,
  quietUntil,
  ruleThreeChannels,
  type SiteNotificationDefaults,
  siteChannels,
} from "@hum/session";
import pg, { type Pool } from "pg";
import { actAs, mayDo, rolesAt, rolesOf, siteVisibleTo } from "./access.ts";
import { hasInbox } from "./notification-inbox.ts";
import {
  crewsAt,
  type PersonNotificationSetting,
  personSettings,
  pushQuietOf,
  siteDefaults,
} from "./push-rules.ts";

/**
 * Notification settings (#413, Notifications rules 4 and 5): a person's
 * choices per event, their own quiet hours and the any-hour opt-in, and a
 * site's defaults, which its Admin sets. The inbox is always on. Email
 * stays off until Hum has a mail service (rule 1): until then a save that
 * turns email on is refused.
 */

export interface NotificationSettingEvent {
  kind: NotificationKind;
  /** Always on (rule 4). */
  inbox: true;
  /** What this person gets now. */
  push: boolean;
  email: boolean;
  /** What the site's default gives, for `Reset to site defaults`. */
  site_push: boolean;
  site_email: boolean;
  /** The channels this person chose themselves; null follows the site. */
  chosen: { push?: boolean; email?: boolean } | null;
}

export interface CrewView {
  id: string;
  name: string;
  /** Its shift and hours at the site; null for a crew with no shift. */
  shift: { name: string; start_time: string; end_time: string } | null;
}

export interface MyNotificationSettings {
  version: number;
  /** The site whose defaults and crews this view shows; null with none. */
  site_id: string | null;
  /** Whether Hum has a mail service; without one the Email column is hidden. */
  mail: boolean;
  events: NotificationSettingEvent[];
  quiet: QuietHours | null;
  any_hour_urgent: boolean;
  /** The person's crews at the site; empty: only their own hours apply. */
  crews: CrewView[];
  now: {
    /** Why pushes wait now, or null when they go. */
    quiet: QuietReason | null;
    /** When pushes start again, if it is quiet now. */
    until: string | null;
    /** Unread notifications whose push waited (rule 5). */
    held: number;
  };
}

export interface SiteNotificationDefaultsView {
  site_id: string;
  version: number;
  mail: boolean;
  events: Array<{
    kind: NotificationKind;
    inbox: true;
    push: boolean;
    email: boolean;
    /** Rule 3's push, the starting point. */
    rule_push: boolean;
  }>;
}

export interface MySettingsInput {
  version: number;
  choices: NotificationChoices;
  quiet: QuietHours | null;
  any_hour_urgent: boolean;
}

export interface SiteDefaultsInput {
  version: number;
  defaults: SiteNotificationDefaults;
}

export type NotificationSettingsError = {
  error:
    | "no_inbox"
    | "not_found"
    | "role_refused"
    | "notification_settings_changed"
    | "no_mail"
    | "bad_time_zone";
};

export interface NotificationSettingsService {
  mine(
    personId: string,
    siteId: string | null,
  ): Promise<MyNotificationSettings | NotificationSettingsError>;
  saveMine(
    personId: string,
    siteId: string | null,
    input: MySettingsInput,
  ): Promise<MyNotificationSettings | NotificationSettingsError>;
  siteDefaults(
    personId: string,
    siteId: string,
  ): Promise<SiteNotificationDefaultsView | NotificationSettingsError>;
  saveSiteDefaults(
    personId: string,
    siteId: string,
    input: SiteDefaultsInput,
  ): Promise<SiteNotificationDefaultsView | NotificationSettingsError>;
}

const CHANGED = { error: "notification_settings_changed" } as const;

/** A time zone the browser knows but Postgres doesn't (`+01:00`, `europe/berlin`). */
function isUnknownTimeZone(err: unknown): boolean {
  return (
    err instanceof pg.DatabaseError &&
    err.code === "P0001" &&
    err.message === "notification_setting_time_zone"
  );
}

function isUniqueViolation(err: unknown, constraint: string): boolean {
  return (
    err instanceof pg.DatabaseError &&
    err.code === "23505" &&
    err.constraint === constraint
  );
}

export function createNotificationSettingsService({
  pool,
  now = () => new Date(),
  mail = () => false,
}: {
  pool: Pool;
  now?: () => Date;
  /** Whether Hum has a mail service (Foundation rule 1). None yet. */
  mail?: () => boolean;
}): NotificationSettingsService {
  /** The site the view uses: the one asked for if visible, else their first. */
  async function siteFor(
    personId: string,
    siteId: string | null,
  ): Promise<{ id: string | null } | null> {
    const res = await pool.query<{ id: string }>(
      `SELECT s.id FROM site s
       WHERE ${siteVisibleTo("$1")} AND ($2::uuid IS NULL OR s.id = $2::uuid)
       ORDER BY s.name, s.id LIMIT 1`,
      [personId, siteId],
    );
    const found = res.rows[0];
    if (siteId !== null) return found ? { id: found.id } : null;
    return { id: found?.id ?? null };
  }

  async function inboxOwner(personId: string): Promise<boolean> {
    return hasInbox((await rolesOf(pool, [personId])).get(personId));
  }

  async function readMine(
    personId: string,
    siteId: string | null,
  ): Promise<MyNotificationSettings> {
    const setting = (await personSettings(pool, [personId])).get(
      personId,
    ) as PersonNotificationSetting;
    const site = await siteDefaults(pool, siteId);
    const crews = siteId ? await crewsAt(pool, siteId, [personId]) : null;
    const hasMail = mail();
    const events = NOTIFICATION_SETTING_KINDS.map((kind) => {
      const base = siteChannels(kind, site.defaults);
      const mine = effectiveChannels(
        kind,
        setting.choices,
        site.defaults,
        hasMail,
      );
      const chosen = setting.choices[kind];
      return {
        kind,
        inbox: true as const,
        push: mine.push,
        email: mine.email,
        site_push: base.push,
        site_email: hasMail && base.email,
        chosen: chosen ? { ...chosen } : null,
      };
    });
    const quiet = pushQuietOf(setting, crews, personId);
    const at = now();
    const until = quietUntil(quiet, at);
    const held = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM notification
       WHERE person_id = $1 AND push_held_at IS NOT NULL AND read_at IS NULL`,
      [personId],
    );
    return {
      version: setting.version,
      site_id: siteId,
      mail: hasMail,
      events,
      quiet: setting.own,
      any_hour_urgent: setting.any_hour_urgent,
      crews: (crews?.byPerson.get(personId) ?? []).map((c) => ({
        id: c.id,
        name: c.name,
        shift: c.shift
          ? {
              name: c.shift.name,
              start_time: c.shift.start_time,
              end_time: c.shift.end_time,
            }
          : null,
      })),
      now: {
        quiet: quietReason(quiet, at),
        until: until?.toISOString() ?? null,
        held: held.rows[0]?.n ?? 0,
      },
    };
  }

  async function readSiteDefaults(
    siteId: string,
  ): Promise<SiteNotificationDefaultsView> {
    const site = await siteDefaults(pool, siteId);
    const hasMail = mail();
    return {
      site_id: siteId,
      version: site.version,
      mail: hasMail,
      events: NOTIFICATION_SETTING_KINDS.map((kind) => {
        const channels = siteChannels(kind, site.defaults);
        return {
          kind,
          inbox: true as const,
          push: channels.push,
          email: hasMail && channels.email,
          rule_push: ruleThreeChannels(kind).push,
        };
      }),
    };
  }

  async function adminAt(personId: string, siteId: string) {
    const site = await siteFor(personId, siteId);
    if (!site?.id) return null;
    return { held: await rolesAt(pool, personId, site.id) };
  }

  return {
    async mine(personId, siteId) {
      if (!(await inboxOwner(personId))) return { error: "no_inbox" };
      const site = await siteFor(personId, siteId);
      if (!site) return { error: "not_found" };
      return readMine(personId, site.id);
    },

    async saveMine(personId, siteId, input) {
      if (!(await inboxOwner(personId))) return { error: "no_inbox" };
      const site = await siteFor(personId, siteId);
      if (!site) return { error: "not_found" };
      if (!mail() && choosesEmail(input.choices)) return { error: "no_mail" };
      try {
        const saved = await withActor(pool, personId, async (tx) => {
          const row = await tx.client.query<{ id: string; version: number }>(
            `SELECT id, version FROM person_notification_setting
             WHERE person_id = $1 AND deleted_at IS NULL FOR UPDATE`,
            [personId],
          );
          const existing = row.rows[0];
          if ((existing?.version ?? 0) !== input.version) return false;
          const fields = {
            choices: JSON.stringify(input.choices),
            quiet_from: input.quiet?.from ?? null,
            quiet_to: input.quiet?.to ?? null,
            quiet_time_zone: input.quiet?.time_zone ?? null,
            any_hour_urgent: input.any_hour_urgent,
          };
          if (existing)
            await updateRecord(
              tx,
              "person_notification_setting",
              existing.id,
              fields,
            );
          else
            await createRecord(tx, "person_notification_setting", {
              organisation_id: (
                await tx.client.query<{ organisation_id: string }>(
                  "SELECT organisation_id FROM person WHERE id = $1",
                  [personId],
                )
              ).rows[0]?.organisation_id,
              person_id: personId,
              ...fields,
            });
          return true;
        });
        if (!saved) return CHANGED;
      } catch (err) {
        // Two first saves at once: the first to reach Hum stands.
        if (isUniqueViolation(err, "person_notification_setting_once"))
          return CHANGED;
        if (isUnknownTimeZone(err)) return { error: "bad_time_zone" };
        throw err;
      }
      return readMine(personId, site.id);
    },

    async siteDefaults(personId, siteId) {
      const found = await adminAt(personId, siteId);
      if (!found || !mayDo(found.held, "readSiteRecords"))
        return { error: "not_found" };
      return readSiteDefaults(siteId);
    },

    async saveSiteDefaults(personId, siteId, input) {
      const found = await adminAt(personId, siteId);
      if (!found || !mayDo(found.held, "readSiteRecords"))
        return { error: "not_found" };
      if (!mayDo(found.held, "setNotificationDefaults"))
        return { error: "role_refused" };
      if (!mail() && choosesEmail(input.defaults)) return { error: "no_mail" };
      try {
        const saved = await withActor(pool, personId, async (tx) => {
          const row = await tx.client.query<{ id: string; version: number }>(
            `SELECT id, version FROM site_notification_setting
             WHERE site_id = $1 AND deleted_at IS NULL FOR UPDATE`,
            [siteId],
          );
          const existing = row.rows[0];
          if ((existing?.version ?? 0) !== input.version) return false;
          await actAs(tx, found.held, "setNotificationDefaults");
          const fields = { defaults: JSON.stringify(input.defaults) };
          if (existing)
            await updateRecord(
              tx,
              "site_notification_setting",
              existing.id,
              fields,
            );
          else
            await createRecord(tx, "site_notification_setting", {
              site_id: siteId,
              ...fields,
            });
          return true;
        });
        if (!saved) return CHANGED;
      } catch (err) {
        if (isUniqueViolation(err, "site_notification_setting_once"))
          return CHANGED;
        throw err;
      }
      return readSiteDefaults(siteId);
    },
  };
}
