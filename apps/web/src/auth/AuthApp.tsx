import { currencyForLocale } from "@hum/session";
import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useSyncExternalStore,
} from "react";
import { createAuthApi } from "../auth-api.ts";
import { authCopy } from "../auth-copy.ts";
import {
  type AuthEvent,
  authReducer,
  canSignIn,
  ENTER_MS,
  type FirstRunScreen,
  initialAuthState,
  PAUSE_MS,
  type Screen,
  type SignInScreen,
  setupProblemForStep,
  setupRequest,
  shellSession,
  signedOutStatus,
} from "../auth-model.ts";
import {
  deviceId,
  type KeyValueStore,
  memoryStore,
  type Remembered,
  readRemembered,
  saveRemembered,
} from "../device.ts";
import { Shell } from "../shell/Shell.tsx";
import { type SiteChoices, siteChoices, usableLocale } from "../site-fields.ts";
import { AuthFrame } from "./AuthFrame.tsx";
import { FirstRunSheet } from "./FirstRunSheet.tsx";
import { ForgotSheet, NoSiteSheet, SignInSheet } from "./SignInSheet.tsx";

function browserStore(): KeyValueStore {
  try {
    return window.localStorage;
  } catch {
    return memoryStore();
  }
}

function subscribeOnline(onChange: () => void) {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

const noop = () => {};

function Sheet({
  screen,
  remembered,
  choices,
  dispatch,
  onSignIn,
  onNext,
}: {
  screen: Exclude<Screen, { kind: "signed_in" }>;
  remembered: Remembered | null;
  choices: () => SiteChoices;
  dispatch: (event: AuthEvent) => void;
  onSignIn: (screen: SignInScreen) => void;
  onNext: (screen: FirstRunScreen) => void;
}) {
  switch (screen.kind) {
    case "loading":
      return null;
    case "sign_in":
      return (
        <div key={`sign_in-${screen.arrival}`} className="auth-swap">
          <SignInSheet
            screen={screen}
            remembered={remembered}
            dispatch={dispatch}
            onSubmit={onSignIn}
          />
        </div>
      );
    case "forgot":
      return (
        <div key="forgot" className="auth-swap">
          <ForgotSheet dispatch={dispatch} />
        </div>
      );
    case "first_run":
      return (
        <div key={`first_run-${screen.step}`} className="auth-swap">
          <FirstRunSheet
            screen={screen}
            choices={choices()}
            dispatch={dispatch}
            onNext={onNext}
          />
        </div>
      );
  }
}

/** Signed out, first run and signed in, on the server's word. */
export function AuthApp() {
  const api = useMemo(() => createAuthApi(), []);
  const store = useMemo(browserStore, []);
  const [state, dispatch] = useReducer(authReducer, store, (s) =>
    initialAuthState(readRemembered(s)),
  );
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine);
  const { screen } = state;

  const locale = useMemo(() => usableLocale(navigator.language), []);
  const defaults = useMemo(
    () => ({
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      currency: currencyForLocale(navigator.language) ?? "",
    }),
    [],
  );
  const choicesRef = useRef<SiteChoices | null>(null);
  const choices = useCallback(() => {
    choicesRef.current ??= siteChoices(locale, defaults);
    return choicesRef.current;
  }, [locale, defaults]);

  // The reducer takes only the first answer that boots, so a repeat is harmless.
  const boot = useCallback(() => {
    (async () => {
      const setup = await api.setupState();
      const session =
        setup.ok && setup.value === "ready" ? await api.session() : null;
      dispatch({ type: "booted", setup, session, defaults });
    })();
  }, [api, defaults]);

  useEffect(boot, [boot]);

  useEffect(() => {
    if (state.booted) return;
    window.addEventListener("online", boot);
    return () => window.removeEventListener("online", boot);
  }, [state.booted, boot]);

  useEffect(() => {
    if (state.remembered) saveRemembered(store, state.remembered);
  }, [store, state.remembered]);

  const pausedFor =
    screen.kind === "sign_in" && screen.note?.kind === "paused"
      ? screen.note.email
      : null;
  useEffect(() => {
    if (pausedFor === null) return;
    const timer = setTimeout(() => dispatch({ type: "pause_over" }), PAUSE_MS);
    return () => clearTimeout(timer);
  }, [pausedFor]);

  const entering = screen.kind === "signed_in" && screen.leaving !== null;
  useEffect(() => {
    if (!entering) return;
    const timer = setTimeout(() => dispatch({ type: "entered" }), ENTER_MS);
    return () => clearTimeout(timer);
  }, [entering]);

  const onSignIn = useCallback(
    (current: SignInScreen) => {
      if (!canSignIn(current)) return;
      dispatch({ type: "sign_in_sent" });
      api
        .signIn({
          email: current.email,
          password: current.password,
          device_id: deviceId(store),
        })
        .then((result) => dispatch({ type: "sign_in_answered", result }));
    },
    [api, store],
  );

  const onNext = useCallback(
    (current: FirstRunScreen) => {
      if (current.busy) return;
      const problem = setupProblemForStep(current.form, current.step);
      dispatch({ type: "setup_next" });
      if (problem || current.step !== 3) return;
      api
        .setup(setupRequest(current.form, deviceId(store)))
        .then((result) => dispatch({ type: "setup_answered", result }));
    },
    [api, store],
  );

  const onSignOut = useCallback(() => {
    api
      .signOut()
      .then((result) => dispatch({ type: "sign_out_answered", result }));
  }, [api]);

  const view = screen.kind === "signed_in" ? screen.view : null;
  const session = useMemo(() => (view ? shellSession(view) : null), [view]);

  if (screen.kind === "signed_in" && session) {
    return (
      <>
        <Shell
          session={session}
          email={screen.view.person.email}
          sync={{ kind: "synced" }}
          toast={screen.toast}
          entering={screen.leaving !== null}
          onSignOut={onSignOut}
        />
        {screen.leaving ? (
          <AuthFrame status={authCopy.hum} leaving>
            <Sheet
              screen={screen.leaving}
              remembered={state.remembered}
              choices={choices}
              dispatch={noop}
              onSignIn={noop}
              onNext={noop}
            />
          </AuthFrame>
        ) : null}
      </>
    );
  }

  if (screen.kind === "signed_in") {
    return (
      <AuthFrame status={authCopy.hum}>
        <div className="auth-swap">
          <NoSiteSheet
            message={screen.toast?.text ?? null}
            onSignOut={onSignOut}
          />
        </div>
      </AuthFrame>
    );
  }

  return (
    <AuthFrame status={signedOutStatus(state, online)}>
      <Sheet
        screen={screen}
        remembered={state.remembered}
        choices={choices}
        dispatch={dispatch}
        onSignIn={onSignIn}
        onNext={onNext}
      />
    </AuthFrame>
  );
}
