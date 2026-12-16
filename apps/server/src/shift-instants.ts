import {
  addDays,
  type CrewShift,
  isShiftWorkingOn,
  localClock,
} from "@hum/session";

type LocalStamp = string;
const MINUTE = 60_000;

function stampOf(at: number, timeZone: string): LocalStamp {
  const { day, clock } = localClock(new Date(at), timeZone);
  return `${day} ${clock}`;
}

/**
 * The earliest instant at which the site's wall clock reads `stamp` or
 * later: in the spring-forward gap that is the jump (02:30 is 03:00), in the
 * fall-back fold the first of the two (02:30 is the first 02:30).
 */
export function wallInstant(stamp: LocalStamp, timeZone: string): Date {
  const [day, clock] = stamp.split(" ") as [string, string];
  const wall = Date.parse(`${day}T${clock}:00Z`);
  const tries = [
    ...new Set(
      [wall - 86_400_000, wall, wall + 86_400_000].map(
        (sample) =>
          wall -
          (Date.parse(`${stampOf(sample, timeZone).replace(" ", "T")}:00Z`) -
            sample),
      ),
    ),
  ].sort((a, b) => a - b);
  const exact = tries.find((at) => stampOf(at, timeZone) === stamp);
  if (exact !== undefined) return new Date(exact);
  // In a gap: the clock reads before the stamp at the first try and after
  // it at the last; find the minute it jumps.
  let lo = (tries[0] as number) / MINUTE;
  let hi = (tries[tries.length - 1] as number) / MINUTE;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (stampOf(mid * MINUTE, timeZone) >= stamp) hi = mid;
    else lo = mid;
  }
  return new Date(hi * MINUTE);
}

/** A stretch of back-to-back or overlapping shift runs, by instants. */
export interface Stretch {
  /** Its first run's start on the site's wall clock: the stretch's name. */
  start: LocalStamp;
  from: Date;
  to: Date;
}

export function shiftRun(
  shift: CrewShift,
  day: string,
  timeZone: string,
): Stretch | null {
  if (!isShiftWorkingOn(shift, day)) return null;
  const { start_time: start, end_time: end } = shift;
  const begin = start === end ? `${day} 00:00` : `${day} ${start}`;
  const finish =
    start === end
      ? `${addDays(day, 1)} 00:00`
      : start < end
        ? `${day} ${end}`
        : `${addDays(day, 1)} ${end}`;
  return {
    start: begin,
    from: wallInstant(begin, timeZone),
    to: wallInstant(finish, timeZone),
  };
}

export function crewOnShiftAt(
  shifts: readonly CrewShift[],
  now: Date,
  timeZone: string,
): boolean {
  const { day } = localClock(now, timeZone);
  const yesterday = addDays(day, -1);
  // A run can start today or carry over from yesterday.
  return [day, yesterday].some((start) =>
    shifts.some((shift) => {
      const run = shiftRun(shift, start, timeZone);
      return run !== null && run.from <= now && now < run.to;
    }),
  );
}
