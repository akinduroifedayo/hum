import { type PushWake, parsePushData } from "@hum/session";
import {
  decide,
  type Moment,
  type Posting,
  type Presented,
  posting,
  type Shown,
  signedOutPosting,
} from "./receive.ts";

/**
 * One wake on Android, start to finish (#414): the phone opens or fetches
 * its text and posts what `posting` says. The I/O comes in, so Node tests
 * drive it with fakes; `phone.ts` hands it expo-notifications and the API.
 */

/**
 * The wake out of a background task's payload: expo-notifications gives the
 * FCM data as `data`, sometimes as the JSON string `data.dataString`. A tap
 * (it carries `actionIdentifier`) is no wake.
 */
export function wakeOfTask(payload: unknown): PushWake | null {
  if (typeof payload !== "object" || payload === null) return null;
  const p = payload as Record<string, unknown>;
  if ("actionIdentifier" in p) return null;
  const data = p.data;
  const dataString =
    typeof data === "object" && data !== null
      ? (data as Record<string, unknown>).dataString
      : undefined;
  return (
    parsePushData(data) ??
    parsePushData(p) ??
    (typeof dataString === "string"
      ? parsePushData(parseJson(dataString))
      : null)
  );
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export interface WakeIo {
  /** The sealed text opened with the phone's key; rejects or is null when it can't. */
  open(wakeId: string, sealed: string): Promise<string | null>;
  /** The wake answer's body from the phone's own server; null without one. */
  fetch(wakeId: string): Promise<unknown>;
  /** The saved sign-in's token, null when signed out; asked as the wake starts and just before text goes up. */
  session(): Promise<string | null>;
  presented(): Promise<Presented[]>;
  show(posting: Posting): Promise<void>;
}

/**
 * How long the text may take. Before `inTime` it shows as itself; after,
 * the placeholder goes up and text that comes within `late` more replaces
 * it silently (DESIGN.md "Push notifications").
 */
export const WAKE_WAIT_MS = { inTime: 5_000, late: 15_000 };

async function textFor(wake: PushWake, io: WakeIo): Promise<Shown> {
  const opened = wake.sealed
    ? await io.open(wake.wakeId, wake.sealed).catch(() => null)
    : null;
  const sealed = decide(wake, opened, null);
  if (sealed.kind === "text") return sealed;
  const fetched = await io.fetch(wake.wakeId).catch(() => null);
  return decide(wake, null, fetched);
}

/** The text, or null when `ms` passes first. */
async function within(text: Promise<Shown>, ms: number): Promise<Shown | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const elapsed = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  try {
    return await Promise.race([text, elapsed]);
  } finally {
    clearTimeout(timer);
  }
}

/** The last tray step queued; the next one starts once it has finished. */
let trayQueue: Promise<void> = Promise.resolve();

/**
 * Reads the tray, then shows what it allows, one wake at a time, so two
 * wakes never judge the same tray and both alert. A sign-out that came while
 * the text was on its way wins: no record text goes up after it, nor after a
 * sign-in as anyone since the wake came (`session` is the sign-in it came to).
 */
function deliver(
  shown: Shown,
  wakeId: string,
  moment: Moment,
  session: string | null,
  io: WakeIo,
): Promise<void> {
  const step = async () => {
    const presented = await io.presented();
    const stillSignedIn =
      session !== null && (await io.session().catch(() => null)) === session;
    await io.show(
      shown.kind === "text" && !stillSignedIn
        ? signedOutPosting(wakeId, moment, presented)
        : posting(shown, wakeId, moment, presented),
    );
  };
  const done = trayQueue.then(step);
  trayQueue = done.catch(() => {});
  return done;
}

export async function receiveWake(
  wake: PushWake,
  io: WakeIo,
  wait: typeof WAKE_WAIT_MS = WAKE_WAIT_MS,
): Promise<void> {
  const session = await io.session().catch(() => null);
  const text = textFor(wake, io);
  const shown = await within(text, wait.inTime);
  if (shown) return deliver(shown, wake.wakeId, "in_time", session, io);
  await deliver({ kind: "placeholder" }, wake.wakeId, "in_time", session, io);
  const late = await within(text, wait.late);
  if (late) await deliver(late, wake.wakeId, "late", session, io);
}
