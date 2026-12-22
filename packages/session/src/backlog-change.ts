import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/session";
import {
  type Backlog,
  type BacklogAnswer,
  type BacklogOrder,
  type BacklogPlace,
  type BacklogUnavailable,
  parseBacklog,
  parseBacklogAnswer,
} from "./backlog.ts";
import { bool, isObject, SessionViewError } from "./parse.ts";
import { sitePhotoTime } from "./sites.ts";
import {
  isPriority,
  type Priority,
  priorities,
} from "./work-order-priority.ts";

export interface BacklogInsight {
  /** Whether Ask Hum would answer at this site now. */
  ai: boolean;
  /** The reader's own choice, wherever they sign in. */
  hidden: boolean;
  /** Whether to show the observation: material, not hidden and not dismissed. */
  offered: boolean;
}

export interface BacklogChangeAnswer {
  before: BacklogAnswer;
  after: Backlog;
  insight: BacklogInsight;
}

export interface BacklogPlaceChange {
  /** Down to where the work is, as recorded on the later date it was used. */
  path: BacklogPlace[];
  before: number;
  after: number;
}

export type BacklogAttribution =
  | {
      state: "complete";
      /** Only the places whose count changed, largest change first. */
      places: BacklogPlaceChange[];
      moved: { before: BacklogOrder; after: BacklogOrder }[];
    }
  | { state: "withheld" };

export interface BacklogChange {
  before: Backlog;
  after: Backlog;
  joined: BacklogOrder[];
  left: BacklogOrder[];
  attribution: BacklogAttribution;
}

export interface BacklogFigures {
  total: number;
  /** Work orders at each location id. */
  places: Record<string, number>;
}

export const backlogCauseKinds = ["shared_asset", "urgent_work"] as const;

export interface BacklogCause {
  kind: (typeof backlogCauseKinds)[number];
  /** The joined work orders that support it. */
  order_ids: string[];
}

export type BacklogCauseAnswer =
  | { state: "answered"; causes: BacklogCause[] }
  | { state: "ai_off" }
  | { state: "unavailable" };

export type BacklogFollowUpAnswer =
  | { state: "answered"; levels: Priority[] }
  | { state: "unsupported" }
  | { state: "ai_off" };

export interface BacklogFollowUp {
  about: BacklogChange;
  answer: BacklogFollowUpAnswer;
}

export type BacklogChangeView = "explain" | "jobs" | "priority" | "ask";

const MIN_BACKLOG_CHANGE_FOR_INSIGHT = 3;

const placeId = (order: BacklogOrder) => order.locations.at(-1)?.id;
const placeName = (path: readonly BacklogPlace[]) => path.at(-1)?.name ?? "";

export function compareBacklog(before: Backlog, after: Backlog): BacklogChange {
  const was = new Map(before.orders.map((order) => [order.id, order]));
  const is = new Set(after.orders.map((order) => order.id));
  return {
    before,
    after,
    joined: after.orders.filter((order) => !was.has(order.id)),
    left: before.orders.filter((order) => !is.has(order.id)),
    attribution: attributionOf(before, after, was),
  };
}

function attributionOf(
  before: Backlog,
  after: Backlog,
  was: ReadonlyMap<string, BacklogOrder>,
): BacklogAttribution {
  const places = new Map<string, BacklogPlaceChange>();
  for (const side of ["before", "after"] as const)
    for (const order of (side === "before" ? before : after).orders) {
      const id = placeId(order);
      if (id === undefined) return { state: "withheld" };
      const place = places.get(id) ?? { path: [], before: 0, after: 0 };
      place.path = order.locations;
      place[side] += 1;
      places.set(id, place);
    }
  const net = (place: BacklogPlaceChange) =>
    Math.abs(place.after - place.before);
  return {
    state: "complete",
    places: [...places.values()]
      .filter((place) => net(place) > 0)
      .sort(
        (a, b) =>
          net(b) - net(a) || placeName(a.path).localeCompare(placeName(b.path)),
      ),
    moved: after.orders.flatMap((order) => {
      const then = was.get(order.id);
      return then && placeId(then) !== placeId(order)
        ? [{ before: then, after: order }]
        : [];
    }),
  };
}

export function isBacklogChangeMaterial({
  before,
  after,
  attribution,
}: BacklogChange): boolean {
  const moved = (from: number, to: number) =>
    Math.abs(to - from) >= MIN_BACKLOG_CHANGE_FOR_INSIGHT;
  return (
    moved(before.orders.length, after.orders.length) ||
    (attribution.state === "complete" &&
      attribution.places.some((place) => moved(place.before, place.after)))
  );
}

export function backlogFigures({ orders }: Backlog): BacklogFigures {
  const places: Record<string, number> = {};
  for (const order of orders) {
    const id = placeId(order);
    if (id !== undefined) places[id] = (places[id] ?? 0) + 1;
  }
  return { total: orders.length, places };
}

export function backlogFiguresWithinInsightThreshold(
  seen: BacklogFigures,
  now: BacklogFigures,
): boolean {
  const near = (a = 0, b = 0) =>
    Math.abs(a - b) < MIN_BACKLOG_CHANGE_FOR_INSIGHT;
  return (
    near(seen.total, now.total) &&
    [...Object.keys(seen.places), ...Object.keys(now.places)].every((id) =>
      near(seen.places[id], now.places[id]),
    )
  );
}

/** A cause stands only on two or more joined jobs that share what it says. */
export function supportsBacklogCause(
  { joined }: BacklogChange,
  { kind, order_ids }: BacklogCause,
): boolean {
  const cited = joined.filter((order) => order_ids.includes(order.id));
  if (cited.length < 2 || cited.length !== order_ids.length) return false;
  if (kind === "urgent_work") return cited.every((o) => o.priority <= 2);
  const asset = cited[0]?.asset?.id;
  return asset !== undefined && cited.every((o) => o.asset?.id === asset);
}

function parseCauses(body: unknown): BacklogCause[] {
  if (!Array.isArray(body)) throw new SessionViewError("causes is not a list");
  return body.map((cause: unknown) => {
    if (!isObject(cause) || Object.keys(cause).length !== 2)
      throw new SessionViewError("cause is not a cause");
    const kind = backlogCauseKinds.find((known) => known === cause.kind);
    const { order_ids } = cause;
    if (
      !kind ||
      !Array.isArray(order_ids) ||
      !order_ids.every((id) => typeof id === "string")
    )
      throw new SessionViewError("cause is not a cause");
    return { kind, order_ids };
  });
}

/** The provider's answer, or null when any part of it is malformed or unsupported. */
export function backlogCausesOf(
  body: unknown,
  change: BacklogChange,
): BacklogCause[] | null {
  try {
    const causes = parseCauses(isObject(body) ? body.causes : null);
    return new Set(causes.map((c) => c.kind)).size === causes.length &&
      causes.every((cause) => supportsBacklogCause(change, cause))
      ? causes
      : null;
  } catch {
    return null;
  }
}

/** What Ask Hum sends about a change: codes and places, never a title. */
export function backlogExplainPayload({ joined, left }: BacklogChange): {
  question: string;
  sources: string[];
} {
  const source = (change: "joined" | "left") => (order: BacklogOrder) =>
    JSON.stringify({
      order_id: order.id,
      change,
      priority: order.priority,
      asset: order.asset && (order.asset.code ?? order.asset.id),
      location: placeName(order.locations) || null,
    });
  return {
    question: "backlog_change",
    sources: [...joined.map(source("joined")), ...left.map(source("left"))],
  };
}

export function parseBacklogCauseAnswer(body: unknown): BacklogCauseAnswer {
  if (isObject(body)) {
    if (body.state === "ai_off" || body.state === "unavailable")
      return { state: body.state };
    if (body.state === "answered")
      return { state: "answered", causes: parseCauses(body.causes) };
  }
  throw new SessionViewError("causes has no state");
}

export const MAX_BACKLOG_QUESTION_LENGTH = 200;

// i18n-ignore: words matched in what a person types, never shown
const QUESTION_WORDS = new Set([
  "a",
  "and",
  "are",
  "backlog",
  "break",
  "by",
  "down",
  "group",
  "grouped",
  "in",
  "it",
  "job",
  "jobs",
  "just",
  "list",
  "me",
  "only",
  "or",
  "order",
  "orders",
  "please",
  "show",
  "the",
  "them",
  "which",
  "work",
]);

/**
 * The priorities a typed question asks for, or null when it names none or any
 * word asks for something else: `P1 on Line 3` is refused, not answered as `P1`.
 */
export function readBacklogQuestion(question: string): Priority[] | null {
  const levels = readPriorityWords(question);
  return levels && levels.length > 0 ? levels : null;
}

/** The priorities named, none when there are none, or null at a word outside Backlog's and `more`. */
export function readPriorityWords(
  question: string,
  more: ReadonlySet<string> = new Set(),
): Priority[] | null {
  const asked = question
    .trim()
    .toLowerCase()
    .replace(/[.?!]+$/, "");
  if (
    question.length > MAX_BACKLOG_QUESTION_LENGTH ||
    !/^[a-z0-9\s,&]+$/.test(asked)
  )
    return null;
  const levels = new Set<Priority>();
  let byPriority = false;
  for (const word of asked.split(/[\s,&]+/).filter(Boolean)) {
    if (word === "priority" || word === "priorities") {
      byPriority = true;
      continue;
    }
    const digits =
      /^p(\d+)$/.exec(word)?.[1] ??
      (byPriority && /^\d+$/.test(word) ? word : undefined);
    if (digits === undefined) {
      if (!QUESTION_WORDS.has(word) && !more.has(word)) return null;
      continue;
    }
    const level = Number(digits);
    if (!isPriority(level)) return null;
    levels.add(level);
  }
  return priorities.filter((level) =>
    levels.size > 0 ? levels.has(level) : byPriority,
  );
}

export function parseBacklogFollowUpAnswer(
  body: unknown,
): BacklogFollowUpAnswer {
  if (isObject(body)) {
    if (body.state === "ai_off" || body.state === "unsupported")
      return { state: body.state };
    const { levels } = body;
    if (
      body.state === "answered" &&
      Array.isArray(levels) &&
      levels.length > 0 &&
      levels.every(isPriority)
    )
      return { state: "answered", levels };
  }
  throw new SessionViewError("follow-up has no answer");
}

export function hasSameBacklogOrderRecords(
  about: BacklogChange,
  { before, after }: BacklogChangeAnswer,
): boolean {
  return (
    before.state === "available" &&
    about.after.site_id === after.site_id &&
    JSON.stringify([about.before.orders, about.after.orders]) ===
      JSON.stringify([before.orders, after.orders])
  );
}

export function parseBacklogChange(body: unknown): BacklogChangeAnswer {
  if (!isObject(body) || !isObject(body.insight))
    throw new SessionViewError("change is not a comparison");
  const { ai, hidden, offered } = body.insight;
  return {
    before: parseBacklogAnswer(body.before),
    after: parseBacklog(body.after),
    insight: {
      ai: bool(ai, "insight.ai"),
      hidden: bool(hidden, "insight.hidden"),
      offered: bool(offered, "insight.offered"),
    },
  };
}

export const backlogChangeCopy = perLanguage(() => ({
  title: t("session.backlog-change.titleWholeSite"),
  loading: t("session.backlog-change.loading"),
  loadFailed: t("session.backlog-change.loadFailed"),
  explain: t("session.backlog-change.explain"),
  closeExplain: t("session.backlog-change.closeExplain"),
  viewJobs: t("session.backlog-change.viewJobs"),
  closeJobs: t("session.backlog-change.closeJobs"),
  byPriority: t("session.backlog-change.byPriority"),
  askHum: t("session.backlog-change.askHum"),
  closeAskHum: t("session.backlog-change.closeAskHum"),
  question: t("session.backlog-change.question"),
  questionHelp: t("session.backlog-change.questionHelp"),
  ask: t("session.backlog-change.ask"),
  unsupported: t("session.backlog-change.unsupported"),
  dismiss: t("session.backlog-change.dismiss"),
  hide: t("session.backlog-change.hide"),
  show: t("session.backlog-change.show"),
  facts: t("session.backlog-change.facts"),
  withheld: t("session.backlog-change.withheld"),
  causes: t("session.backlog-change.causes"),
  causesNote: t("session.backlog-change.causesNote"),
  findCauses: t("session.backlog-change.findCauses"),
  noCauses: t("session.backlog-change.noCauses"),
  causesOff: t("session.backlog-change.causesOff"),
  causesFailed: t("session.backlog-change.causesFailed"),
  requestFailed: t("session.backlog-change.requestFailed"),
}));

export function backlogChangeText(
  { before, after }: BacklogChange,
  timeZone: string,
): string {
  const dates = {
    from: sitePhotoTime(before.as_of, timeZone),
    to: sitePhotoTime(after.as_of, timeZone),
  };
  return before.orders.length === after.orders.length
    ? t("session.backlog-change.steady", {
        total: after.orders.length,
        ...dates,
      })
    : t("session.backlog-change.changed", {
        before: before.orders.length,
        after: after.orders.length,
        ...dates,
      });
}

export const backlogPlaceText = (place: BacklogPlaceChange): string =>
  t("session.backlog-change.went", {
    name: placeName(place.path),
    before: place.before,
    after: place.after,
  });

/** The recorded facts of a change, in order. None of them says why. */
export function backlogChangeFacts(
  change: BacklogChange,
  timeZone: string,
): string[] {
  const { joined, left, attribution } = change;
  return [
    backlogChangeText(change, timeZone),
    t("session.backlog-change.joinedCount", { count: joined.length }),
    t("session.backlog-change.leftCount", { count: left.length }),
    ...(attribution.state === "withheld"
      ? [backlogChangeCopy.withheld]
      : [
          t("session.backlog-change.movedCount", {
            count: attribution.moved.length,
          }),
          ...attribution.places.map(backlogPlaceText),
        ]),
  ];
}

export function backlogGapText(
  { reason, as_of, recorded_from }: BacklogUnavailable,
  timeZone: string,
): string {
  const at = sitePhotoTime(as_of, timeZone);
  return reason === "before_history" && recorded_from !== null
    ? t("session.backlog-change.beforeHistory", {
        from: sitePhotoTime(recorded_from, timeZone),
        at,
      })
    : t("session.backlog-change.incomplete", { at });
}

/** What happened to one job between the dates, or null when nothing did. */
export function backlogOrderChangeText(
  { joined, left, attribution }: BacklogChange,
  id: string,
): string | null {
  if (joined.some((order) => order.id === id))
    return t("session.backlog-change.joined");
  if (left.some((order) => order.id === id))
    return t("session.backlog-change.left");
  const move =
    attribution.state === "complete"
      ? attribution.moved.find(({ after }) => after.id === id)
      : undefined;
  return move
    ? t("session.backlog-change.moved", {
        from: placeName(move.before.locations),
        to: placeName(move.after.locations),
      })
    : null;
}

export interface BacklogChangeSection {
  key: string;
  title: string;
  orders: BacklogOrder[];
}

/** The jobs behind a view: both dated sets, or the current ones by priority. */
export function backlogChangeSections(
  { before, after }: BacklogChange,
  view: "jobs" | "priority",
  timeZone: string,
  levels: readonly Priority[] = priorities,
): BacklogChangeSection[] {
  if (view === "jobs")
    return [before, after].map(({ as_of, orders }, i) => ({
      key: i === 0 ? "before" : "after",
      title: t("session.backlog-change.dated", {
        count: orders.length,
        at: sitePhotoTime(as_of, timeZone),
      }),
      orders,
    }));
  return levels.flatMap((level) => {
    const at = ({ orders }: Backlog) =>
      orders.filter((order) => order.priority === level);
    const [was, now] = [at(before), at(after)];
    return was.length + now.length === 0
      ? []
      : [
          {
            key: `p${level}`,
            title: t("session.backlog-change.went", {
              name: t("session.backlog.priority", { level }),
              before: was.length,
              after: now.length,
            }),
            orders: now,
          },
        ];
  });
}

/** A follow-up in words, with the jobs behind it, on the dates it was asked about. */
export function backlogFollowUpReply(
  { about, answer }: BacklogFollowUp,
  timeZone: string,
): { text: string; sections: BacklogChangeSection[] } {
  if (answer.state !== "answered")
    return {
      text:
        answer.state === "ai_off"
          ? backlogChangeCopy.causesOff
          : backlogChangeCopy.unsupported,
      sections: [],
    };
  const sections = backlogChangeSections(
    about,
    "priority",
    timeZone,
    answer.levels,
  );
  return {
    text: t("session.backlog-change.found", {
      count: sections.reduce((sum, { orders }) => sum + orders.length, 0),
      from: sitePhotoTime(about.before.as_of, timeZone),
      to: sitePhotoTime(about.after.as_of, timeZone),
    }),
    sections,
  };
}

/** Hum words a possible cause and names its jobs; the provider only picks it. */
export function backlogCauseText(
  { joined }: BacklogChange,
  { kind, order_ids }: BacklogCause,
): string {
  const count = order_ids.length;
  if (kind === "urgent_work")
    return t("session.backlog-change.cause.urgent_work", { count });
  const asset = joined.find((order) => order.id === order_ids[0])?.asset;
  return t("session.backlog-change.cause.shared_asset", {
    count,
    asset: asset ? [asset.code, asset.name].filter(Boolean).join(" ") : "",
  });
}
