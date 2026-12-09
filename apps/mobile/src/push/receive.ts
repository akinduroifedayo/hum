import { PUSH_DATA_KEYS, type PushWake, pushPlaceholder } from "@hum/session";
import { OPENS_BY_ID } from "../inbox/notifications.ts";

/**
 * What a phone signed in to a self-hosted Hum shows for one push (#414,
 * Notifications rule 10, DESIGN.md "Push notifications"): the text it opened
 * with its own key, else the text it fetched from its own server, else the
 * placeholder. Pure, so Node tests run it; `phone.ts` feeds it and posts what
 * it says.
 */

export interface PushRecord {
  table: string;
  id: string;
}

export type Shown =
  | {
      kind: "text";
      title: string;
      body: string;
      /** The record a tap opens; null when the phone opens no page for it. */
      record: PushRecord | null;
      notificationId: string;
    }
  | { kind: "placeholder" };

/** Text from either source, before the record is judged. */
interface WakeText {
  title: string;
  body: string;
  notificationId: string;
  table: string;
  id: string;
}

class BadText extends Error {}

function object(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw new BadText();
  return value as Record<string, unknown>;
}

function text(value: unknown): string {
  if (typeof value !== "string") throw new BadText();
  return value;
}

function filled(value: unknown): string {
  const v = text(value);
  if (v.trim() === "") throw new BadText();
  return v;
}

/**
 * The sealed plaintext the server wrote for this wake (`push.ts`):
 * `{ title, body, notification_id, record_table, record_id }` as JSON. The
 * seal binds the wake ID, so nothing here repeats it.
 */
function parseOpened(plaintext: unknown): WakeText {
  const v = object(JSON.parse(text(plaintext)));
  return {
    title: text(v.title),
    body: filled(v.body),
    notificationId: filled(v.notification_id),
    table: filled(v.record_table),
    id: filled(v.record_id),
  };
}

/** `GET /api/push/wakes/:wakeId`'s answer, only when it is for this wake. */
function parseFetched(answer: unknown, wake: PushWake): WakeText {
  const v = object(answer);
  if (text(v.wake_id) !== wake.wakeId) throw new BadText();
  const words = object(v.text);
  const row = object(v.notification);
  return {
    title: text(words.title),
    body: filled(words.body),
    notificationId: filled(row.id),
    table: filled(row.record_table),
    id: filled(row.record_id),
  };
}

/** The sources in the order they win: the phone's own key, then its server. */
const SOURCES = [
  { name: "opened", parse: (value: unknown) => parseOpened(value) },
  {
    name: "fetched",
    parse: (value: unknown, wake: PushWake) => parseFetched(value, wake),
  },
] as const;

function shownOf(words: WakeText): Shown {
  return {
    kind: "text",
    // A record with no code or title still gets a heading a person reads.
    title: words.title.trim() === "" ? pushPlaceholder().title : words.title,
    body: words.body,
    record: OPENS_BY_ID.includes(words.table)
      ? { table: words.table, id: words.id }
      : null,
    notificationId: words.notificationId,
  };
}

/**
 * What to show for `wake`. `opened` is the sealed plaintext the phone's
 * module opened, `fetched` the wake answer's body; either is null when there
 * was none. Anything malformed counts as none, so the worst case is the
 * placeholder.
 */
export function decide(
  wake: PushWake,
  opened: unknown,
  fetched: unknown,
): Shown {
  const given = { opened, fetched };
  for (const source of SOURCES) {
    const value = given[source.name];
    if (value === null || value === undefined) continue;
    try {
      return shownOf(source.parse(value, wake));
    } catch {
      // Malformed: the next source, else the placeholder.
    }
  }
  return { kind: "placeholder" };
}

// ---------------------------------------------------------------------------
// Posting it (the Android task; iOS shows through its extension)

/** One placeholder at a time: a newer one replaces it in place. */
export const PLACEHOLDER_ID = "hum-placeholder";

/** The data a text push carries for its tap (`tapTarget`). */
export const TAP_DATA_KEYS = {
  table: "hum_record_table",
  id: "hum_record_id",
} as const;

export interface PushContent {
  title: string;
  body: string;
  data: Record<string, string>;
  /** False is silent: no sound and, with no vibrate pattern, no vibration. */
  sound: "default" | false;
}

export interface PushRequest {
  identifier: string;
  content: PushContent;
}

export function notificationRequest(
  shown: Shown,
  wakeId: string,
  silent: boolean,
): PushRequest {
  const sound = silent ? false : "default";
  if (shown.kind === "placeholder")
    return {
      identifier: PLACEHOLDER_ID,
      content: {
        ...pushPlaceholder(),
        data: { [PUSH_DATA_KEYS.wake]: wakeId },
        sound,
      },
    };
  return {
    identifier: wakeId,
    content: {
      title: shown.title,
      body: shown.body,
      data: shown.record
        ? {
            [TAP_DATA_KEYS.table]: shown.record.table,
            [TAP_DATA_KEYS.id]: shown.record.id,
          }
        : {},
      sound,
    },
  };
}

/** A notification already in the tray. */
export interface Presented {
  identifier: string;
  data: unknown;
}

/**
 * When the answer reached the task: `in_time` before this wake's placeholder
 * went up, `late` after it.
 */
export type Moment = "in_time" | "late";

export interface Posting {
  /** A tray notification to take down first. */
  dismiss: string | null;
  post: PushRequest | null;
}

function placeholderUp(presented: readonly Presented[]): boolean {
  return presented.some((p) => p.identifier === PLACEHOLDER_ID);
}

/** This wake's placeholder is the one in the tray (a newer wake's replaces it). */
function ownPlaceholderUp(
  presented: readonly Presented[],
  wakeId: string,
): boolean {
  return presented.some(
    (p) =>
      p.identifier === PLACEHOLDER_ID &&
      typeof p.data === "object" &&
      p.data !== null &&
      (p.data as Record<string, unknown>)[PUSH_DATA_KEYS.wake] === wakeId,
  );
}

const NOTHING: Posting = { dismiss: null, post: null };

type Plan = (
  shown: Shown,
  wakeId: string,
  presented: readonly Presented[],
) => Posting;

/**
 * DESIGN.md "Push notifications": a placeholder already showing makes the
 * next one silent; late text replaces this wake's placeholder silently while
 * it still shows, and otherwise posts nothing.
 */
const PLANS: Record<Moment, Record<Shown["kind"], Plan>> = {
  in_time: {
    text: (shown, wakeId) => ({
      dismiss: null,
      post: notificationRequest(shown, wakeId, false),
    }),
    placeholder: (shown, wakeId, presented) => ({
      dismiss: null,
      post: notificationRequest(shown, wakeId, placeholderUp(presented)),
    }),
  },
  late: {
    text: (shown, wakeId, presented) =>
      ownPlaceholderUp(presented, wakeId)
        ? {
            dismiss: PLACEHOLDER_ID,
            post: notificationRequest(shown, wakeId, true),
          }
        : NOTHING,
    placeholder: () => NOTHING,
  },
};

export function posting(
  shown: Shown,
  wakeId: string,
  moment: Moment,
  presented: readonly Presented[],
): Posting {
  return PLANS[moment][shown.kind](shown, wakeId, presented);
}

/**
 * Signed out while the text was on its way: no record text goes up. The
 * placeholder takes its place unless one already shows, and late text leaves
 * this wake's placeholder as it is.
 */
export function signedOutPosting(
  wakeId: string,
  moment: Moment,
  presented: readonly Presented[],
): Posting {
  return moment === "in_time" && !placeholderUp(presented)
    ? {
        dismiss: null,
        post: notificationRequest({ kind: "placeholder" }, wakeId, false),
      }
    : NOTHING;
}

// ---------------------------------------------------------------------------
// Tapping it

export type TapTarget =
  | { kind: "record"; table: string; id: string }
  | {
      kind: "inbox";
    };

function recordIn(value: unknown): PushRecord | null {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return null;
  const v = value as Record<string, unknown>;
  const table = v[TAP_DATA_KEYS.table];
  const id = v[TAP_DATA_KEYS.id];
  return typeof table === "string" &&
    table !== "" &&
    typeof id === "string" &&
    id !== ""
    ? { table, id }
    : null;
}

/**
 * Where a tap goes, from the notification's `content.data`: Android's local
 * notification carries the keys itself; iOS gives the extension's `body`
 * entry, or the whole payload with them under `body`. A placeholder, or
 * anything else, opens the Inbox.
 */
export function tapTarget(data: unknown): TapTarget {
  const record =
    recordIn(data) ??
    (typeof data === "object" && data !== null
      ? recordIn((data as Record<string, unknown>).body)
      : null);
  return record ? { kind: "record", ...record } : { kind: "inbox" };
}
