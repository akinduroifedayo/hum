import { mayHere, type Session } from "@hum/session";
import { clockText, dayLabel, siteDate } from "./audit-model.ts";
import { emailReason } from "./delivery-log/model.ts";
import type { EmailFailure } from "./delivery-log-api.ts";
import type {
  MailSaveBody,
  MailSecurity,
  MailServiceView,
  MailTestResult,
} from "./mail-service-api.ts";
import { mailServiceCopy as words } from "./mail-service-copy.ts";
import type { KeptMail } from "./off-since-restore-api.ts";

/** Settings › Mail service is Admin only, per site (DESIGN.md › Mail service). */
export function mayManageMail(session: Session): boolean {
  return mayHere(session, "editSites");
}

/** What the Admin has typed. The password lives here only until it is sent. */
export interface MailDraft {
  host: string;
  port: string;
  security: MailSecurity;
  username: string;
  password: string;
  /** `Replace` opened over a saved password: a local draft field only. */
  replacing: boolean;
  fromName: string;
  fromAddress: string;
}

/** The fields the server names in `invalid_mail_settings`. */
export type MailFieldName =
  | "host"
  | "port"
  | "username"
  | "password"
  | "from_name"
  | "from_address";

type TypedField =
  | "host"
  | "port"
  | "username"
  | "password"
  | "fromName"
  | "fromAddress";

const fieldName: Record<TypedField, MailFieldName> = {
  host: "host",
  port: "port",
  username: "username",
  password: "password",
  fromName: "from_name",
  fromAddress: "from_address",
};

export interface MailServiceState {
  load: "loading" | "failed" | "loaded";
  saved: MailServiceView | null;
  /** The settings a restore left without their password (#1487). */
  kept: KeptMail | null;
  draft: MailDraft;
  phase: "idle" | "saving" | "testing";
  /** Fields marked by the last Save or Test, cleared as each is edited. */
  errors: MailFieldName[];
  test: MailTestResult | null;
}

export type MailServiceAction =
  | { type: "loaded"; view: MailServiceView }
  | { type: "kept"; kept: KeptMail | null }
  | { type: "loadFailed" }
  | { type: "reload" }
  | { type: "edit"; field: TypedField; value: string }
  | { type: "security"; value: MailSecurity }
  | { type: "replace" }
  | { type: "keepSaved" }
  | { type: "cancel" }
  | { type: "invalid"; fields: MailFieldName[] }
  | { type: "saving" }
  | { type: "testing" }
  | { type: "saved"; view: MailServiceView }
  | { type: "failed" }
  | { type: "tested"; result: MailTestResult }
  | { type: "turnedOff" };

/** Every change of Security fills its usual port. */
export const portFor: Record<MailSecurity, string> = {
  tls: "465",
  starttls: "587",
  none: "25",
};

function draftFrom(
  view: MailServiceView | null,
  kept: KeptMail | null,
): MailDraft {
  const s = view?.status === "on" ? view.settings : view && kept;
  if (!s)
    return {
      host: "",
      port: "",
      security: "starttls",
      username: "",
      password: "",
      replacing: false,
      fromName: "",
      fromAddress: "",
    };
  return {
    host: s.host,
    port: String(s.port),
    security: s.security,
    username: s.username ?? "",
    password: "",
    replacing: false,
    fromName: s.from_name,
    fromAddress: s.from_address,
  };
}

export function initialMailService(): MailServiceState {
  return {
    load: "loading",
    saved: null,
    kept: null,
    draft: draftFrom(null, null),
    phase: "idle",
    errors: [],
    test: null,
  };
}

function hostPort(draft: MailDraft): string | null {
  const host = draft.host.trim();
  const port = draft.port.trim();
  if (!host || !port) return null;
  return `${host.includes(":") && !host.startsWith("[") ? `[${host}]` : host}:${port}`;
}

export function mailServiceReducer(
  state: MailServiceState,
  action: MailServiceAction,
): MailServiceState {
  switch (action.type) {
    case "loaded":
      // A later read never throws away what the Admin is typing.
      if (state.load === "loaded" && isDirty(state))
        return { ...state, saved: action.view };
      return {
        ...state,
        load: "loaded",
        saved: action.view,
        draft: draftFrom(action.view, state.kept),
        errors: [],
      };
    case "kept": {
      // Only what still shows the last known value takes the new one: a late
      // answer never throws away what the Admin is typing.
      const was = draftFrom(state.saved, state.kept);
      const now = draftFrom(state.saved, action.kept);
      const draft = { ...state.draft };
      const fill = <K extends keyof MailDraft>(field: K) => {
        if (draft[field] === was[field]) draft[field] = now[field];
      };
      for (const field of Object.keys(now) as (keyof MailDraft)[]) fill(field);
      return { ...state, kept: action.kept, draft };
    }
    case "loadFailed":
      return state.load === "loaded" ? state : { ...state, load: "failed" };
    case "reload":
      return state.load === "loaded" ? state : { ...state, load: "loading" };
    case "edit": {
      const name = fieldName[action.field];
      const pair = name === "username" || name === "password";
      return {
        ...state,
        draft: { ...state.draft, [action.field]: action.value },
        errors: state.errors.filter(
          (f) =>
            f !== name && !(pair && (f === "username" || f === "password")),
        ),
        test: null,
      };
    }
    case "security":
      return {
        ...state,
        draft: {
          ...state.draft,
          security: action.value,
          port: portFor[action.value],
        },
        errors: state.errors.filter((f) => f !== "port"),
        test: null,
      };
    case "replace":
      return { ...state, draft: { ...state.draft, replacing: true } };
    case "keepSaved":
      return {
        ...state,
        draft: { ...state.draft, replacing: false, password: "" },
        errors: state.errors.filter((f) => f !== "password"),
      };
    case "cancel":
      return {
        ...state,
        draft: draftFrom(state.saved, state.kept),
        errors: [],
        test: null,
      };
    case "invalid":
      return { ...state, phase: "idle", errors: action.fields };
    case "saving":
      return { ...state, phase: "saving", errors: [] };
    case "testing":
      return { ...state, phase: "testing", errors: [], test: null };
    case "saved":
      return {
        ...state,
        phase: "idle",
        load: "loaded",
        saved: action.view,
        kept: null,
        draft: draftFrom(action.view, null),
        errors: [],
      };
    case "failed":
      return { ...state, phase: "idle" };
    case "tested": {
      const result = action.result;
      if (result.outcome === "sent")
        return { ...state, phase: "idle", test: result };
      const named = ["connect", "starttls", "tls"].includes(
        result.failure.reason,
      );
      const failure: EmailFailure = {
        ...result.failure,
        server: result.failure.server ?? (named ? hostPort(state.draft) : null),
      };
      return { ...state, phase: "idle", test: { outcome: "failed", failure } };
    }
    case "turnedOff": {
      const recipient = state.saved?.recipient ?? "";
      const view: MailServiceView = { status: "off", recipient };
      return {
        ...state,
        phase: "idle",
        saved: view,
        kept: null,
        draft: draftFrom(view, null),
        errors: [],
        test: null,
      };
    }
  }
}

const passwordSaved = (state: MailServiceState) =>
  state.saved?.status === "on" && state.saved.password_saved;

/** Something differs from what is saved. Opening `Replace` alone does not. */
export function isDirty(state: MailServiceState): boolean {
  const base = draftFrom(state.saved, state.kept);
  const d = state.draft;
  return (
    d.host !== base.host ||
    d.port !== base.port ||
    d.security !== base.security ||
    d.username !== base.username ||
    d.password !== "" ||
    d.fromName !== base.fromName ||
    d.fromAddress !== base.fromAddress
  );
}

/**
 * Leaving now would lose typed edits, a typed password included: the Shell
 * asks first (#669). Nothing loaded means nothing to lose.
 */
export function holdsUnsavedEdits(state: MailServiceState): boolean {
  return state.load === "loaded" && isDirty(state);
}

export type FailedLoad = {
  kind: "error" | "offline";
  title: string;
  body: string;
  tryAgain: boolean;
};

/**
 * A load that failed. Offline it takes the offline form: no Try again, and
 * the page reloads by itself on reconnect (DESIGN.md Mail service, #714).
 */
export function failedLoad(online: boolean): FailedLoad {
  return online
    ? {
        kind: "error",
        title: words.loadFailedTitle(),
        body: words.loadFailedBody(),
        tryAgain: true,
      }
    : {
        kind: "offline",
        title: words.loadFailedTitle(),
        body: words.offlineLoadBody(),
        tryAgain: false,
      };
}

const ADDRESS =
  /^[^\s@<>,:;()[\]"\\]+@[^\s@<>,:;()[\]"\\]+\.[^\s@<>,:;()[\]"\\]+$/u;

/** The local checks Save and Test both run before anything is sent. */
export function checkDraft(state: MailServiceState): MailFieldName[] {
  const d = state.draft;
  const errors: MailFieldName[] = [];
  const host = d.host.trim();
  if (!host || /[\s/?#@%\\]/u.test(host)) errors.push("host");
  const port = d.port.trim();
  if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535)
    errors.push("port");
  const username = d.username.trim() !== "";
  const typed = d.password !== "";
  if (username && !typed && !passwordSaved(state)) errors.push("password");
  if (!username && typed) errors.push("username");
  if (!d.fromName.trim()) errors.push("from_name");
  if (!ADDRESS.test(d.fromAddress.trim())) errors.push("from_address");
  return errors;
}

const busy = (state: MailServiceState) => state.phase !== "idle";

/** Kept settings can't be saved before the password they lost is typed again. */
export function needsPassword(state: MailServiceState): boolean {
  const { username, password } = state.draft;
  return (
    state.kept !== null &&
    state.saved?.status === "off" &&
    username.trim() !== "" &&
    password === ""
  );
}

/** Save needs a change, except on an Off form, where it is the call to action. */
export function maySave(state: MailServiceState, online: boolean): boolean {
  return (
    online &&
    state.load === "loaded" &&
    !busy(state) &&
    !needsPassword(state) &&
    (isDirty(state) || state.saved?.status === "off")
  );
}

export function mayTest(state: MailServiceState, online: boolean): boolean {
  const d = state.draft;
  return (
    online &&
    state.load === "loaded" &&
    !busy(state) &&
    d.host.trim() !== "" &&
    d.port.trim() !== "" &&
    d.fromAddress.trim() !== ""
  );
}

export function mayTurnOff(state: MailServiceState, online: boolean): boolean {
  return online && !busy(state) && state.saved?.status === "on";
}

export type PasswordLine =
  | { kind: "saved"; help: string }
  | { kind: "replacing"; help: string }
  | { kind: "removes"; help: string }
  | { kind: "pair"; help: string }
  | { kind: "input"; help: string };

/** Which password control shows, and its help (boards 413-mail-02 8b–8d). */
export function passwordLine(state: MailServiceState): PasswordLine {
  const d = state.draft;
  if (!passwordSaved(state))
    return {
      kind: "input",
      help:
        state.saved?.status === "on" ? words.noSignIn() : words.passwordNew(),
    };
  if (d.username.trim() === "")
    return d.password === ""
      ? { kind: "removes", help: words.removesSaved() }
      : { kind: "pair", help: words.usernameEmpty() };
  if (d.replacing) return { kind: "replacing", help: words.keepHelp() };
  return { kind: "saved", help: words.passwordSavedHelp() };
}

/** The request body: no sign-in without a username, a password only when typed. */
export function saveBody(draft: MailDraft): MailSaveBody {
  const username = draft.username.trim();
  return {
    host: draft.host.trim(),
    port: Number(draft.port.trim()),
    security: draft.security,
    ...(username ? { username } : {}),
    ...(username && draft.password !== "" ? { password: draft.password } : {}),
    from_name: draft.fromName.trim(),
    from_address: draft.fromAddress.trim(),
  };
}

export type StatusLine =
  | { kind: "off"; text: string; mono: string[] }
  | { kind: "on"; text: string; mono: string[] }
  | { kind: "failed"; text: string; reason: string; mono: string[] };

/** The #414 relay-status line: Off, On, or the amber Last send failed banner. */
export function statusLine(
  view: MailServiceView,
  site: string,
  timeZone: string,
  now: Date,
  /** The day of the restore that left this site's mail off (#1487). */
  offSince: string | null = null,
): StatusLine {
  if (view.status === "off")
    return {
      kind: "off",
      text:
        offSince === null
          ? words.statusOff(site)
          : words.statusOffSinceRestore(offSince),
      mono: [],
    };
  const failure = view.lastFailure;
  if (failure) {
    const time = clockText(failure.at, timeZone);
    const today =
      siteDate(new Date(failure.at), timeZone) === siteDate(now, timeZone);
    const reason = emailReason(failure);
    return {
      kind: "failed",
      text: today
        ? words.failedToday(time)
        : words.failedOn(dayLabel(failure.at, timeZone), time),
      reason: reason.text,
      mono: reason.mono,
    };
  }
  if (view.lastSentAt) {
    const time = clockText(view.lastSentAt, timeZone);
    return { kind: "on", text: words.statusSent(time), mono: [time] };
  }
  return { kind: "on", text: words.statusNoneSent(), mono: [] };
}

/** The tray row's trailing meta; null until the status is known. */
export function mailServiceTray(view: MailServiceView | null): string | null {
  if (!view) return null;
  if (view.status === "off") return words.meta.off();
  return view.lastFailure ? words.meta.failed() : words.meta.on();
}

export type TestLine = {
  kind: "sent" | "failed";
  text: string;
  mono: string[];
};

export function testLine(
  state: MailServiceState,
  timeZone: string,
): TestLine | null {
  const test = state.test;
  if (!test) return null;
  if (test.outcome === "sent")
    return {
      kind: "sent",
      text: words.testSent(test.recipient, clockText(test.sentAt, timeZone)),
      mono: [],
    };
  const reason = emailReason(test.failure);
  return {
    kind: "failed",
    text: words.testFailed(reason.text),
    mono: reason.mono,
  };
}

/** The Turn off confirm's body; the dropped sentence only when mail waits. */
export function confirmLines(site: string, waiting: number): string[] {
  const first = words.confirmBody(site);
  return [
    waiting > 0 ? `${first} ${words.confirmDropped(waiting)}` : first,
    words.confirmAfter(),
  ];
}

/** Server field errors marked on the same fields as the local checks. */
export function serverFields(
  fields: Partial<Record<string, string>>,
): MailFieldName[] {
  const known: MailFieldName[] = [
    "host",
    "port",
    "username",
    "password",
    "from_name",
    "from_address",
  ];
  return known.filter((f) => fields[f] !== undefined);
}

export function fieldError(field: MailFieldName, site: string): string {
  return field === "from_name"
    ? words.errors.from_name(site)
    : words.errors[field]();
}
