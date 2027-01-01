import {
  MACHINE_LIVE_MS,
  MACHINE_REPLAY_MS,
  type MachineArrival,
  type MachineGap,
  type MachineHealthState,
  type MachinePeriodSays,
} from "@hum/session";

/**
 * What a feed's evidence covers (#1737). Pure: every answer is a union of
 * recorded facts, so the order they came in never changes it. Times are
 * milliseconds, and a span holds its start and not its end.
 */

export interface Span {
  from: number;
  until: number;
}

/** Overlapping and touching spans as one, in order. A span of no length stays. */
function union(spans: readonly Span[]): Span[] {
  const merged: Span[] = [];
  for (const { from, until } of [...spans].sort((a, b) => a.from - b.from)) {
    const last = merged.at(-1);
    if (last && from <= last.until) last.until = Math.max(last.until, until);
    else merged.push({ from, until });
  }
  return merged;
}

/** What two lists share. A feed that flaps can have thousands of spans, so each list is read once. */
function both(a: readonly Span[], b: readonly Span[]): Span[] {
  const [left, right] = [union(a), union(b)];
  const shared: Span[] = [];
  for (let i = 0, j = 0; ; ) {
    const [x, y] = [left[i], right[j]];
    if (!x || !y) return shared;
    const from = Math.max(x.from, y.from);
    const until = Math.min(x.until, y.until);
    if (from < until) shared.push({ from, until });
    if (x.until < y.until) i++;
    else j++;
  }
}

function without(spans: readonly Span[], taken: readonly Span[]): Span[] {
  const cuts = union(taken);
  const free = [
    { from: -Infinity, until: cuts[0]?.from ?? Infinity },
    ...cuts.map((cut, i) => ({
      from: cut.until,
      until: cuts[i + 1]?.from ?? Infinity,
    })),
  ];
  return both(spans, free);
}

/** One step of how a feed was set up, in the order it was made. */
export type SetupChange =
  | { of: "feed"; at: number; on: boolean; heartbeat: number | null }
  /** `mapping` is null while the signal's current one isn't approved, or it was removed. */
  | { of: "signal"; signal: string; at: number; mapping: number | null }
  /** Nothing is known from the backup until an Admin turns a feed on again. */
  | { of: "restore"; at: number; backup: number };

export interface InForce extends Span {
  mapping: number;
}
export interface SetupHistory {
  on: Span[];
  /** On, and expecting heartbeats. */
  expected: Span[];
  /** Each signal's approved mapping while the feed was on. An open one ends at Infinity. */
  inForce: Map<string, InForce[]>;
}

/** Collects the spans a value held for, null being none. */
function spansOf<T>() {
  const done: (Span & { value: T })[] = [];
  let open: { from: number; value: T } | null = null;
  return {
    set(at: number, value: T | null) {
      if (open?.value === value) return;
      if (open) done.push({ ...open, until: Math.max(open.from, at) });
      open = value === null ? null : { from: at, value };
    },
    all: () => (open ? [...done, { ...open, until: Infinity }] : done),
  };
}

/** Each mapping's time within `on`. Both are in order, so each is read once: every send asks. */
function inForceOf(
  spans: readonly (Span & { value: number })[],
  on: readonly Span[],
): InForce[] {
  const found: InForce[] = [];
  let first = 0;
  for (const span of spans) {
    while ((on[first]?.until ?? Infinity) <= span.from) first++;
    for (let i = first; i < on.length; i++) {
      const part = on[i];
      if (!part || part.from >= span.until) break;
      const from = Math.max(span.from, part.from);
      const until = Math.min(span.until, part.until);
      if (from < until) found.push({ from, until, mapping: span.value });
    }
  }
  return found;
}

export function setupHistory(changes: readonly SetupChange[]): SetupHistory {
  const on = spansOf<true>();
  const expected = spansOf<true>();
  const signals = new Map<string, ReturnType<typeof spansOf<number>>>();
  for (const change of changes) {
    if (change.of === "signal") {
      const spans = signals.get(change.signal) ?? spansOf<number>();
      signals.set(change.signal, spans);
      spans.set(change.at, change.mapping);
      continue;
    }
    const at = change.of === "restore" ? change.backup : change.at;
    const isOn = change.of === "feed" && change.on;
    on.set(at, isOn || null);
    expected.set(
      at,
      (isOn && change.of === "feed" && change.heartbeat !== null) || null,
    );
  }
  const onSpans = on.all().filter((s) => s.from < s.until);
  const whileOn = union(onSpans);
  return {
    on: onSpans,
    expected: expected.all().filter((s) => s.from < s.until),
    inForce: new Map(
      [...signals].map(([signal, spans]) => [
        signal,
        inForceOf(spans.all(), whileOn),
      ]),
    ),
  };
}

/** The mapping that was approved, in a feed that was on, at `at`. Null when none is known to be. */
export function inForceAt(
  { inForce }: Pick<SetupHistory, "inForce">,
  signal: string,
  at: number,
): InForce | null {
  return inForce.get(signal)?.find((s) => s.from <= at && at < s.until) ?? null;
}

/**
 * Whether a valid event may ever start an action. `newest` is the newest valid
 * time its signal had before it, in this delivery or an earlier one, and
 * `current` says it was read with the mapping in force now.
 */
export function arrivalOf({
  observed,
  received,
  current,
  newest,
}: {
  observed: number;
  received: number;
  current: boolean;
  newest: number | null;
}): MachineArrival {
  return current &&
    observed >= received - MACHINE_LIVE_MS &&
    (newest === null || observed >= newest)
    ? "live"
    : "late";
}

/** A stretch in which each heartbeat came in time. `seconds` is how soon the next was due. */
export interface Beats extends Span {
  seconds: number;
}
/** What the sender said of a period, and when that reached Hum. */
export interface Period extends Span {
  says: MachinePeriodSays;
  received: number;
}

/** The part of a period that counts, or null when late data can't reach any of it. */
export function countedPart({
  from,
  until,
  says,
  received,
}: Period): Span | null {
  const part = {
    from: says === "sent" ? Math.max(from, received - MACHINE_REPLAY_MS) : from,
    until: Math.min(until, received),
  };
  return part.from < part.until ? part : null;
}

export interface Coverage {
  health: MachineHealthState;
  covered: Span[];
  gaps: {
    from: number;
    /** Null when it is still going on. */
    until: number | null;
    cause: MachineGap["cause"];
    canFill: boolean;
  }[];
  waitingFrom: number | null;
  reconnects: { lostAt: number; at: number }[];
}

export function coverageOf({
  window,
  now,
  on,
  expected,
  beats,
  periods,
}: {
  /** `until` is never after `now`. */
  window: Span;
  now: number;
  on: readonly Span[];
  expected: readonly Span[];
  /** Those that reach the window, and the last before it. */
  beats: readonly Beats[];
  periods: readonly Period[];
}): Coverage {
  const said = (says: MachinePeriodSays) =>
    union(
      periods.flatMap((p) => (p.says === says ? (countedPart(p) ?? []) : [])),
    );
  const lost = said("lost");
  // Each time the feed is turned on, or expects heartbeats again, starts over.
  const heardIn = expected.map((s) =>
    union(beats.filter((b) => s.from <= b.from && b.from < s.until)),
  );

  const nowOn = on.find((s) => s.from <= now && now < s.until);
  const nowExpected = expected.find((s) => s.from <= now && now < s.until);
  const last = beats.reduce<Beats | null>(
    (latest, b) =>
      !nowExpected ||
      b.until < nowExpected.from ||
      (latest && latest.until >= b.until)
        ? latest
        : b,
    null,
  );
  const health: MachineHealthState = !nowOn
    ? "off"
    : !nowExpected
      ? "unknown"
      : last && now <= last.until + last.seconds * 1000
        ? "connected"
        : "missing";

  // Said to be lost wins over every sign that it was there.
  const shown = without(both([...heardIn.flat(), ...said("sent")], on), lost);
  const covered = both(shown, [window]);
  // Worked out up to now and only then cut: a window that ends sooner is
  // waiting for the same heartbeat.
  const waiting =
    health === "connected" && last
      ? both(without([{ from: last.until, until: now }], [...shown, ...lost]), [
          window,
        ])
      : [];

  const open = without([window], [...covered, ...waiting]);
  const silent = without(both(open, on), lost);
  const reach = now - MACHINE_REPLAY_MS;
  const missing = (
    spans: readonly Span[],
    cause: MachineGap["cause"],
    canFill: boolean,
  ) => spans.map((s) => ({ ...s, cause, canFill }));
  // What late data no longer reaches, then what it still does.
  const unfilled = (spans: readonly Span[], cause: MachineGap["cause"]) => [
    ...missing(both(spans, [{ from: -Infinity, until: reach }]), cause, false),
    ...missing(both(spans, [{ from: reach, until: Infinity }]), cause, true),
  ];
  const gaps = [
    ...missing(without(open, on), "off", false),
    ...missing(both(both(open, on), lost), "lost", false),
    ...unfilled(both(silent, expected), "missed"),
    ...unfilled(without(silent, expected), "not_expected"),
  ]
    .sort((a, b) => a.from - b.from)
    .map((gap) => ({ ...gap, until: gap.until === now ? null : gap.until }));

  const reconnects = heardIn.flatMap((heard) =>
    heard.slice(1).flatMap(({ from: at }, before) => {
      const lostAt = heard[before]?.until ?? at;
      return at >= window.from && at <= window.until ? [{ lostAt, at }] : [];
    }),
  );
  return {
    health,
    covered,
    gaps,
    waitingFrom: waiting[0]?.from ?? null,
    reconnects,
  };
}
