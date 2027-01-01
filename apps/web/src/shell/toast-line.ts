import type { ToastAction, ToastMessage, ToastState } from "./Toast.tsx";

/** The shell's messages: the one that shows, or waits to, and those after it. */
export interface ToastLine {
  now: ToastMessage | null;
  after: readonly ToastMessage[];
  /**
   * One had to wait for a dialog, so each has its turn, for its full time, until
   * all are done. That goes on once it shows again: a new one would cut it short.
   */
  waited: boolean;
  /** Only this message would cover the reservation warning. Measure the next independently. */
  covered?: number | null;
  /** The last `id` given, so none comes back. */
  last: number;
}

export const noToasts: ToastLine = {
  now: null,
  after: [],
  waited: false,
  last: 0,
};

/** Changes or drops messages where they are. The next one moves up. */
export function eachToast(
  line: ToastLine,
  keep: (message: ToastMessage) => ToastMessage | null,
): ToastLine {
  const was = line.now ? [line.now, ...line.after] : line.after;
  const left = was.map(keep).filter((message) => message !== null);
  if (left.length === was.length && left.every((m, i) => m === was[i]))
    return line;
  const [now, ...after] = left;
  return now
    ? { ...line, now, after }
    : { ...line, now: null, after: [], waited: false };
}

/**
 * A new message takes the place of the one that shows, as on every page. Where
 * the page keeps them (`keeps`) and one had to wait, it goes after that one. A
 * record's newer state goes where the older one is, which is no longer true.
 */
export function sayToast(
  line: ToastLine,
  message: Omit<ToastMessage, "id">,
  keeps: boolean,
): ToastLine {
  const last = line.last + 1;
  const next = { ...message, id: last };
  const { about } = message;
  const older = (each: ToastMessage | null) =>
    about !== undefined &&
    each?.about?.id === about.id &&
    each.about.site === about.site;
  if ([line.now, ...line.after].some(older))
    return eachToast({ ...line, last }, (each) => (older(each) ? next : each));
  if (line.now && line.covered === line.now.id)
    return {
      ...line,
      last,
      now: next,
      covered: null,
      after: [...line.after, line.now],
    };
  return keeps && line.waited
    ? { ...line, last, after: [...line.after, next] }
    : { ...line, last, now: next };
}

/** Drops each message about a record at `site` that is no longer in the state it names. */
export const settleToasts = (
  line: ToastLine,
  site: string,
  still: (id: string, state: string) => boolean,
): ToastLine =>
  eachToast(line, (each) =>
    each.about?.site === site && !still(each.about.id, each.about.state)
      ? null
      : each,
  );

/** The one that shows is done. */
export const nextToast = (line: ToastLine): ToastLine =>
  eachToast(line, (message) => (message === line.now ? null : message));

/** The one that would show has to wait. */
export const toastWaited = (line: ToastLine): ToastLine =>
  line.waited || !line.now ? line : { ...line, waited: true };

/** What a page can say, and only in the visit it was given this in. */
export interface VisitNotices {
  notify: (text: string, done?: boolean, action?: ToastAction) => void;
  /** A message that goes once the record is no longer in the state it names. */
  notifyState: (text: string, about: ToastState) => void;
}

/**
 * Messages for one visit to a site: `access` is its `siteVisitKey`, and `now`
 * gives the visit the shell is on. A return has the same key but is another
 * visit. Take these when an action starts, so an answer that comes after the
 * visit says nothing, and what was said goes with the visit.
 */
export function visitNotices<V extends { access: string }>(
  visit: V,
  now: () => V,
  say: (message: Omit<ToastMessage, "id">) => void,
): VisitNotices {
  const { access } = visit;
  const here = (message: Omit<ToastMessage, "id">) => {
    if (now() === visit) say({ ...message, access });
  };
  return {
    notify: (text, done = false, action) => here({ text, done, action }),
    notifyState: (text, about) => here({ text, about }),
  };
}

/** A proposal's late refusal: `tell` gives what to say in place of the one it is given. */
export function retellToast(
  line: ToastLine,
  same: (message: ToastMessage) => boolean,
  tell: (current: ToastMessage | null) => ToastMessage | null,
  keeps: boolean,
): ToastLine {
  const was = [line.now, ...line.after].find((each) => each && same(each));
  const current = was ?? line.now;
  const next = tell(current);
  if (next === current) return line;
  if (!was) return next ? sayToast(line, next, keeps) : line;
  const last = line.last + 1;
  return eachToast({ ...line, last }, (each) =>
    each === was ? next && { ...next, id: last } : each,
  );
}
