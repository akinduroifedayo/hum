/**
 * The weekday on or after `days` from `from`, as `YYYY-MM-DD`: a day the
 * sample Day shift works.
 * @param {number} days
 * @param {Date | string} [from]
 */
export function workday(days, from = new Date()) {
  const day = new Date(new Date(from).getTime() + days * 86_400_000);
  while ([0, 6].includes(day.getUTCDay())) day.setUTCDate(day.getUTCDate() + 1);
  return day.toISOString().slice(0, 10);
}

/**
 * The day an agent proposes, and the later one a person then moves the work
 * to. It is counted from the proposed day, so no weekend makes them the same.
 * @param {Date} [now]
 */
export function proposedThenMoved(now) {
  const proposed = workday(7, now);
  return { proposed, moved: workday(1, proposed) };
}
