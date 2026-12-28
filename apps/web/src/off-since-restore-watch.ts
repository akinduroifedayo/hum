import type { OffSince, OffSinceApi } from "./off-since-restore-api.ts";

/** What one settles: a listed person or agent, or the site's mail or AI. */
export type OffKind = Exclude<keyof OffSince, "since">;

export interface OffSinceState {
  /** The site the answer is about; never show it at another. */
  siteId: string | null;
  /** Null while unknown, refused, or when there was never a restore. */
  off: OffSince | null;
  /** Whether the answer for the screen that opened is still to come. */
  checking: boolean;
}

const EMPTY: OffSinceState = { siteId: null, off: null, checking: false };

export interface OffSinceSeen {
  /** The open site, while this person is Admin there; null otherwise. */
  siteId: string | null;
  /** Which of the screens that settle these shows; null anywhere else. */
  screen: string | null;
  online: boolean;
  visible: boolean;
}

/** The same settings stay the same object, so no form is filled in twice. */
function unchanged(was: OffSince | null, now: OffSince | null) {
  if (!was || !now) return now;
  const keep = <T>(a: T, b: T) =>
    JSON.stringify(a) === JSON.stringify(b) ? a : b;
  return { ...now, mail: keep(was.mail, now.mail), ai: keep(was.ai, now.ai) };
}

/**
 * Keeps what a restore left off at the open site: read once as a screen that
 * settles it opens, once after something may have been settled, once when the
 * tab comes back, and once when the connection does if the last read was lost.
 * It never polls. Every answer about another site, or from before a save, is
 * dropped.
 */
export function createOffSinceWatch({
  api,
  tell,
}: {
  api: OffSinceApi;
  tell: { signedOut: () => void; refused: () => void };
}) {
  let state = EMPTY;
  const listeners = new Set<() => void>();
  let seen: OffSinceSeen = {
    siteId: null,
    screen: null,
    online: false,
    visible: true,
  };
  /** Sites no restore touched, which can't change while Hum runs. */
  const never = new Set<string>();
  let due = false;
  let reading = false;
  /** Raised to drop the answer to the read under way. */
  let readNo = 0;
  /** Counts each time Hum comes within reach. */
  let connection = 0;
  /** The connection the last read was lost on, until another is sent. */
  let lostOn: number | null = null;

  function update(change: Partial<OffSinceState>) {
    state = { ...state, ...change };
    for (const listener of listeners) listener();
  }
  function forget() {
    readNo++;
    reading = false;
    due = false;
    lostOn = null;
    if (state !== EMPTY) {
      state = EMPTY;
      for (const listener of listeners) listener();
    }
  }

  function next() {
    const { siteId, screen, online, visible } = seen;
    if (lostOn !== null && lostOn !== connection) due = true;
    if (siteId === null || screen === null || never.has(siteId)) due = false;
    if (due && !reading && online && visible && siteId) void read(siteId);
    const checking = due || reading;
    if (checking !== state.checking) update({ checking });
  }

  async function read(siteId: string) {
    due = false;
    reading = true;
    lostOn = null;
    const mine = ++readNo;
    const sentOn = connection;
    const result = await api.read(siteId);
    if (mine !== readNo) return;
    reading = false;
    if (result.ok) {
      if (result.value === null) never.add(siteId);
      update({ siteId, off: unchanged(state.off, result.value) });
    } else {
      const status =
        result.error.error === "server_error" ? result.error.status : null;
      // A Hum without this address answers 404 too, and has nothing to show.
      if (status === 401 || status === 403 || status === 404)
        update({ off: null });
      else lostOn = sentOn;
      if (status === 401) tell.signedOut();
      if (status === 403) tell.refused();
    }
    next();
  }

  return {
    snapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    set(change: Partial<OffSinceSeen>) {
      const was = seen;
      seen = { ...seen, ...change };
      const moved = seen.siteId !== was.siteId;
      if (seen.online && !was.online) connection++;
      if (moved) forget();
      if (
        seen.screen !== null &&
        (moved ||
          seen.screen !== was.screen ||
          (seen.visible && !was.visible)) &&
        !reading
      )
        due = true;
      next();
    },

    /** This one was just settled here: it goes at once, and Hum is asked again. */
    settled(kind: OffKind, id?: string) {
      const { off } = state;
      if (off) {
        const held = off[kind];
        if (Array.isArray(held)) {
          if (id === undefined || !held.includes(id)) return;
          update({ off: { ...off, [kind]: held.filter((h) => h !== id) } });
        } else {
          if (held === null) return;
          update({ off: { ...off, [kind]: null } });
        }
      }
      // An answer under way is from before it.
      readNo++;
      reading = false;
      due = true;
      next();
    },

    /** Forgets everything, until a screen opens again. */
    drop: forget,
  };
}
