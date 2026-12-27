import {
  DEFAULT_UNITS,
  type GuestEndReason,
  type LinkInfo,
  nameProblem,
  normaliseEmail,
  passwordProblem,
  SETUP_STEPS,
  type SessionView,
  type SetupField,
  type SetupProblem,
  type SetupRequest,
  setupProblem,
  type Units,
} from "@hum/session";
import type { Result, SetupState } from "./auth-api.ts";
import { authCopy } from "./auth-copy.ts";
import { firstName, type Remembered, rememberedFrom } from "./device.ts";
import type { LinkResult, LinkRoute } from "./links.ts";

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
export type Arrival = "fresh" | "signed_out" | "session_ended" | "guest_ended";

export interface SignInScreen {
  kind: "sign_in";
  arrival: Arrival;
  /** With `guest_ended`: why a guest's access ended (#176), nothing more. */
  guest?: GuestEndReason;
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

/** The web's first run opens here (#1487). */
export interface SetupChoiceScreen {
  kind: "setup_choice";
  choice: "fresh" | "restore";
  fresh: FirstRunScreen;
}

/** Restoring from an export; `restore-flow.ts` holds where it has got to. */
export interface RestoreScreen {
  kind: "restore";
  back: SetupChoiceScreen;
}

/** Your name shows only on an invite; a reset sets just the password. */
export type LinkField = "name" | "password";

export type LinkStep =
  | { kind: "reading"; note: SheetNote | null }
  | {
      kind: "form";
      info: Extract<LinkInfo, { state: "ok" }>;
      name: string;
      password: string;
      problem: { field: LinkField; problem: SetupProblem } | null;
      note: SheetNote | null;
      busy: boolean;
    }
  /** Used, expired, replaced or unknown: one screen for all (Foundation rule 8). */
  | { kind: "broken" };

/** An invite or reset link opened in this browser: set a password, then signed in. */
export interface LinkScreen {
  kind: "link";
  route: LinkRoute;
  step: LinkStep;
}

export type LeavingSheet =
  | SignInScreen
  | FirstRunScreen
  | { kind: "choose_site" };

export interface SignedInScreen {
  kind: "signed_in";
  view: SessionView;
  site: string | null;
  toast: { id: number; text: string; done: boolean } | null;
  leaving: LeavingSheet | null;
}

export type Screen =
  | { kind: "loading" }
  | SignInScreen
  | ForgotScreen
  | SetupChoiceScreen
  | FirstRunScreen
  | RestoreScreen
  | LinkScreen
  | SignedInScreen;

export interface AuthState {
  /** False until the server has said whether it is new and who is signed in. */
  booted: boolean;
  /** Goes up with each sign-in, the same person's included. */
  signInId: number;
  remembered: Remembered | null;
  lastSite: string | null;
  screen: Screen;
}

export type AuthEvent =
  | {
      type: "booted";
      setup: Result<SetupState>;
      session: Result<SessionView> | null;
      /** This browser has a restore to go back to, or to watch. */
      restore?: boolean;
      defaults: { timeZone: string; currency: string };
    }
  | { type: "sign_in_edited"; field: "email" | "password"; value: string }
  | { type: "sign_in_sent" }
  | { type: "sign_in_answered"; result: Result<SessionView> }
  | { type: "pause_notice_dismissed" }
  | { type: "paused_sign_in_retried" }
  | { type: "forgot_opened" }
  | { type: "forgot_closed" }
  | { type: "different_email" }
  | { type: "setup_choice_picked"; choice: SetupChoiceScreen["choice"] }
  | { type: "setup_choice_made" }
  | { type: "restore_back" }
  /** The restore ended, or somebody else set Hum up: open Hum afresh. */
  | { type: "restore_over" }
  | { type: "setup_edited"; field: SetupTextField; value: string }
  | { type: "units_picked"; units: Units }
  | { type: "setup_next" }
  | { type: "setup_back" }
  | { type: "setup_answered"; result: Result<SessionView> }
  | { type: "reconnected" }
  | { type: "entered" }
  | { type: "site_opened"; site: string }
  /** `signInId` is the sign-in that asked. */
  | { type: "session_reread"; signInId: number; result: Result<SessionView> }
  | { type: "sign_out_answered"; result: Result<null> }
  | { type: "link_read"; result: LinkResult<LinkInfo> }
  | { type: "link_edited"; field: LinkField; value: string }
  | { type: "link_sent" }
  | { type: "link_answered"; result: LinkResult<SessionView> }
  | { type: "link_left" };

export function initialAuthState(
  remembered: Remembered | null,
  lastSite: string | null = null,
  link: LinkRoute | null = null,
): AuthState {
  const screen: Screen = link
    ? {
        kind: "link",
        route: link,
        step: link.token ? { kind: "reading", note: null } : { kind: "broken" },
      }
    : { kind: "loading" };
  return { booted: false, signInId: 0, remembered, lastSite, screen };
}

export function openableSites(view: SessionView): SessionView["sites"] {
  // A guest opens their one site, where they hold no role (#176).
  const guest = view.guest;
  return view.sites.filter((s) =>
    guest ? s.id === guest.site_id : s.roles.length > 0,
  );
}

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

function sheetNote(failure: { error: string }): SheetNote {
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

export function setupWaitsForConnection(
  screen: FirstRunScreen,
  online: boolean,
): boolean {
  return screen.step === 3 && !online;
}

export function firstRunNote(
  screen: FirstRunScreen,
  online: boolean,
): SheetNote | null {
  return setupWaitsForConnection(screen, online)
    ? { kind: "no_connection" }
    : screen.note;
}

function stepOf(field: SetupField): SetupStep | null {
  const index = SETUP_STEPS.findIndex((fields) => fields.includes(field));
  return index === 0 ? 1 : index === 1 ? 2 : index === 2 ? 3 : null;
}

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
    signInId: state.signInId + 1,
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
  if (state.booted || state.screen.kind === "link") return state;
  const current = state.screen.kind === "sign_in" ? state.screen : null;
  const signIn = (note: SheetNote | null): SignInScreen =>
    current ? { ...current, note } : { ...signInScreen("fresh"), note };

  const { setup, session } = event;
  if (!setup.ok) return { ...state, screen: signIn(sheetNote(setup.error)) };
  if (setup.value === "new" || event.restore) {
    const choice: SetupChoiceScreen = {
      kind: "setup_choice",
      choice: event.restore ? "restore" : "fresh",
      fresh: {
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
    return {
      ...state,
      booted: true,
      screen: event.restore ? { kind: "restore", back: choice } : choice,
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
      case "pause_notice_dismissed":
      case "paused_sign_in_retried":
        return screen.note?.kind === "paused"
          ? {
              ...state,
              screen: {
                ...screen,
                password:
                  event.type === "paused_sign_in_retried"
                    ? ""
                    : screen.password,
                note: null,
              },
            }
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

  if (screen.kind === "setup_choice") {
    if (event.type === "setup_choice_picked")
      return { ...state, screen: { ...screen, choice: event.choice } };
    if (event.type !== "setup_choice_made") return state;
    return {
      ...state,
      screen:
        screen.choice === "fresh"
          ? screen.fresh
          : { kind: "restore", back: screen },
    };
  }

  if (screen.kind === "restore") {
    if (event.type === "restore_back") return { ...state, screen: screen.back };
    return event.type === "restore_over"
      ? { ...state, booted: false, screen: { kind: "loading" } }
      : state;
  }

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
      case "reconnected":
        return screen.note?.kind === "no_connection"
          ? { ...state, screen: { ...screen, note: null } }
          : state;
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
        if (event.signInId !== state.signInId) return state;
        const { result } = event;
        if (!result.ok) {
          const failure = result.error.error;
          if (result.error.error === "guest_access_ended")
            return {
              ...state,
              screen: {
                ...signInScreen("guest_ended", state.remembered?.email ?? ""),
                guest: result.error.reason,
              },
            };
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
        if (JSON.stringify(view) === JSON.stringify(screen.view)) return state;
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

  if (screen.kind === "link") return linkReducer(state, screen, event);

  return state;
}

function linkReducer(
  state: AuthState,
  screen: LinkScreen,
  event: AuthEvent,
): AuthState {
  const { step } = screen;
  const at = (next: LinkStep): AuthState => ({
    ...state,
    screen: { ...screen, step: next },
  });
  switch (event.type) {
    case "link_read": {
      if (step.kind !== "reading") return state;
      const { result } = event;
      if (!result.ok)
        return at({ kind: "reading", note: sheetNote(result.error) });
      const info = result.value;
      return info.state === "ok"
        ? at({
            kind: "form",
            info,
            name: info.person.name,
            password: "",
            problem: null,
            note: null,
            busy: false,
          })
        : at({ kind: "broken" });
    }
    case "link_edited":
      return step.kind === "form" && !step.busy
        ? at({ ...step, [event.field]: event.value, problem: null, note: null })
        : state;
    case "link_sent": {
      if (step.kind !== "form" || step.busy) return state;
      const problem = linkProblem(step);
      return problem
        ? at({ ...step, problem })
        : at({ ...step, problem: null, note: null, busy: true });
    }
    case "link_answered": {
      if (step.kind !== "form" || !step.busy) return state;
      const { result } = event;
      if (result.ok) return signedIn(state, result.value, null, null, true);
      const done = { ...step, busy: false };
      const failure = result.error;
      switch (failure.error) {
        case "expired":
        case "link_unusable":
          return at({ kind: "broken" });
        case "invalid":
          return failure.field === "name" || failure.field === "password"
            ? at({
                ...done,
                problem: { field: failure.field, problem: failure.problem },
              })
            : at({ ...done, note: { kind: "server_error" } });
        default:
          return at({ ...done, note: sheetNote(failure) });
      }
    }
    case "link_left":
      return { ...state, booted: false, screen: signInScreen("fresh") };
    default:
      return state;
  }
}

function linkProblem(
  step: Extract<LinkStep, { kind: "form" }>,
): { field: LinkField; problem: SetupProblem } | null {
  const name = step.info.kind === "invite" ? nameProblem(step.name) : null;
  if (name) return { field: "name", problem: name };
  const password =
    step.password === "" ? "blank" : passwordProblem(step.password);
  return password && { field: "password", problem: password };
}

/** What setting the password sends: the name only from an invite. */
export function linkRequest(step: Extract<LinkStep, { kind: "form" }>): {
  password: string;
  name?: string;
} {
  return step.info.kind === "invite"
    ? { password: step.password, name: step.name }
    : { password: step.password };
}

/** The link screen's words: invite or reset, from the server's word once read. */
export function linkKind(screen: LinkScreen) {
  return screen.step.kind === "form"
    ? screen.step.info.kind
    : screen.route.kind;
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
  if (screen.arrival === "guest_ended" && screen.guest) {
    return {
      title: authCopy.guestEndedTitle,
      help: {
        end_date: authCopy.guestEndedEndDate,
        last_work_closed: authCopy.guestEndedLastWork,
        ended_by_person: authCopy.guestEndedByPerson,
      }[screen.guest],
      foot: { text: authCopy.newToHum, action: null },
    };
  }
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
        : screen.kind === "link" && screen.step.kind !== "broken"
          ? screen.step.note
          : null;
  return !online || note?.kind === "no_connection"
    ? authCopy.noConnection
    : null;
}
