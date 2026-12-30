import type { RequestSource } from "./request-ways-in-model.ts";

// Going back (web, #768; DESIGN.md › Ways into a request from a work order
// or an asset (#764) › Going back). Opening a request from work order or
// asset Activity stamps the tab's current history entry with where the link
// was and pushes one entry for the request. The URL never changes. Browser
// Back, the source crumb and S5 `Back` all traverse to the stamped entry,
// whose page is rebuilt (access checked again) and put back at the link.
// A stamp holds ids only: a replayed open has nothing saved to show, so it
// shows its loading state until its fresh read is in.

/** The request link that was opened: by event and carried run, never row or label. */
export type RequestAnchor =
  | { kind: "carried"; requestId: string; commentIds: readonly string[] }
  | { kind: "entry"; requestId: string; entryId: string };

/** What was opened: a request link, or the rule's name in an entry's title (#1501). */
export type EntryAnchor = RequestAnchor | { kind: "rule"; entryId: string };

/** Or the name of the rule that raised the work order, above its Activity (#1502). */
export type ActivityAnchor = EntryAnchor | { kind: "raised" };

/** Where in a record's Activity a request, or the rules, were opened. */
export interface ActivityPlace {
  /** The selected Kind; null is All. */
  kind: string | null;
  anchor: ActivityAnchor;
  /** The link's top below the visible top of its scrolling area, in px. */
  offset: number;
  /** That scrolling area's scroll, for when the link is gone. */
  scrollTop: number;
}

/** A pending return to a source record's Activity. */
export interface ActivityReturn extends ActivityPlace {
  id: number;
  table: SourceRef["table"];
  recordId: string;
}

/**
 * A source record by id: a stamp never keeps its name. A place's Activity
 * links to the rules only, never to a request.
 */
export interface SourceRef {
  table: RequestSource["table"] | "location";
  recordId: string;
}

export type HumEntry =
  | { at: "source"; source: SourceRef; place: ActivityPlace }
  | { at: "request"; requestId: string; source: SourceRef }
  /** A record or page the reader opened after Back, as `entryShows` names it. */
  | { at: "screen"; shows: string };

/** A history entry Hum stamped: this Shell's token, its site and its place in the tab. */
export interface Stamp {
  token: string;
  siteId: string;
  idx: number;
  entry: HumEntry;
}

const KEY = "humReturn";

export function stampState(stamp: Stamp): Record<string, unknown> {
  return { [KEY]: stamp };
}

/** Whether any sign-in of Hum's stamped this entry, this one or an earlier. */
export const everStamped = (state: unknown): boolean =>
  isObject(state) && KEY in state;

const isText = (v: unknown): v is string => typeof v === "string";
const isNumber = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v);
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null;

function sourceOf(v: unknown): SourceRef | null {
  if (!isObject(v)) return null;
  const { table, recordId } = v;
  if (table !== "work_order" && table !== "asset" && table !== "location")
    return null;
  if (!isText(recordId)) return null;
  return { table, recordId };
}

function anchorOf(v: unknown): ActivityAnchor | null {
  if (!isObject(v)) return null;
  if (v.kind === "rule" && isText(v.entryId))
    return { kind: "rule", entryId: v.entryId };
  if (v.kind === "raised") return { kind: "raised" };
  if (!isText(v.requestId)) return null;
  if (
    v.kind === "carried" &&
    Array.isArray(v.commentIds) &&
    v.commentIds.every(isText)
  )
    return {
      kind: "carried",
      requestId: v.requestId,
      commentIds: v.commentIds,
    };
  if (v.kind === "entry" && isText(v.entryId))
    return { kind: "entry", requestId: v.requestId, entryId: v.entryId };
  return null;
}

function placeOf(v: unknown): ActivityPlace | null {
  if (!isObject(v)) return null;
  const anchor = anchorOf(v.anchor);
  if (!anchor || !isNumber(v.offset) || !isNumber(v.scrollTop)) return null;
  if (v.kind !== null && !isText(v.kind)) return null;
  return { kind: v.kind, anchor, offset: v.offset, scrollTop: v.scrollTop };
}

/**
 * The stamp on a history entry, only when this Shell (`token`) wrote it at
 * the open site. Anything else is stale: another sign-in, another site, or
 * not Hum's, and never reopens anything.
 */
export function readStamp(
  state: unknown,
  token: string,
  siteId: string,
): Stamp | null {
  const raw = isObject(state) ? state[KEY] : null;
  if (!isObject(raw) || raw.token !== token || raw.siteId !== siteId)
    return null;
  if (!isNumber(raw.idx) || !isObject(raw.entry)) return null;
  const stamp = { token, siteId, idx: raw.idx };
  if (raw.entry.at === "screen")
    return isText(raw.entry.shows) && screenOf(raw.entry.shows)
      ? { ...stamp, entry: { at: "screen", shows: raw.entry.shows } }
      : null;
  const source = sourceOf(raw.entry.source);
  if (!source) return null;
  if (raw.entry.at === "source") {
    const place = placeOf(raw.entry.place);
    return place ? { ...stamp, entry: { at: "source", source, place } } : null;
  }
  if (raw.entry.at === "request" && isText(raw.entry.requestId))
    return {
      ...stamp,
      entry: { at: "request", requestId: raw.entry.requestId, source },
    };
  return null;
}

/** The stamp on the entry a record's Activity was opened from. */
export function sourceStamp(
  idx: number,
  token: string,
  siteId: string,
  { table, recordId }: SourceRef,
  place: ActivityPlace,
): Stamp {
  const source = { table, recordId };
  return { token, siteId, idx, entry: { at: "source", source, place } };
}

/**
 * The two stamps an open from Activity writes: the source in place, then the
 * request. The source goes in by id; its name stays on the page.
 */
export function openStamps(
  here: number | null,
  token: string,
  siteId: string,
  { table, recordId }: SourceRef,
  place: ActivityPlace,
  requestId: string,
): { source: Stamp; request: Stamp } {
  const idx = here ?? 0;
  const source = { table, recordId };
  return {
    source: sourceStamp(idx, token, siteId, source, place),
    request: {
      token,
      siteId,
      idx: idx + 1,
      entry: { at: "request", requestId, source },
    },
  };
}

/** A line of Activity as far as its link goes (`CommentActivityItem`). */
export type AnchorLine =
  | {
      kind: "carried";
      from: { request_id: string };
      comments: readonly { id: string }[];
    }
  | { kind: "entry"; entry: { id: string; request?: { id: string } | null } }
  | { kind: "comment" };

/** Whether a line shows a link to a request (#764): the order links show in. */
export function linksTo(line: AnchorLine): boolean {
  return (
    line.kind === "carried" || (line.kind === "entry" && !!line.entry.request)
  );
}

export function anchorFor(line: AnchorLine): RequestAnchor | null {
  if (line.kind === "carried")
    return {
      kind: "carried",
      requestId: line.from.request_id,
      commentIds: line.comments.map((c) => c.id),
    };
  if (line.kind === "entry" && line.entry.request)
    return {
      kind: "entry",
      requestId: line.entry.request.id,
      entryId: line.entry.id,
    };
  return null;
}

/**
 * The anchor's link among the lines' links, counted in the order they
 * show, or -1. A carried run is the run from the same request holding any
 * of the run's comments, so a newer comment or a withdrawn one doesn't lose it.
 */
export function findAnchor(
  lines: readonly AnchorLine[],
  anchor: RequestAnchor,
): number {
  const linked = lines.filter(linksTo);
  return linked.findIndex((line) =>
    anchor.kind === "carried"
      ? line.kind === "carried" &&
        line.from.request_id === anchor.requestId &&
        line.comments.some((c) => anchor.commentIds.includes(c.id))
      : line.kind === "entry" && line.entry.id === anchor.entryId,
  );
}

/** Whether the line that was opened from is in the list. */
export const hasAnchor = (
  lines: readonly AnchorLine[],
  anchor: EntryAnchor,
): boolean =>
  anchor.kind === "rule"
    ? lines.some((l) => l.kind === "entry" && l.entry.id === anchor.entryId)
    : findAnchor(lines, anchor) >= 0;

/**
 * The next step of a return once Activity shows: put the link back, wait for
 * the list, load the next older page, or fall back when the whole list is in
 * and the link is gone. A failed load waits at Activity's head (`failed`) for
 * `Try again` or the connection.
 */
export function restoreStep(now: {
  found: boolean;
  loading: boolean;
  failed: boolean;
  hasMore: boolean;
  more: "idle" | "loading" | "failed";
}): "place" | "wait" | "failed" | "more" | "fallback" {
  if (now.loading) return "wait";
  if (now.found) return "place";
  if (now.failed) return "failed";
  if (now.hasMore)
    return now.more === "idle"
      ? "more"
      : now.more === "failed"
        ? "failed"
        : "wait";
  return "fallback";
}

/**
 * What the reader's input does to a pending return (DESIGN.md › Going back
 * › Changed data). Pressing Activity's own Try again, by pointer, touch,
 * `Enter` or `Space`, resumes it; `Tab` waits to see where focus lands;
 * anything else (a scroll, another control, a key) ends it.
 */
export function returnInput(input: {
  type: string;
  key?: string;
  onRetry: boolean;
}): "end" | "keep" | "focus" {
  if (input.key === "Tab") return "focus";
  if (!input.onRetry || input.type === "wheel") return "end";
  if (input.type !== "keydown") return "keep";
  return input.key === "Enter" || input.key === " " ? "keep" : "end";
}

/** The Kind to return to: the one picked, even at 0, or All when it no longer exists. */
export function returnKind(
  kind: string | null,
  kinds: readonly string[],
): string | null {
  return kind !== null && kinds.includes(kind) ? kind : null;
}

const clamp = (n: number, low: number, high: number) =>
  Math.min(Math.max(n, low), Math.max(low, high));

/**
 * The scroll that puts a link `offset` below the visible top again, within
 * the area's scroll bounds. A narrower or shorter area keeps the whole link
 * in view.
 */
export function scrollFor(now: {
  scrollTop: number;
  /** The link's top below the visible top now. */
  linkTop: number;
  linkHeight: number;
  offset: number;
  clientHeight: number;
  scrollHeight: number;
}): number {
  const offset = clamp(
    now.offset,
    0,
    now.clientHeight - Math.min(now.linkHeight, now.clientHeight),
  );
  return clamp(
    now.scrollTop + now.linkTop - offset,
    0,
    now.scrollHeight - now.clientHeight,
  );
}

interface Band {
  top: number;
  bottom: number;
}

/**
 * How far to scroll so a sticky bar no longer covers the link: down past a
 * bar pinned above it, up from one pinned below. 0 when nothing covers it.
 */
export function clearOf(link: Band, cover: Band, gap = 8): number {
  if (cover.bottom <= link.top || cover.top >= link.bottom) return 0;
  const above = cover.top + cover.bottom < link.top + link.bottom;
  return above
    ? -(cover.bottom - link.top + gap)
    : link.bottom - cover.top + gap;
}

/**
 * The surviving Activity entry (a comment, an event or a request link) to
 * focus when the original link is gone: of those showing in the view, the one
 * whose visible top is nearest where the link sat. -1 when none shows.
 */
export function nearestEntry(
  entries: readonly Band[],
  view: Band,
  offset: number,
): number {
  let best = -1;
  let distance = Number.POSITIVE_INFINITY;
  entries.forEach((entry, i) => {
    if (entry.bottom <= view.top || entry.top >= view.bottom) return;
    const d = Math.abs(Math.max(entry.top, view.top) - view.top - offset);
    if (d < distance) {
      best = i;
      distance = d;
    }
  });
  return best;
}

/** A focused control, told apart from its look-alikes on the page by count. */
export interface FocusMark {
  tag: string;
  role: string;
  label: string;
  nth: number;
}

export interface Focusable {
  tag: string;
  role: string;
  label: string;
}

const same = (a: Focusable, b: Focusable) =>
  a.tag === b.tag && a.role === b.role && a.label === b.label;

export function focusMark(
  all: readonly Focusable[],
  at: number,
): FocusMark | null {
  const it = all[at];
  if (!it) return null;
  return { ...it, nth: all.slice(0, at).filter((o) => same(o, it)).length };
}

/** The control a mark names, if it is still on the page, or -1. */
export function findMark(all: readonly Focusable[], mark: FocusMark): number {
  let seen = 0;
  for (let i = 0; i < all.length; i++) {
    const it = all[i];
    if (!it || !same(it, mark)) continue;
    if (seen === mark.nth) return i;
    seen++;
  }
  return -1;
}

/** The request view as it was left: each scrolling area's scroll and the focused control. */
export interface RequestPlace {
  scrolls: readonly { key: string; top: number }[];
  focus: FocusMark | null;
}

/** How the request view lands: its heading on a first open, as it was left on a repeat visit. */
export type RequestArrival =
  | { kind: "heading" }
  | { kind: "revisit"; place: RequestPlace };

/** The crumb's first item: `Notifications`, the source's name, `Back` or S1's bar. */
export type CrumbFirst =
  | { kind: "notifications" }
  | { kind: "name"; name: string }
  | { kind: "back" }
  | { kind: "bar" };

/**
 * The crumb's first item on the request view (#764). A first open from
 * Activity names the source as the reader just saw it. A replay (Back or
 * Forward) has the source by id only, so it names it from what is read
 * again: S1's bar until the request is read and may be seen and the source
 * is read too, then its name, or `Back` when it can't be named.
 */
export function sourceCrumb(now: {
  /** The name a first open was given; null on a replay or with no source. */
  live: string | null;
  /** Opened again from a history entry. */
  replay: boolean;
  /** The request is read and may be seen. */
  shown: boolean;
  /** Nothing is read yet: S1. */
  loading: boolean;
  /** The source's name as read since: undefined while it loads, null when it isn't there. */
  fresh: string | null | undefined;
}): CrumbFirst {
  if (!now.replay)
    return now.live === null
      ? { kind: "notifications" }
      : { kind: "name", name: now.live };
  if (!now.shown) return now.loading ? { kind: "bar" } : { kind: "back" };
  if (now.fresh === undefined) return { kind: "bar" };
  return now.fresh === null
    ? { kind: "back" }
    : { kind: "name", name: now.fresh };
}

/**
 * The assets a replayed request view may name (#768). Shell's rows were read
 * before the Back or Forward, so an asset source comes only from the view's
 * own read of it, `fresh`: undefined while it loads, null when refused. Until
 * then its row is left out, and `name` is what `sourceCrumb` is given.
 */
export function replayAssets<A extends { id: string; name: string }>(
  rows: readonly A[],
  replay: SourceRef | undefined,
  fresh: A | null | undefined,
): { rows: readonly A[]; name: string | null | undefined } {
  if (replay?.table !== "asset") return { rows, name: undefined };
  const others = rows.filter((a) => a.id !== replay.recordId);
  return fresh
    ? { rows: [...others, fresh], name: fresh.name }
    : { rows: others, name: fresh };
}

/**
 * WorkOrdersPage's key (#768): each Back or Forward that opens a work order
 * counts, so the page mounts afresh and nothing it read before shows.
 */
export const workOrdersKey = (siteId: string, replays: number): string =>
  `${siteId}:${replays}`;

/** What a person chose on a page, as the page last kept it, by mount. */
export interface KeptChoices<C> {
  siteId: string;
  replays: number;
  choices: C;
}

/**
 * The choices a mount starts from (#768): a Back or Forward's fresh mount
 * keeps what the person chose (filters, Kind, scroll), never what was read.
 * An ordinary open, or another site, starts afresh.
 */
export const keptChoices = <C>(
  kept: KeptChoices<C> | null,
  siteId: string,
  replays: number,
): C | null =>
  kept !== null && kept.siteId === siteId && kept.replays !== replays
    ? kept.choices
    : null;

/** Apply each replay offset once its scroller is present with fresh rows (#768). */
export function restoreWorkOrderScroll(
  pending: Partial<Record<"list" | "queue", number>>,
  boxes: Partial<Record<"list" | "queue", { scrollTop: number } | null>>,
) {
  for (const kind of ["list", "queue"] as const) {
    const box = boxes[kind];
    const offset = pending[kind];
    if (!box || offset === undefined) continue;
    box.scrollTop = offset;
    delete pending[kind];
  }
}

/** What an entry shows, as Shell names what is on screen: `work_order:<id>`, `asset:<id>`, `request:<id>`, `automation_rule:<id>`. */
export const entryShows = (stamp: Stamp): string =>
  stamp.entry.at === "screen"
    ? stamp.entry.shows
    : stamp.entry.at === "request"
      ? `request:${stamp.entry.requestId}`
      : `${stamp.entry.source.table}:${stamp.entry.source.recordId}`;

/** A screen as Shell names it: a record by id (empty for none), or a page. */
export type Screen =
  | {
      kind: (typeof RECORDS)[number];
      id: string;
    }
  | { kind: "page"; page: string };

const RECORDS = [
  "work_order",
  "asset",
  "location",
  "request",
  "automation_rule",
] as const;

/** Reads Shell's name for a screen back; anything else is not one. */
export function screenOf(shows: string): Screen | null {
  const cut = shows.indexOf(":");
  if (cut < 0)
    return /^[a-z-]+$/.test(shows) ? { kind: "page", page: shows } : null;
  const kind = RECORDS.find((r) => r === shows.slice(0, cut));
  return kind ? { kind, id: shows.slice(cut + 1) } : null;
}

/** The stamp for a record or page the reader opened after Back: its name only. */
export function screenStamp(
  idx: number,
  token: string,
  siteId: string,
  shows: string,
): Stamp {
  return { token, siteId, idx, entry: { at: "screen", shows } };
}

/**
 * What the reader opening a record or page of their own does to the tab
 * (#768). With entries ahead, one entry is added for it, so the browser drops
 * the forward path as it does for any new navigation. On an entry added that
 * way, it is renamed in place. Otherwise the entry stays, marked left.
 */
export function leaveStep(now: {
  /** The entry the tab is on. */
  on: Stamp | null;
  /** The entry Hum shows. */
  here: Stamp | null;
  /** The tab has entries after the one it is on. */
  ahead: boolean;
}): "push" | "rename" | "mark" {
  if (!now.on || !now.here || now.on.idx !== now.here.idx) return "mark";
  if (now.ahead) return "push";
  return now.on.entry.at === "screen" ? "rename" : "mark";
}

/**
 * Whether the reader has opened a record or page of their own since Hum last
 * showed an entry, so the entries ahead of it are no longer Forward's (#768).
 * Hum's own move counts once it settles on its entry, or on no record at all
 * (an asset gone or refused); filtering and scrolling change nothing shown.
 */
export function movedOn(
  armed: boolean,
  now: { shows: string; expected: string | null; settling: boolean },
): { armed: boolean; left: boolean } {
  if (now.settling || now.expected === null) return { armed, left: false };
  if (now.shows === now.expected) return { armed: true, left: false };
  if (!armed) return { armed: now.shows.endsWith(":"), left: false };
  return { armed: false, left: true };
}
