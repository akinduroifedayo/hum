import {
  DEFAULT_UNITS,
  normaliseEmail,
  SETUP_STEPS,
  type SessionView,
  type SetupField,
  type SetupProblem,
  type SetupRequest,
  setupProblem,
  type Units,
} from "@hum/session";
import type { Failure, Result, SetupState } from "./auth-api.ts";
import { authCopy } from "./auth-copy.ts";
import { firstName, type Remembered, rememberedFrom } from "./device.ts";

/** Foundation rule 8: sign-in pauses for 15 minutes. */
export const PAUSE_MS = 15 * 60 * 1000;
/** Long enough for the signed-in moment's dock stagger to finish. */
export const ENTER_MS = 700;

export type SetupStep = 1 | 2 | 3;

export interface SetupForm {
  organisation: string;
  units: Units;
  name: string;
  email: string;
  password: string;
  siteName: string;
  siteCode: string;
  /** An IANA zone, or "" while the typed text names none. */
  timeZone: string;
  currency: string;
}

/** The fields a person types into; units are picked. */
export type SetupTextField = Exclude<keyof SetupForm, "units">;

export type SheetNote = { kind: "no_connection" } | { kind: "server_error" };

export type SignInNote =
  | SheetNote
  | { kind: "wrong_details" }
  /** Paused for this (normalised) email. */
  | { kind: "paused"; email: string };

/** How the person reached the sign-in sheet. */
export type Arrival = "fresh" | "signed_out" | "session_ended";

export interface SignInScreen {
  kind: "sign_in";
  arrival: Arrival;
  email: string;
  password: string;
  note: SignInNote | null;
  busy: boolean;
}

export interface ForgotScreen {
  kind: "forgot";
  back: SignInScreen;
}

export interface FirstRunScreen {
  kind: "first_run";
  step: SetupStep;
  form: SetupForm;
  problem: { field: SetupField; problem: SetupProblem } | null;
  note: SheetNote | null;
  busy: boolean;
}

/** The sheet that fades out over the shell in the signed-in moment. */
export type LeavingSheet =
  | SignInScreen
  | FirstRunScreen
  | { kind: "choose_site" };

export interface SignedInScreen {
  kind: "signed_in";
  view: SessionView;
  /**
   * The open site's id, or null while the person chooses one (after a
   * sign-in with more than one site, DESIGN.md "Choose a site").
   */
  site: string | null;
  toast: { id: number; text: string; done: boolean } | null;
  leaving: LeavingSheet | null;
}

export type Screen =
  | { kind: "loading" }
  | SignInScreen
  | ForgotScreen
  | FirstRunScreen
  | SignedInScreen;

export interface AuthState {
  /** False until the server has said whether it is new and who is signed in. */
  booted: boolean;
  remembered: Remembered | null;
  /** The site this browser last opened, by id. */
  lastSite: string | null;
  screen: Screen;
}

export type AuthEvent =
  | {
      type: "booted";
      setup: Result<SetupState>;
      session: Result<SessionView> | null;
      defaults: { timeZone: string; currency: string };
    }
  | { type: "sign_in_edited"; field: "email" | "password"; value: string }
  | { type: "sign_in_sent" }
  | { type: "sign_in_answered"; result: Result<SessionView> }
  | { type: "pause_over" }
  | { type: "forgot_opened" }
  | { type: "forgot_closed" }
  | { type: "different_email" }
  | { type: "setup_edited"; field: SetupTextField; value: string }
  | { type: "units_picked"; units: Units }
  | { type: "setup_next" }
  | { type: "setup_back" }
  | { type: "setup_answered"; result: Result<SessionView> }
  | { type: "entered" }
  | { type: "site_opened"; site: string }
  /** `GET /api/session` read again, after the sites changed. */
  | { type: "session_reread"; result: Result<SessionView> }
  | { type: "sign_out_answered"; result: Result<null> };

export function initialAuthState(
  remembered: Remembered | null,
  lastSite: string | null = null,
): AuthState {
  return { booted: false, remembered, lastSite, screen: { kind: "loading" } };
}

/** The sites a person can open: those where they hold a role (as `sessionFromView`). */
export function openableSites(view: SessionView): SessionView["sites"] {
  return view.sites.filter((s) => s.roles.length > 0);
}

/** `wanted` when the person can still open it, else their first site. */
function siteToOpen(view: SessionView, wanted: string | null): string | null {
  const sites = openableSites(view);
  return (sites.find((s) => s.id === wanted) ?? sites[0])?.id ?? null;
}

function signInScreen(arrival: Arrival, email = ""): SignInScreen {
  return {
    kind: "sign_in",
    arrival,
    email,
    password: "",
    note: null,
    busy: false,
  };
}

function sheetNote(failure: Failure): SheetNote {
  return failure.error === "no_connection"
    ? { kind: "no_connection" }
    : { kind: "server_error" };
}

function setupInput(
  form: SetupForm,
): Omit<SetupRequest, "client" | "device_id"> {
  return {
    organisation: { name: form.organisation, units: form.units },
    admin: { name: form.name, email: form.email, password: form.password },
    site: {
      name: form.siteName,
      code: form.siteCode,
      time_zone: form.timeZone,
      currency: form.currency,
    },
  };
}

export function setupRequest(form: SetupForm, deviceId: string): SetupRequest {
  return { ...setupInput(form), client: "web", device_id: deviceId };
}

/** The first problem on this step's fields; earlier steps passed already. */
export function setupProblemForStep(
  form: SetupForm,
  step: SetupStep,
): { field: SetupField; problem: SetupProblem } | null {
  const problem = setupProblem(setupInput(form));
  return problem && SETUP_STEPS[step - 1]?.includes(problem.field)
    ? problem
    : null;
}

function stepOf(field: SetupField): SetupStep | null {
  const index = SETUP_STEPS.findIndex((fields) => fields.includes(field));
  return index === 0 ? 1 : index === 1 ? 2 : index === 2 ? 3 : null;
}

/**
 * Signed in, on the last-opened site. `choose` asks which site first when
 * there is more than one; a reload with a session never asks.
 */
function signedIn(
  state: AuthState,
  view: SessionView,
  leaving: SignInScreen | FirstRunScreen | null,
  toast: string | null,
  choose: boolean,
): AuthState {
  const site =
    choose && openableSites(view).length > 1
      ? null
      : siteToOpen(view, state.lastSite);
  return {
    booted: true,
    remembered: rememberedFrom(view),
    lastSite: site ?? state.lastSite,
    screen: {
      kind: "signed_in",
      view,
      site,
      toast: toast === null ? null : { id: 1, text: toast, done: true },
      leaving: site === null ? null : leaving,
    },
  };
}

function boot(
  state: AuthState,
  event: Extract<AuthEvent, { type: "booted" }>,
): AuthState {
  if (state.booted) return state;
  const current = state.screen.kind === "sign_in" ? state.screen : null;
  const signIn = (note: SheetNote | null): SignInScreen =>
    current ? { ...current, note } : { ...signInScreen("fresh"), note };

  const { setup, session } = event;
  if (!setup.ok) return { ...state, screen: signIn(sheetNote(setup.error)) };
  if (setup.value === "new") {
    return {
      ...state,
      booted: true,
      screen: {
        kind: "first_run",
        step: 1,
        form: {
          organisation: "",
          units: DEFAULT_UNITS,
          name: "",
          email: "",
          password: "",
          siteName: "",
          siteCode: "",
          ...event.defaults,
        },
        problem: null,
        note: null,
        busy: false,
      },
    };
  }
  if (session?.ok) return signedIn(state, session.value, null, null, false);
  const failure = session?.error;
  if (failure?.error === "no_connection" || failure?.error === "server_error")
    return { ...state, screen: signIn(sheetNote(failure)) };
  if (failure?.error === "session_ended")
    return {
      ...state,
      booted: true,
      screen: signInScreen("session_ended", state.remembered?.email ?? ""),
    };
  return { ...state, booted: true, screen: signIn(null) };
}

function answerSignIn(
  state: AuthState,
  screen: SignInScreen,
  result: Result<SessionView>,
): AuthState {
  if (result.ok) return signedIn(state, result.value, screen, null, true);
  const done = { ...screen, busy: false };
  switch (result.error.error) {
    case "wrong_details":
      return { ...state, screen: { ...done, note: { kind: "wrong_details" } } };
    case "paused":
      return {
        ...state,
        screen: {
          ...done,
          password: "",
          note: { kind: "paused", email: normaliseEmail(screen.email) },
        },
      };
    default:
      return { ...state, screen: { ...done, note: sheetNote(result.error) } };
  }
}

function answerSetup(
  state: AuthState,
  screen: FirstRunScreen,
  result: Result<SessionView>,
): AuthState {
  if (result.ok) {
    const view = result.value;
    const site = view.sites[0]?.name ?? screen.form.siteName.trim();
    return signedIn(
      state,
      view,
      screen,
      authCopy.setUp(view.organisation.name, site),
      false,
    );
  }
  const done = { ...screen, busy: false };
  const failure = result.error;
  if (failure.error === "already_set_up")
    return { ...state, screen: signInScreen("fresh") };
  if (failure.error === "invalid") {
    const step = stepOf(failure.field);
    return step
      ? {
          ...state,
          screen: {
            ...done,
            step,
            problem: { field: failure.field, problem: failure.problem },
          },
        }
      : { ...state, screen: { ...done, note: { kind: "server_error" } } };
  }
  return { ...state, screen: { ...done, note: sheetNote(failure) } };
}

export function authReducer(state: AuthState, event: AuthEvent): AuthState {
  const { screen } = state;
  if (event.type === "booted") return boot(state, event);

  if (screen.kind === "sign_in") {
    switch (event.type) {
      case "sign_in_edited": {
        const note = screen.note;
        const keep =
          note?.kind === "wrong_details"
            ? null
            : note?.kind === "paused" && event.field === "email"
              ? normaliseEmail(event.value) === note.email
                ? note
                : null
              : note;
        return {
          ...state,
          screen: { ...screen, [event.field]: event.value, note: keep },
        };
      }
      case "sign_in_sent":
        return canSignIn(screen)
          ? { ...state, screen: { ...screen, busy: true, note: null } }
          : state;
      case "sign_in_answered":
        return screen.busy ? answerSignIn(state, screen, event.result) : state;
      case "pause_over":
        return screen.note?.kind === "paused"
          ? { ...state, screen: { ...screen, note: null } }
          : state;
      case "forgot_opened":
        return screen.busy
          ? state
          : { ...state, screen: { kind: "forgot", back: screen } };
      case "different_email":
        return { ...state, screen: signInScreen("fresh") };
      default:
        return state;
    }
  }

  if (screen.kind === "forgot")
    return event.type === "forgot_closed"
      ? { ...state, screen: screen.back }
      : state;

  if (screen.kind === "first_run") {
    switch (event.type) {
      case "setup_edited":
      case "units_picked":
        return screen.busy
          ? state
          : {
              ...state,
              screen: {
                ...screen,
                form:
                  event.type === "units_picked"
                    ? { ...screen.form, units: event.units }
                    : { ...screen.form, [event.field]: event.value },
                problem: null,
                note: null,
              },
            };
      case "setup_next": {
        if (screen.busy) return state;
        const problem = setupProblemForStep(screen.form, screen.step);
        if (problem) return { ...state, screen: { ...screen, problem } };
        return {
          ...state,
          screen:
            screen.step === 3
              ? { ...screen, problem: null, note: null, busy: true }
              : { ...screen, step: (screen.step + 1) as SetupStep, note: null },
        };
      }
      case "setup_back":
        return screen.busy || screen.step === 1
          ? state
          : {
              ...state,
              screen: {
                ...screen,
                step: (screen.step - 1) as SetupStep,
                problem: null,
                note: null,
              },
            };
      case "setup_answered":
        return screen.busy ? answerSetup(state, screen, event.result) : state;
      default:
        return state;
    }
  }

  if (screen.kind === "signed_in") {
    switch (event.type) {
      case "entered":
        return { ...state, screen: { ...screen, leaving: null } };
      case "site_opened": {
        if (!openableSites(screen.view).some((s) => s.id === event.site))
          return state;
        return {
          ...state,
          lastSite: event.site,
          screen: {
            ...screen,
            site: event.site,
            leaving:
              screen.site === null ? { kind: "choose_site" } : screen.leaving,
          },
        };
      }
      case "session_reread": {
        const { result } = event;
        if (!result.ok) {
          const failure = result.error.error;
          if (failure === "session_ended")
            return {
              ...state,
              screen: signInScreen(
                "session_ended",
                state.remembered?.email ?? "",
              ),
            };
          return failure === "signed_out"
            ? { ...state, screen: signInScreen("fresh") }
            : state;
        }
        const view = result.value;
        const site =
          screen.site === null ? null : siteToOpen(view, screen.site);
        return {
          ...state,
          remembered: rememberedFrom(view),
          lastSite: site ?? state.lastSite,
          screen: { ...screen, view, site },
        };
      }
      case "sign_out_answered": {
        const failure = event.result.ok ? null : event.result.error;
        if (
          failure?.error === "no_connection" ||
          failure?.error === "server_error"
        ) {
          const text =
            failure.error === "no_connection"
              ? authCopy.signOutNeedsConnection
              : authCopy.serverErrorTitle;
          return {
            ...state,
            screen: {
              ...screen,
              toast: { id: (screen.toast?.id ?? 0) + 1, text, done: false },
            },
          };
        }
        return { ...state, screen: signInScreen("signed_out") };
      }
      default:
        return state;
    }
  }

  return state;
}

/** False while a sign-in is out, or while paused for the email as typed. */
export function canSignIn(screen: SignInScreen): boolean {
  if (screen.busy) return false;
  const note = screen.note;
  return !(
    note?.kind === "paused" && normaliseEmail(screen.email) === note.email
  );
}

export interface SignInText {
  title: string;
  help: string;
  /** The footer line; `action` is the link that follows it. */
  foot: { text: string; action: string | null };
}

export function signInText(
  screen: SignInScreen,
  remembered: Remembered | null,
): SignInText {
  const organisation = remembered?.organisation ?? null;
  const title = organisation
    ? authCopy.signInTo(organisation)
    : authCopy.signInTo(authCopy.hum);
  if (screen.arrival === "session_ended") {
    return {
      title: authCopy.sessionEndedTitle,
      help: authCopy.sessionEndedHelp(organisation ?? authCopy.hum),
      foot: remembered
        ? {
            text: authCopy.notYou(firstName(remembered.name)),
            action: authCopy.differentEmail,
          }
        : { text: authCopy.newToHum, action: null },
    };
  }
  return {
    title,
    help:
      screen.arrival === "signed_out"
        ? authCopy.signedOutHelp
        : authCopy.signInHelp,
    foot: { text: authCopy.newToHum, action: null },
  };
}

/** The signed-out status bar's state, beside `Hum`: `No connection` when offline. */
export function signedOutStatus(
  state: AuthState,
  online: boolean,
): string | null {
  const { screen } = state;
  const note =
    screen.kind === "sign_in" || screen.kind === "first_run"
      ? screen.note
      : screen.kind === "forgot"
        ? screen.back.note
        : null;
  return !online || note?.kind === "no_connection"
    ? authCopy.noConnection
    : null;
}
