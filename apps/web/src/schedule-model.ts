import {
  addDays,
  type CrewInput,
  crewLeadChoices,
  crewProblem,
  dayLabel,
  dayWithYear,
  isoWeekday,
  liveCrews,
  liveShifts,
  mayHere,
  namesOf,
  normaliseShift,
  type PreviewDay,
  type RotationKind,
  rotationSummary,
  type ScheduleField,
  type ScheduleProblem,
  type Session,
  type ShiftInput,
  type SiteCrew,
  type SitePerson,
  type SiteShift,
  shiftHoursLabel,
  shiftPreviewDays,
  shiftProblem,
  siteWorkers,
} from "@hum/session";
import type { ScheduleFailure } from "./schedule-api.ts";
import { scheduleCopy as words } from "./schedule-copy.ts";

/**
 * Settings › Crews & shifts at the open site: everyone there reads it, and a
 * Planner, Supervisor, Manager or Admin edits it (#157 role row).
 */
export function crewsAccess(session: Session): "edit" | "read" | null {
  if (mayHere(session, "editCrewsAndShifts")) return "edit";
  return mayHere(session, "readSiteRecords") ? "read" : null;
}

/** A shift form as typed: both rotation kinds kept, so switching back loses nothing. */
export interface ShiftDraft {
  name: string;
  start_time: string;
  end_time: string;
  rotation_kind: RotationKind;
  days: number[];
  pattern: boolean[];
  effective_on: string;
}

export function emptyShiftDraft(today: string): ShiftDraft {
  return {
    name: "",
    start_time: "06:00",
    end_time: "14:00",
    rotation_kind: "weekly",
    days: [1, 2, 3, 4, 5],
    pattern: [true, true, true, true, false, false, false, false],
    effective_on: today,
  };
}

export function draftOfShift(shift: SiteShift): ShiftDraft {
  return {
    name: shift.name,
    start_time: shift.start_time,
    end_time: shift.end_time,
    rotation_kind: shift.rotation_kind,
    days: shift.days_of_week ?? [1, 2, 3, 4, 5],
    pattern: shift.cycle_pattern ?? [
      true,
      true,
      true,
      true,
      false,
      false,
      false,
      false,
    ],
    effective_on: shift.effective_on,
  };
}

/** What `Save` sends: only the chosen rotation's field, days sorted. */
export function shiftInputOf(draft: ShiftDraft): ShiftInput {
  return normaliseShift({
    name: draft.name,
    start_time: draft.start_time,
    end_time: draft.end_time,
    rotation_kind: draft.rotation_kind,
    days_of_week: draft.rotation_kind === "weekly" ? draft.days : null,
    cycle_pattern: draft.rotation_kind === "cycle" ? draft.pattern : null,
    effective_on: draft.effective_on,
  });
}

/** Only what differs from the saved shift, for its PATCH. */
export function shiftChanges(
  draft: ShiftDraft,
  shift: SiteShift,
): Partial<ShiftInput> {
  const input = shiftInputOf(draft);
  return Object.fromEntries(
    Object.entries(input).filter(
      ([k, v]) =>
        JSON.stringify(shift[k as keyof SiteShift]) !== JSON.stringify(v),
    ),
  ) as Partial<ShiftInput>;
}

export function toggleDay(draft: ShiftDraft, day: number): ShiftDraft {
  const days = draft.days.includes(day)
    ? draft.days.filter((d) => d !== day)
    : [...draft.days, day].sort((a, b) => a - b);
  return { ...draft, days };
}

export function setCycleDay(
  draft: ShiftDraft,
  index: number,
  on: boolean,
): ShiftDraft {
  return {
    ...draft,
    pattern: draft.pattern.map((was, i) => (i === index ? on : was)),
  };
}

export function addCycleDay(draft: ShiftDraft): ShiftDraft {
  return { ...draft, pattern: [...draft.pattern, false] };
}

export function removeCycleDay(draft: ShiftDraft): ShiftDraft {
  return { ...draft, pattern: draft.pattern.slice(0, -1) };
}

export type ShiftErrors = Partial<Record<ScheduleField, string>>;

function problemText(field: ScheduleField, problem: ScheduleProblem): string {
  switch (problem) {
    case "blank":
      return words.problems.name_blank;
    case "too_long":
      return words.problems.name_too_long;
    case "not_time":
      return words.problems.time;
    case "same_time":
      return words.problems.same_time;
    case "no_days":
      return words.problems.no_days;
    case "cycle_length":
      return words.problems.cycle_length;
    case "no_on_day":
      return words.problems.no_on_day;
    case "not_day":
      return words.problems.not_day;
    case "duplicate":
      if (field === "member_ids") return words.problems.duplicate;
      return field === "lead_ids"
        ? words.problems.lead_duplicate
        : words.problems.other;
  }
}

/** The first problem in the form, beside its field. */
export function shiftErrors(draft: ShiftDraft): ShiftErrors {
  const found = shiftProblem(shiftInputOf(draft));
  return found
    ? { [found.field]: problemText(found.field, found.problem) }
    : {};
}

export interface CrewDraft {
  name: string;
  shift_id: string | null;
  member_ids: string[];
  lead_ids: string[];
}

export function emptyCrewDraft(): CrewDraft {
  return { name: "", shift_id: null, member_ids: [], lead_ids: [] };
}

export function draftOfCrew(crew: SiteCrew): CrewDraft {
  return {
    name: crew.name,
    shift_id: crew.shift_id,
    member_ids: [...crew.member_ids],
    lead_ids: [...(crew.lead_ids ?? [])],
  };
}

export function crewInputOf(draft: CrewDraft): CrewInput {
  return {
    name: draft.name.trim(),
    shift_id: draft.shift_id,
    member_ids: draft.member_ids,
    lead_ids: draft.lead_ids,
  };
}

export function crewChanges(
  draft: CrewDraft,
  crew: SiteCrew,
): Partial<CrewInput> {
  const input = crewInputOf(draft);
  const saved = { ...crew, lead_ids: crew.lead_ids ?? [] };
  return Object.fromEntries(
    Object.entries(input).filter(
      ([k, v]) =>
        JSON.stringify(saved[k as keyof SiteCrew]) !== JSON.stringify(v),
    ),
  ) as Partial<CrewInput>;
}

const toggled = (ids: readonly string[], id: string): string[] =>
  ids.includes(id) ? ids.filter((each) => each !== id) : [...ids, id];

/** Taking someone off the crew also stops them leading it. */
export function toggleMember(draft: CrewDraft, personId: string): CrewDraft {
  const member_ids = toggled(draft.member_ids, personId);
  return {
    ...draft,
    member_ids,
    lead_ids: draft.lead_ids.filter(
      (id) => id !== personId || member_ids.includes(id),
    ),
  };
}

export function toggleLead(draft: CrewDraft, personId: string): CrewDraft {
  return { ...draft, lead_ids: toggled(draft.lead_ids, personId) };
}

export interface LeadChoice {
  id: string;
  name: string;
  /** False for a saved lead who can't lead now, listed so they can be cleared. */
  eligible: boolean;
}

/** The draft's members who may lead, then saved leads who no longer may. */
export function leadChoices(
  draft: CrewDraft,
  crew: SiteCrew | null,
  people: readonly SitePerson[],
): LeadChoice[] {
  const at = {
    id: crew?.id ?? "",
    member_ids: draft.member_ids,
    archived_at: crew?.archived_at ?? null,
  };
  const eligible = crewLeadChoices(at, people);
  const kept = (crew?.lead_ids ?? []).filter(
    (id) => draft.member_ids.includes(id) && !eligible.some((p) => p.id === id),
  );
  return [
    ...eligible.map(({ id, name }) => ({ id, name, eligible: true })),
    ...kept.map((id) => ({
      id,
      name: people.find((p) => p.id === id)?.name ?? words.leadGone,
      eligible: false,
    })),
  ];
}

export function crewErrors(draft: CrewDraft): ShiftErrors {
  const found = crewProblem(crewInputOf(draft));
  return found
    ? { [found.field]: problemText(found.field, found.problem) }
    : {};
}

/** People a crew may hold: those who start work, plus anyone already on it. */
export function memberChoices<P extends SitePerson>(
  people: readonly P[],
  current: readonly string[],
): P[] {
  const workers = siteWorkers(people);
  const kept = people.filter(
    (p) => current.includes(p.id) && !workers.some((w) => w.id === p.id),
  );
  return [...workers, ...kept];
}

export interface PreviewCell {
  day: string;
  /** `Thu`, then `3` on the strip. */
  weekday: string;
  date: string;
  works: boolean;
  repeats: boolean;
  label: string;
}

const PREVIEW_DAYS = 14;

function cellOf({ day, works, repeats }: PreviewDay): PreviewCell {
  const [weekday = "", date = ""] = dayLabel(day).split(" ");
  return {
    day,
    weekday,
    date,
    works,
    repeats,
    label: words.dayState(dayLabel(day), works, repeats),
  };
}

/** The next 14 days from today at the site, marking where the pattern starts again. */
export function previewOf(shift: SiteShift, today: string): PreviewCell[] {
  return shiftPreviewDays(shift, today, PREVIEW_DAYS).map(cellOf);
}

export interface ShiftWeek {
  range: string;
  cells: PreviewCell[];
  back: boolean;
  next: boolean;
}

export function shiftWeek(
  shift: SiteShift,
  today: string,
  page: number,
): ShiftWeek {
  const monday = addDays(today, 1 - isoWeekday(today));
  const lastDay = addDays(today, PREVIEW_DAYS - 1);
  const pages = Math.ceil((isoWeekday(today) - 1 + PREVIEW_DAYS) / 7);
  const shown = Math.min(Math.max(page, 0), pages - 1);
  const from = addDays(monday, shown * 7);
  const to = addDays(from, 6);
  const [fromDay = "", fromDate = "", fromMonth = ""] =
    dayLabel(from).split(" ");
  return {
    range: words.weekRange(
      fromMonth === dayLabel(to).split(" ")[2]
        ? `${fromDay} ${fromDate}`
        : dayLabel(from),
      dayLabel(to),
    ),
    cells: shiftPreviewDays(shift, from, 7).map(cellOf),
    back: shown > 0,
    next: to < lastDay,
  };
}

/** The shift row's lines: hours, rotation and when it takes effect. */
export function shiftLines(shift: SiteShift): {
  hours: string;
  rotation: string;
  effective: string;
} {
  return {
    hours: shiftHoursLabel(shift),
    rotation: rotationSummary(shift),
    effective: words.takesEffect(dayWithYear(shift.effective_on)),
  };
}

export function crewLines(
  crew: SiteCrew,
  shifts: readonly SiteShift[],
  people: readonly SitePerson[],
): { shift: string; members: string; count: string } {
  const shift = shifts.find((s) => s.id === crew.shift_id);
  const names = namesOf(crew.member_ids, people);
  return {
    shift: shift ? words.defaultShift(shift.name) : words.noDefaultShift,
    members: names.length ? names.join(", ") : words.noMembers,
    count: words.members(crew.member_ids.length),
  };
}

export function shiftGroups(shifts: readonly SiteShift[]): {
  live: SiteShift[];
  archived: SiteShift[];
} {
  return {
    live: liveShifts(shifts),
    archived: shifts
      .filter((s) => s.archived_at !== null)
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}

export function crewGroups(crews: readonly SiteCrew[]): {
  live: SiteCrew[];
  archived: SiteCrew[];
} {
  return {
    live: liveCrews(crews),
    archived: crews
      .filter((c) => c.archived_at !== null)
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}

export type ScheduleFailureEffect = "refused" | "stale" | "shown";

export function scheduleFailureEffect(
  failure: ScheduleFailure,
): ScheduleFailureEffect {
  if (failure.error === "role_refused" || failure.error === "not_found")
    return "refused";
  if (failure.error === "version_changed") return "stale";
  return "shown";
}

/** A save Hum refused, in words, with the field it belongs beside when there is one. */
export function scheduleFailureText(failure: ScheduleFailure): {
  field: ScheduleField | null;
  text: string;
} {
  switch (failure.error) {
    case "invalid":
      return {
        field: failure.field,
        text: problemText(failure.field, failure.problem),
      };
    case "name_taken":
      return { field: "name", text: words.problems.name_taken };
    case "site_crew_member_invalid":
      return { field: "member_ids", text: words.problems.member_invalid };
    case "site_crew_lead_invalid":
      return { field: "lead_ids", text: words.problems.lead_invalid };
    case "site_crew_shift_invalid":
      return { field: null, text: words.problems.shift_invalid };
    case "version_changed":
      return { field: null, text: words.problems.stale };
    case "role_refused":
    case "not_found":
      return { field: null, text: words.problems.refused };
    case "no_connection":
      return { field: null, text: words.problems.noConnection };
    default:
      return { field: null, text: words.problems.other };
  }
}
