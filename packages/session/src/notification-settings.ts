import {
  NOTIFICATION_EVENTS,
  type NotificationEvent,
  type NotificationKind,
  tellsPeople,
} from "./notifications.ts";
import { bool, isObject, SessionViewError, str } from "./parse.ts";
import {
  addDays,
  isClock,
  isShiftWorkingOn,
  type SiteShift,
} from "./schedule.ts";

/**
 * Who gets a push or an email, and when (#413, Notifications rules 4 and 5).
 *
 * Each person turns push and email on or off per event; the inbox keeps
 * every notification whatever they choose. A choice they haven't made
 * follows the site's defaults, which an Admin sets, and a default the Admin
 * hasn't set follows rule 3. So changing a default doesn't touch anyone who
 * already chose.
 *
 * A person in a crew gets no pushes while none of their crews at that site
 * is on shift; a person in no crew has no shift-based quiet hours. Anyone
 * can also set quiet hours of their own, and may opt in to Priority 1 and
 * on-the-spot Safety at any hour. A held push stays in the inbox.
 */

/**
 * What came of an approval is one row, `Approved, rejected or reassigned`,
 * kept under the rejection because that alone pushes. Its push switch is for
 * that push; an approval or a reassignment never pushes. The upgrade's summary
 * of approvals goes by `Approvals waiting for me`, push and all.
 */
const settingOf = (kind: NotificationKind): NotificationKind =>
  kind === "approval_approved" || kind === "approval_reassigned"
    ? "approval_rejected"
    : kind === "approval_upgrade_summary"
      ? "approval_waiting"
      : kind;

/** Whether its setting's push switch is for this kind too. */
const pushes = (kind: NotificationKind): boolean =>
  settingOf(kind) !== "approval_rejected" || kind === "approval_rejected";

/** The events a person chooses for: every live event that tells people (rule 4). */
export const NOTIFICATION_SETTING_KINDS: readonly NotificationKind[] = (
  Object.keys(NOTIFICATION_EVENTS) as NotificationKind[]
).filter(
  // Fixture-only purchasing must not expose preferences on live sites (#1110).
  (kind) =>
    tellsPeople(kind) &&
    settingOf(kind) === kind &&
    kind !== "purchase_request_needs_approval" &&
    kind !== "purchase_plan_changed",
);

/** Events the any-hour opt-in lets through quiet hours and off shifts (rule 5). */
export const ANY_HOUR_KINDS: readonly NotificationKind[] = [
  "priority_one_created",
  "safety_on_the_spot",
];

export function isNotificationSettingKind(
  value: unknown,
): value is NotificationKind {
  return (
    typeof value === "string" &&
    (NOTIFICATION_SETTING_KINDS as readonly string[]).includes(value)
  );
}

export interface Channels {
  push: boolean;
  email: boolean;
}

/** A person's own choice for one event: the channels they set. */
export type ChannelChoice = Partial<Channels>;
export type NotificationChoices = Partial<
  Record<NotificationKind, ChannelChoice>
>;
/** A site's defaults, as its Admin set them. */
/** Clear just one override. The other channel may be hidden at this site. */
export function followSiteChannel(
  choices: NotificationChoices,
  kind: NotificationKind,
  channel: keyof Channels,
): NotificationChoices {
  const next = { ...choices };
  const row = { ...choices[kind] };
  delete row[channel];
  if (row.push === undefined && row.email === undefined) delete next[kind];
  else next[kind] = row;
  return next;
}

export type SiteNotificationDefaults = Partial<
  Record<NotificationKind, Channels>
>;

/** Rule 3's channels: push where it says push, email off for every event. */
export function ruleThreeChannels(kind: NotificationKind): Channels {
  const event: NotificationEvent = NOTIFICATION_EVENTS[kind];
  return { push: event.channels.push, email: false };
}

/** What a person gets who hasn't chosen: the site's default, else rule 3's. */
export function siteChannels(
  kind: NotificationKind,
  defaults: SiteNotificationDefaults,
): Channels {
  const base = defaults[settingOf(kind)] ?? ruleThreeChannels(kind);
  return pushes(kind) ? base : { ...base, push: false };
}

/** Events that email only when the person turned Email on themselves, never from a site default (#748 ruling). */
const OWN_EMAIL_ONLY: ReadonlySet<NotificationKind> = new Set(["work_due"]);

/**
 * The channels one notification goes out on. Email only where there is a
 * mail service (rule 1), and for due work only on the person's own choice;
 * the inbox always.
 */
export function effectiveChannels(
  kind: NotificationKind,
  choices: NotificationChoices,
  defaults: SiteNotificationDefaults,
  mail: boolean,
): Channels {
  const base = siteChannels(kind, defaults);
  const chosen = choices[settingOf(kind)] ?? {};
  return {
    push: pushes(kind) && (chosen.push ?? base.push),
    email:
      mail &&
      (OWN_EMAIL_ONLY.has(kind)
        ? chosen.email === true
        : (chosen.email ?? base.email)),
  };
}

function isChannelChoice(value: unknown): value is ChannelChoice {
  if (!isObject(value)) return false;
  const keys = Object.keys(value);
  return (
    keys.length > 0 &&
    keys.every(
      (k) => (k === "push" || k === "email") && typeof value[k] === "boolean",
    )
  );
}

/** A person's choices as sent: settable events, each with push and/or email. */
export function parseNotificationChoices(
  value: unknown,
): NotificationChoices | null {
  if (!isObject(value)) return null;
  const out: NotificationChoices = {};
  for (const [kind, choice] of Object.entries(value)) {
    if (!isNotificationSettingKind(kind) || !isChannelChoice(choice))
      return null;
    out[kind] = { ...choice };
  }
  return out;
}

/** A site's defaults as sent: settable events, each with both channels. */
export function parseSiteNotificationDefaults(
  value: unknown,
): SiteNotificationDefaults | null {
  if (!isObject(value)) return null;
  const out: SiteNotificationDefaults = {};
  for (const [kind, channels] of Object.entries(value)) {
    if (
      !isNotificationSettingKind(kind) ||
      !isObject(channels) ||
      Object.keys(channels).length !== 2 ||
      typeof channels.push !== "boolean" ||
      typeof channels.email !== "boolean"
    )
      return null;
    out[kind] = { push: channels.push, email: channels.email };
  }
  return out;
}

/**
 * Whether saving `next` over `before` turns email on for an event it was off
 * for. Choices are one object for the organisation; a site without mail
 * refuses only this, so email chosen at a site with mail survives a save
 * made where mail is hidden.
 */
export function turnsEmailOn(
  before: NotificationChoices,
  next: NotificationChoices,
): boolean {
  return NOTIFICATION_SETTING_KINDS.some(
    (kind) => next[kind]?.email === true && before[kind]?.email !== true,
  );
}

/** Whether a choice or default turns email on anywhere. */
export function choosesEmail(
  value: NotificationChoices | SiteNotificationDefaults,
): boolean {
  return Object.values(value).some((c) => c?.email === true);
}

/** A person's own quiet hours: `from` up to `to`, in their own time zone. */
export interface QuietHours {
  /** `HH:MM`. */
  from: string;
  /** `HH:MM`; earlier than `from`, the hours run past midnight. */
  to: string;
  /** An IANA time zone, where the person set them. */
  time_zone: string;
}

export function isTimeZone(value: unknown): value is string {
  if (typeof value !== "string" || value === "" || value.length > 64)
    return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export function parseQuietHours(value: unknown): QuietHours | null {
  if (!isObject(value)) return null;
  const { from, to, time_zone } = value;
  if (Object.keys(value).length !== 3) return null;
  if (!isClock(from) || !isClock(to) || from === to || !isTimeZone(time_zone))
    return null;
  return { from, to, time_zone };
}

const formatters = new Map<string, Intl.DateTimeFormat>();

/** The calendar day and `HH:MM` it is at an instant in a time zone. */
export function localClock(
  at: Date,
  timeZone: string,
): { day: string; clock: string } {
  let format = formatters.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    formatters.set(timeZone, format);
  }
  const parts: Record<string, string> = {};
  for (const part of format.formatToParts(at)) parts[part.type] = part.value;
  return {
    day: `${parts.year}-${parts.month}-${parts.day}`,
    clock: `${parts.hour}:${parts.minute}`,
  };
}

/** Whether `clock` falls in `from` up to `to`, which may run past midnight. */
export function inClockRange(clock: string, from: string, to: string): boolean {
  if (from === to) return false;
  return from < to ? clock >= from && clock < to : clock >= from || clock < to;
}

export type CrewShift = Pick<
  SiteShift,
  | "start_time"
  | "end_time"
  | "rotation_kind"
  | "days_of_week"
  | "cycle_pattern"
  | "effective_on"
>;

/**
 * Whether a shift is on at a site's day and time. A shift belongs to the day
 * it begins, so a night shift that began yesterday is on until its end today.
 */
export function shiftOnAt(
  shift: CrewShift,
  day: string,
  clock: string,
): boolean {
  const { start_time: start, end_time: end } = shift;
  if (start === end) return isShiftWorkingOn(shift, day);
  if (start < end)
    return isShiftWorkingOn(shift, day) && clock >= start && clock < end;
  return (
    (isShiftWorkingOn(shift, day) && clock >= start) ||
    (isShiftWorkingOn(shift, addDays(day, -1)) && clock < end)
  );
}

/** What decides whether one person's pushes from one site wait right now. */
export interface PushQuiet {
  /** Their own quiet hours, if they set any. */
  own: QuietHours | null;
  /**
   * The shifts of their crews at the site and its time zone; null when they
   * are in no crew there with a shift (no shift-based quiet hours).
   */
  crews: { shifts: readonly CrewShift[]; time_zone: string } | null;
  /** Their opt-in to Priority 1 and on-the-spot Safety at any hour. */
  any_hour_urgent: boolean;
}

export type QuietReason = "off_shift" | "own_hours";

/** Why pushes wait at `now`: off shift first, then the person's own hours. */
export function quietReason(
  quiet: Omit<PushQuiet, "any_hour_urgent">,
  now: Date,
): QuietReason | null {
  if (quiet.crews) {
    const { day, clock } = localClock(now, quiet.crews.time_zone);
    if (!quiet.crews.shifts.some((s) => shiftOnAt(s, day, clock)))
      return "off_shift";
  }
  if (quiet.own) {
    const { clock } = localClock(now, quiet.own.time_zone);
    if (inClockRange(clock, quiet.own.from, quiet.own.to)) return "own_hours";
  }
  return null;
}

/** Whether a push of this event waits in the inbox instead of going now. */
export function pushHeld(
  kind: NotificationKind,
  quiet: PushQuiet,
  now: Date,
): boolean {
  if (quiet.any_hour_urgent && ANY_HOUR_KINDS.includes(kind)) return false;
  return quietReason(quiet, now) !== null;
}

/** How far ahead `quietUntil` looks: a crew's longest run of days off fits. */
export const QUIET_LOOKAHEAD_MINUTES = 29 * 24 * 60;

const MINUTE = 60_000;
const clockMinutes = (clock: string) =>
  Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));

/**
 * The next minute after `at` when the clock in `timeZone` reads one of
 * `clocks`. Across a daylight-saving change the jump can miss; then it
 * walks there minute by minute.
 */
function nextClock(at: Date, timeZone: string, clocks: readonly string[]) {
  const now = clockMinutes(localClock(at, timeZone).clock);
  let best: { at: Date; clock: string } | null = null;
  for (const clock of clocks) {
    const ahead = (clockMinutes(clock) - now + 1440) % 1440 || 1440;
    const next = new Date(at.getTime() + ahead * MINUTE);
    if (!best || next < best.at) best = { at: next, clock };
  }
  if (!best || localClock(best.at, timeZone).clock === best.clock)
    return best?.at ?? null;
  for (let m = 1; m <= 1500; m++) {
    const step = new Date(at.getTime() + m * MINUTE);
    if (clocks.includes(localClock(step, timeZone).clock)) return step;
  }
  return null;
}

/**
 * When pushes start again: the first minute after `now` that is neither off
 * shift nor in the person's own hours. Null when it isn't quiet now, or
 * stays quiet past the lookahead. It looks only where quiet can change: a
 * shift's start or end, a new day at the site, or the ends of own hours.
 */
export function quietUntil(
  quiet: Omit<PushQuiet, "any_hour_urgent">,
  now: Date,
): Date | null {
  if (quietReason(quiet, now) === null) return null;
  const limit = now.getTime() + QUIET_LOOKAHEAD_MINUTES * MINUTE;
  let at = new Date(Math.floor(now.getTime() / MINUTE) * MINUTE);
  const crews = quiet.crews;
  const own = quiet.own;
  const crewClocks = crews
    ? ["00:00", ...crews.shifts.flatMap((s) => [s.start_time, s.end_time])]
    : [];
  while (at.getTime() < limit) {
    const steps = [
      crews ? nextClock(at, crews.time_zone, crewClocks) : null,
      own ? nextClock(at, own.time_zone, [own.from, own.to]) : null,
    ].filter((d): d is Date => d !== null);
    if (steps.length === 0) return null;
    at = new Date(Math.min(...steps.map((d) => d.getTime())));
    if (at.getTime() > limit) return null;
    if (quietReason(quiet, at) === null) return at;
  }
  return null;
}

export interface NotificationSettingEvent {
  kind: NotificationKind;
  /** Always on (rule 4). */
  inbox: true;
  /** What this person gets now. */
  push: boolean;
  email: boolean;
  /**
   * What the site's default gives a person who hasn't chosen, for `Reset to
   * site defaults` and the switches: due work's email is off until they
   * turn it on themselves.
   */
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

export const pushModes = ["fetch", "sealed", "off"] as const;
export type PushMode = (typeof pushModes)[number];

export function isPushMode(value: unknown): value is PushMode {
  return (pushModes as readonly unknown[]).includes(value);
}

export function notificationSettingChannels(
  mail: boolean,
  pushMode?: PushMode | null,
): Array<keyof Channels> {
  const channels: Array<keyof Channels> = [];
  if (pushMode !== "off") channels.push("push");
  if (mail) channels.push("email");
  return channels;
}

export interface MyNotificationSettings {
  version: number;
  /** The site whose defaults and crews this view shows; null with none. */
  site_id: string | null;
  /** Whether Hum has a mail service; without one the Email column is hidden. */
  mail: boolean;
  /** The self-hosted server mode, when this server reports one. */
  push_mode: PushMode | null;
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

export function parseNotificationSettingsError(body: unknown) {
  if (!isObject(body)) return null;
  switch (body.error) {
    case "bad_request":
    case "signed_out":
    case "session_ended":
    case "no_inbox":
    case "not_found":
    case "role_refused":
    case "notification_settings_changed":
    case "no_mail":
    case "bad_time_zone":
      return { error: body.error };
    default:
      return null;
  }
}

function object(value: unknown): Record<string, unknown> {
  if (!isObject(value)) throw new SessionViewError("Expected settings object");
  return value;
}

function count(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
    throw new SessionViewError("Expected settings count");
  return value;
}

function eventChannels(event: Record<string, unknown>) {
  if (!isNotificationSettingKind(event.kind) || event.inbox !== true)
    throw new SessionViewError("Expected notification settings event");
  return {
    kind: event.kind,
    inbox: true as const,
    push: bool(event.push, "push"),
    email: bool(event.email, "email"),
  };
}

export function parseMyNotificationSettings(
  body: unknown,
): MyNotificationSettings {
  const view = object(body);
  const now = object(view.now);
  const quiet = view.quiet === null ? null : parseQuietHours(view.quiet);
  const pushMode = view.push_mode ?? null;
  if (
    (pushMode !== null && !isPushMode(pushMode)) ||
    !Array.isArray(view.events) ||
    !Array.isArray(view.crews) ||
    (view.quiet !== null && quiet === null) ||
    (now.quiet !== null &&
      now.quiet !== "off_shift" &&
      now.quiet !== "own_hours") ||
    (now.until !== null &&
      (typeof now.until !== "string" ||
        !Number.isFinite(Date.parse(now.until))))
  ) {
    throw new SessionViewError("Invalid notification settings");
  }
  return {
    site_id: view.site_id === null ? null : str(view.site_id, "site_id"),
    version: count(view.version),
    mail: bool(view.mail, "mail"),
    push_mode: pushMode,
    events: view.events.map((value: unknown) => {
      const event = object(value);
      if (event.chosen !== null && !isChannelChoice(event.chosen))
        throw new SessionViewError("Invalid notification choices");
      return {
        ...eventChannels(event),
        site_push: bool(event.site_push, "site_push"),
        site_email: bool(event.site_email, "site_email"),
        chosen: event.chosen,
      };
    }),
    quiet,
    any_hour_urgent: bool(view.any_hour_urgent, "any_hour_urgent"),
    crews: view.crews.map((value: unknown) => {
      const crew = object(value);
      const shift = crew.shift === null ? null : object(crew.shift);
      return {
        id: str(crew.id, "crew.id"),
        name: str(crew.name, "crew.name"),
        shift: shift
          ? {
              name: str(shift.name, "shift.name"),
              start_time: str(shift.start_time, "shift.start_time"),
              end_time: str(shift.end_time, "shift.end_time"),
            }
          : null,
      };
    }),
    now: { quiet: now.quiet, until: now.until, held: count(now.held) },
  };
}

export function parseSiteNotificationView(
  body: unknown,
): SiteNotificationDefaultsView {
  const view = object(body);
  if (!Array.isArray(view.events))
    throw new SessionViewError("Expected settings events");
  return {
    site_id: str(view.site_id, "site_id"),
    version: count(view.version),
    mail: bool(view.mail, "mail"),
    events: view.events.map((value: unknown) => {
      const event = object(value);
      return {
        ...eventChannels(event),
        rule_push: bool(event.rule_push, "rule_push"),
      };
    }),
  };
}

export function myNotificationDraft(
  view: MyNotificationSettings,
): MySettingsInput {
  const choices: NotificationChoices = {};
  for (const event of view.events) {
    if (event.chosen) choices[event.kind] = event.chosen;
  }
  return {
    version: view.version,
    choices,
    quiet: view.quiet,
    any_hour_urgent: view.any_hour_urgent,
  };
}

export function notificationDraftChanged(
  view: MyNotificationSettings,
  draft: MySettingsInput,
): boolean {
  return (
    view.any_hour_urgent !== draft.any_hour_urgent ||
    view.quiet?.from !== draft.quiet?.from ||
    view.quiet?.to !== draft.quiet?.to ||
    view.quiet?.time_zone !== draft.quiet?.time_zone ||
    view.events.some(
      ({ kind, chosen }) =>
        draft.choices[kind]?.push !== chosen?.push ||
        draft.choices[kind]?.email !== chosen?.email,
    )
  );
}

export function notificationSettingsPath(site: string): string {
  return `/api/notification-settings?site=${encodeURIComponent(site)}`;
}
