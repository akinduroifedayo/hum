import type { GuestEndReason, SessionLoss } from "@hum/session";
import type { TokenLoss } from "../sync/person-store.ts";
import { siteChoices } from "./choose-site.ts";
import type { Profile } from "./profile.ts";
import type { SavedToken } from "./saved.ts";

/** The server a phone that never signed in talks to, and whether the person typed it. */
export interface ServerChoice {
  address: string;
  custom: boolean;
}

export type FirstRunStep = 0 | 1 | 2;

/** Why the sign-in screen opened, when that changes what it says. */
export type SignInNotice = "signed-out" | "no-connection" | "already-set-up";

/** Which screen the app shows, with what that screen needs. No navigation library. */
export type AppState =
  | { kind: "booting" }
  /** A phone that never signed in, asking the server whether it is set up. */
  | { kind: "checking"; server: ServerChoice }
  | { kind: "first-run"; server: ServerChoice; step: FirstRunStep }
  | {
      kind: "sign-in";
      /** Set on a phone that never signed in: it shows the server row. */
      server: ServerChoice | null;
      /** Set on a phone that signed in before: `Sign in to <Organisation>`. */
      profile: Profile | null;
      email: string;
      notice: SignInNotice | null;
    }
  | {
      kind: "session-ended";
      profile: Profile;
      /**
       * A guest's access ended (#176): why, when Hum has said, and nothing
       * about their work.
       */
      guest?: GuestEndReason | "unsaid";
    }
  | { kind: "choose-site"; profile: Profile; token: string }
  | {
      kind: "signed-in";
      profile: Profile;
      token: string;
      /** `boot` checks the session in the background; `setup` shows the done toast. */
      via: "boot" | "sign-in" | "setup";
    };

export type AppEvent =
  | {
      type: "booted";
      profile: Profile | null;
      token: SavedToken | null;
      humCloud: string;
    }
  | {
      type: "setup-checked";
      server: ServerChoice;
      answer: "new" | "ready" | "unreachable";
    }
  | { type: "first-run-step"; step: FirstRunStep }
  | { type: "first-run-cancel" }
  | { type: "already-set-up" }
  | {
      type: "signed-in";
      profile: Profile;
      token: string;
      via: "sign-in" | "setup";
    }
  /** The server answered 401 to this phone's token. */
  | { type: "session-lost"; error: SessionLoss | TokenLoss }
  | { type: "site-chosen"; siteCode: string }
  /** The person signed out. */
  | { type: "signed-out" }
  /** A change to the signed-in profile: the site shown, a fresher session view, the last sync. */
  | { type: "profile-changed"; change: (profile: Profile) => Profile }
  | { type: "different-email" };

const signIn = (
  profile: Profile,
  notice: SignInNotice | null,
  email = profile.view.person.email,
): AppState => ({ kind: "sign-in", server: null, profile, email, notice });

const freshSignIn = (
  server: ServerChoice,
  notice: SignInNotice | null,
): AppState => ({ kind: "sign-in", server, profile: null, email: "", notice });

/**
 * The screen for what the phone holds when it opens. Signed in only when the
 * token was issued to the profile's person on the profile's server; any other
 * token opens no store.
 */
function opened(
  profile: Profile | null,
  token: SavedToken | null,
  humCloud: string,
): AppState {
  if (
    profile &&
    token?.personId === profile.view.person.id &&
    token.server === profile.server
  )
    return { kind: "signed-in", profile, token: token.token, via: "boot" };
  if (profile?.ended === "restored" || profile?.ended === "session_ended")
    return { kind: "session-ended", profile };
  if (profile)
    return signIn(
      profile,
      profile.ended === "signed_out" ? "signed-out" : null,
    );
  return { kind: "checking", server: { address: humCloud, custom: false } };
}

export const initialState: AppState = { kind: "booting" };

/** Pure: events that make no sense on the current screen leave it as it is. */
export function reduce(state: AppState, event: AppEvent): AppState {
  switch (event.type) {
    case "booted":
      return state.kind === "booting"
        ? opened(event.profile, event.token, event.humCloud)
        : state;
    case "setup-checked":
      if (state.kind !== "checking" && state.kind !== "sign-in") return state;
      if (event.answer === "new")
        return { kind: "first-run", server: event.server, step: 0 };
      return freshSignIn(
        event.server,
        event.answer === "unreachable" ? "no-connection" : null,
      );
    case "first-run-step":
      return state.kind === "first-run"
        ? { ...state, step: event.step }
        : state;
    case "first-run-cancel":
      return state.kind === "first-run"
        ? freshSignIn(state.server, null)
        : state;
    case "already-set-up":
      return state.kind === "first-run"
        ? freshSignIn(state.server, "already-set-up")
        : state;
    case "signed-in":
      if (
        state.kind !== "sign-in" &&
        state.kind !== "session-ended" &&
        state.kind !== "first-run"
      )
        return state;
      if (event.via === "sign-in" && siteChoices(event.profile).length > 1)
        return {
          kind: "choose-site",
          profile: event.profile,
          token: event.token,
        };
      return {
        kind: "signed-in",
        profile: event.profile,
        token: event.token,
        via: event.via,
      };
    case "site-chosen":
      return state.kind === "choose-site"
        ? {
            kind: "signed-in",
            profile: { ...state.profile, siteCode: event.siteCode },
            token: state.token,
            via: "sign-in",
          }
        : state;
    case "session-lost":
      if (state.kind !== "signed-in" && state.kind !== "choose-site")
        return state;
      if (
        typeof event.error === "object" ||
        event.error === "guest_access_ended"
      )
        return {
          kind: "session-ended",
          profile: { ...state.profile, ended: null },
          guest:
            typeof event.error === "object"
              ? event.error.guest_access_ended
              : "unsaid",
        };
      return event.error === "restored" || event.error === "session_ended"
        ? {
            kind: "session-ended",
            profile: { ...state.profile, ended: event.error },
          }
        : signIn({ ...state.profile, ended: null }, null);
    case "signed-out":
      return state.kind === "signed-in" || state.kind === "choose-site"
        ? signIn({ ...state.profile, ended: "signed_out" }, "signed-out")
        : state;
    case "profile-changed":
      return state.kind === "signed-in"
        ? { ...state, profile: event.change(state.profile) }
        : state;
    case "different-email":
      return state.kind === "session-ended"
        ? signIn(state.profile, null, "")
        : state;
  }
}

/** The profile a screen shows, kept on the phone whenever it changes. */
export function profileOf(state: AppState): Profile | null {
  return "profile" in state ? state.profile : null;
}
