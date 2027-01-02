// What Hum keeps of a time a device sends (#1703). A device may name
// microseconds, as PostgreSQL stores them, and `Date` keeps milliseconds. Hum's
// own phone sends whole milliseconds; another client can send finer ones. Two
// times that decide an order must lose nothing on the way in, or the later can
// end up first. So a `DeviceTime` is a `Date` for every caller that wants one,
// and carries the same moment whole for the database, in UTC. Hum's own clock
// stamps a row in microseconds (`clock_timestamp()`).

/** A device's time: a `Date` to the millisecond, and the moment whole as text. */
export class DeviceTime extends Date {
  readonly whole: string;
  constructor(at: Date, whole: string) {
    super(at);
    this.whole = whole;
  }
}

/** The fraction of a second, where a time names more of it than `Date` keeps. */
const FINER = /^[^.]*:\d\d(\.\d{4,})/;

/**
 * The time in a text, or null when `Date` can't read it or it is outside the
 * years with four digits. PostgreSQL never sees
 * the text itself: it reads some forms as another moment or not at all. Past
 * six digits it rounds as PostgreSQL does, so the same text is one moment
 * whichever way it goes in.
 */
export function readDeviceTime(text: string): DeviceTime | null {
  const at = new Date(text);
  if (Number.isNaN(at.getTime())) return null;
  const rough = at.toISOString();
  if (rough.length !== 24) return null;
  const fraction = FINER.exec(text)?.[1];
  // Only when `Date` read those very digits.
  if (!fraction || fraction.slice(1, 4) !== rough.slice(-4, -1))
    return new DeviceTime(at, rough);
  const micros = roundEven(Number(fraction) * 1_000_000);
  const second = Math.floor(at.getTime() / 1000) * 1000;
  const ms = new Date(second + Math.floor(micros / 1000)).toISOString();
  // The last moment of 9999 can't be rounded up.
  if (ms.length !== 24) return new DeviceTime(at, rough);
  return new DeviceTime(
    at,
    `${ms.slice(0, -1)}${String(micros % 1000).padStart(3, "0")}Z`,
  );
}

/** As C's `rint`: a half goes to the even number. */
function roundEven(n: number): number {
  const down = Math.floor(n);
  const rest = n - down;
  return rest > 0.5 || (rest === 0.5 && down % 2 === 1) ? down + 1 : down;
}

/** A time for the database: whole when a device sent it, else to the millisecond. */
export const wholeTimeOf = (at: Date): string =>
  at instanceof DeviceTime ? at.whole : at.toISOString();

/** A time a device sent in a field, for the database; text it can't read stays as it is. */
export const wholeTimeIn = (text: string): string =>
  readDeviceTime(text)?.whole ?? text;
