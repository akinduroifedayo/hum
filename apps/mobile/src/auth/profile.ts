import { parseSessionView, type SessionView } from "@hum/session";

/** Why the phone is no longer signed in, as the server or the person said. */
export type EndReason = "restored" | "signed_out" | "session_ended";

/**
 * What the phone keeps about the last person who signed in on it. None of it
 * is secret (the token lives in the secure store), and it stays after sign-out
 * so the next screen can say `Sign in to <Organisation>`.
 */
export interface Profile {
  /** The Hum server's address, without a trailing slash. */
  server: string;
  view: SessionView;
  /** The site the shell last showed. */
  siteCode: string | null;
  /** Set when the session ended or the person signed out; null while signed in. */
  ended: EndReason | null;
  /** When a pull last finished, in ms since the epoch. */
  syncedAt: number | null;
}

export function newProfile(server: string, view: SessionView): Profile {
  return { server, view, siteCode: null, ended: null, syncedAt: null };
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const textOrNull = (value: unknown): string | null =>
  typeof value === "string" ? value : null;

/**
 * A view saved before sites carried a currency (#65) has none on its sites.
 * It reads with an empty currency until the next session answer fills it in,
 * so the person stays signed in.
 */
function withCurrency(view: unknown): unknown {
  if (!isObject(view) || !Array.isArray(view.sites)) return view;
  return {
    ...view,
    sites: view.sites.map((site) =>
      isObject(site) && site.currency === undefined
        ? { ...site, currency: "" }
        : site,
    ),
  };
}

/** Reads a saved profile, or null when there is none or it no longer reads. */
export function parseProfile(text: string | null): Profile | null {
  if (text === null) return null;
  try {
    const body: unknown = JSON.parse(text);
    if (!isObject(body) || typeof body.server !== "string") return null;
    return {
      server: body.server,
      view: parseSessionView(withCurrency(body.view)),
      siteCode: textOrNull(body.siteCode),
      ended:
        body.ended === "restored" ||
        body.ended === "signed_out" ||
        body.ended === "session_ended"
          ? body.ended
          : null,
      syncedAt: typeof body.syncedAt === "number" ? body.syncedAt : null,
    };
  } catch {
    return null;
  }
}

/** First name for `Not <first name>?`. */
export function firstName(profile: Profile): string {
  return profile.view.person.name.trim().split(/\s+/)[0] ?? "";
}
