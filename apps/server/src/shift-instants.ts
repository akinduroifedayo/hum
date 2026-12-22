import { addDays, type CrewShift, localClock, shiftRun } from "@hum/session";

export { type Stretch, shiftRun, wallInstant } from "@hum/session";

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
