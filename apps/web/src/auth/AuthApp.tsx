import {
  checkSessionStatus,
  currencyForLocale,
  observeSession,
  SESSION_STATUS_PATH,
  sessionFromView,
} from "@hum/session";
import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createAgentProposalsApi } from "../agent-proposals-api.ts";
import { createAiApi } from "../ai-api.ts";
import { humFetch } from "../api-call.ts";
import { createApprovalsApi } from "../approvals-api.ts";
import { createAssetTypesApi } from "../asset-types-api.ts";
import { createAssetsApi } from "../assets-api.ts";
import { createAuditApi } from "../audit-api.ts";
import { createAuthApi } from "../auth-api.ts";
import {
  type AuthEvent,
  authReducer,
  canSignIn,
  ENTER_MS,
  type FirstRunScreen,
  initialAuthState,
  type LinkScreen,
  linkRequest,
  PAUSE_MS,
  type Screen,
  type SignInScreen,
  setupProblemForStep,
  setupRequest,
  setupWaitsForConnection,
  signedOutStatus,
} from "../auth-model.ts";
import { createConflictsApi } from "../conflicts-api.ts";
import {
  deviceId,
  type KeyValueStore,
  memoryStore,
  type Remembered,
  readLastSite,
  readRemembered,
  saveLastSite,
  saveRemembered,
} from "../device.ts";
import { createDocumentsApi } from "../documents-api.ts";
import { createFlagsApi } from "../flags-api.ts";
import { GuestShell } from "../guest/GuestShell";
import { createGuestsApi } from "../guest-api.ts";
import { createLabelsApi } from "../labels-api.ts";
import { createLinksApi, linkRoute } from "../links.ts";
import { createLocationsApi } from "../locations-api.ts";
import { createNotificationsApi } from "../notifications-api.ts";
import { clearAddress } from "../order-address.ts";
import { createPartsApi } from "../parts-api.ts";
import { createPeopleApi } from "../people-api.ts";
import { mayManagePeople } from "../people-model.ts";
import { createRestoreApi } from "../restore-api.ts";
import { createRestoreFlow } from "../restore-flow.ts";
import { restoreSheetKey } from "../restore-model.ts";
import { createScheduleApi } from "../schedule-api.ts";
import { createSessionReread } from "../session-reread.ts";
import { Shell, type ShellPeople, type ShellSites } from "../shell/Shell.tsx";
import { type SiteChoices, siteChoices, usableLocale } from "../site-fields.ts";
import { createSitesApi } from "../sites-api.ts";
import { createTriageApi } from "../triage-api.ts";
import { createWorkOrdersApi } from "../work-orders-api.ts";
import { AuthFrame } from "./AuthFrame.tsx";
import { ChooseSiteSheet } from "./ChooseSiteSheet.tsx";
import { FirstRunSheet } from "./FirstRunSheet.tsx";
import { LinkSheet } from "./LinkSheet.tsx";
import { RestoreSheet } from "./RestoreSheet.tsx";
import { SetupChoiceSheet } from "./SetupChoiceSheet.tsx";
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
  online,
  dispatch,
  onSignIn,
  onNext,
}: {
  screen: Exclude<
    Screen,
    { kind: "signed_in" } | { kind: "link" } | { kind: "restore" }
  >;
  remembered: Remembered | null;
  choices: () => SiteChoices;
  online: boolean;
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
    case "setup_choice":
      return (
        <div key="setup_choice" className="auth-swap">
          <SetupChoiceSheet
            screen={screen}
            online={online}
            dispatch={dispatch}
          />
        </div>
      );
    case "first_run":
      return (
        <div key={`first_run-${screen.step}`} className="auth-swap">
          <FirstRunSheet
            screen={screen}
            choices={choices()}
            online={online}
            dispatch={dispatch}
            onNext={onNext}
          />
        </div>
      );
  }
}

/** Signed out, first run and signed in, on the server's word. */
export function AuthApp({ onSignedIn }: { onSignedIn?: () => void }) {
  const api = useMemo(() => createAuthApi(), []);
  const sitesApi = useMemo(() => createSitesApi(), []);
  const linksApi = useMemo(() => createLinksApi(), []);
  const peopleApi = useMemo(() => createPeopleApi(), []);
  const locationsApi = useMemo(() => createLocationsApi(), []);
  const assetsApi = useMemo(() => createAssetsApi(), []);
  const assetTypesApi = useMemo(() => createAssetTypesApi(), []);
  const audit = useMemo(() => ({ api: createAuditApi() }), []);
  const labelsApi = useMemo(() => createLabelsApi(), []);
  const conflicts = useMemo(() => ({ api: createConflictsApi() }), []);
  const notifications = useMemo(() => ({ api: createNotificationsApi() }), []);
  const flags = useMemo(() => ({ api: createFlagsApi() }), []);
  const workOrders = useMemo(
    () => ({
      api: createWorkOrdersApi(),
      triage: createTriageApi(),
      schedule: createScheduleApi(),
      proposals: createAgentProposalsApi(),
      approvals: createApprovalsApi(),
    }),
    [],
  );
  const documents = useMemo(() => ({ api: createDocumentsApi() }), []);
  const guestsApi = useMemo(() => createGuestsApi(), []);
  const ai = useMemo(() => ({ api: createAiApi() }), []);
  const store = useMemo(browserStore, []);
  const [state, dispatch] = useReducer(authReducer, store, (s) =>
    initialAuthState(
      readRemembered(s),
      readLastSite(s),
      linkRoute(window.location.pathname),
    ),
  );
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine);
  const [apiReachable, setApiReachable] = useState(true);
  const connected = online && apiReachable;
  const { screen, signInId } = state;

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

  const reopen = useRef(noop);
  const restore = useMemo(
    () =>
      createRestoreFlow({
        api: createRestoreApi(),
        onOver: (mine) => {
          // The shell reads this once the session is, as from an email's link.
          if (mine) window.history.replaceState(null, "", "/?page=full-export");
          reopen.current();
        },
      }),
    [],
  );
  const restoring = useSyncExternalStore(restore.subscribe, restore.snapshot);

  // The reducer takes only the first answer that boots, so a repeat is harmless.
  const boot = useCallback(() => {
    (async () => {
      const setup = await api.setupState();
      const session =
        setup.ok && setup.value === "ready" ? await api.session() : null;
      const restoreOpen =
        setup.ok && !session?.ok ? await restore.resume(setup.value) : false;
      if (restoreOpen === "over") return;
      dispatch({
        type: "booted",
        setup:
          restoreOpen === "no_connection"
            ? { ok: false, error: { error: restoreOpen } }
            : restoreOpen === "server_error"
              ? { ok: false, error: { error: restoreOpen, status: 500 } }
              : setup,
        session,
        restore: restoreOpen === true,
        defaults,
      });
    })();
  }, [api, defaults, restore]);
  reopen.current = () => {
    dispatch({ type: "restore_over" });
    boot();
  };

  // An opened invite or reset link waits to boot until the person leaves it.
  const onLink = screen.kind === "link";
  useEffect(() => {
    if (!onLink) boot();
  }, [boot, onLink]);

  useEffect(() => {
    if (!onLink && linkRoute(window.location.pathname))
      window.history.replaceState(null, "", "/");
  }, [onLink]);

  const linkToken =
    screen.kind === "link" && screen.step.kind === "reading"
      ? screen.route.token
      : null;
  const readLink = useCallback(() => {
    if (linkToken === null) return;
    linksApi
      .info(linkToken)
      .then((result) => dispatch({ type: "link_read", result }));
  }, [linksApi, linkToken]);

  useEffect(readLink, [readLink]);

  useEffect(() => {
    if (linkToken === null) return;
    window.addEventListener("online", readLink);
    return () => window.removeEventListener("online", readLink);
  }, [linkToken, readLink]);

  useEffect(() => {
    if (state.booted) return;
    window.addEventListener("online", boot);
    return () => window.removeEventListener("online", boot);
  }, [state.booted, boot]);

  useEffect(() => {
    if (state.remembered) saveRemembered(store, state.remembered);
  }, [store, state.remembered]);

  useEffect(() => {
    if (state.lastSite) saveLastSite(store, state.lastSite);
  }, [store, state.lastSite]);

  const continueSignedIn = screen.kind === "signed_in" ? onSignedIn : undefined;
  useEffect(() => {
    continueSignedIn?.();
  }, [continueSignedIn]);

  const signedIn = screen.kind === "signed_in";
  const wasSignedIn = useRef(false);
  useEffect(() => {
    if (wasSignedIn.current && !signedIn) clearAddress();
    wasSignedIn.current = signedIn;
  }, [signedIn]);

  const pausedFor =
    screen.kind === "sign_in" && screen.note?.kind === "paused"
      ? screen.note.email
      : null;
  useEffect(() => {
    if (pausedFor === null) return;
    const timer = setTimeout(
      () => dispatch({ type: "pause_notice_dismissed" }),
      PAUSE_MS,
    );
    return () => clearTimeout(timer);
  }, [pausedFor]);

  const entering =
    screen.kind === "signed_in" && !continueSignedIn && screen.leaving !== null;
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

  useEffect(() => {
    if (!online) return;
    dispatch({ type: "reconnected" });
    restore.wake();
  }, [online, restore]);

  const onNext = useCallback(
    (current: FirstRunScreen) => {
      if (current.busy || setupWaitsForConnection(current, online)) return;
      const problem = setupProblemForStep(current.form, current.step);
      dispatch({ type: "setup_next" });
      if (problem || current.step !== 3) return;
      api
        .setup(setupRequest(current.form, deviceId(store)))
        .then((result) => dispatch({ type: "setup_answered", result }));
    },
    [api, store, online],
  );

  const onLinkSubmit = useCallback(
    (current: LinkScreen) => {
      const after = authReducer(state, { type: "link_sent" });
      dispatch({ type: "link_sent" });
      if (
        current.step.kind !== "form" ||
        current.step.busy ||
        current.route.token === null ||
        after.screen.kind !== "link" ||
        after.screen.step.kind !== "form" ||
        !after.screen.step.busy
      )
        return;
      linksApi
        .use(current.route.token, {
          ...linkRequest(current.step),
          device_id: deviceId(store),
        })
        .then((result) => dispatch({ type: "link_answered", result }));
    },
    [linksApi, state, store],
  );

  const onSignOut = useCallback(() => {
    api
      .signOut()
      .then((result) => dispatch({ type: "sign_out_answered", result }));
  }, [api]);

  const reread = useMemo(
    () => createSessionReread(signInId, dispatch),
    [signInId],
  );
  const onSitesChanged = useCallback(() => {
    void reread(api.session);
  }, [api, reread]);
  const confirmAccess = useCallback(() => reread(api.access), [api, reread]);

  const view =
    screen.kind === "signed_in" && !continueSignedIn ? screen.view : null;
  const personId = view?.person.id;
  const partsApi = useMemo(
    () => createPartsApi(undefined, personId),
    [personId],
  );
  useEffect(() => {
    if (!personId) return;
    const observer = observeSession({
      check: (signal) =>
        checkSessionStatus(() =>
          humFetch(SESSION_STATUS_PATH, {
            credentials: "same-origin",
            signal,
          }),
        ),
      canCheck: () => navigator.onLine && !document.hidden,
      onLost: (loss) =>
        dispatch({
          type: "session_reread",
          signInId,
          result: {
            ok: false,
            error:
              typeof loss === "object"
                ? {
                    error: "guest_access_ended",
                    reason: loss.guest_access_ended,
                  }
                : { error: loss },
          },
        }),
      onReachability: (reachable) =>
        setApiReachable(reachable && navigator.onLine),
    });
    const offline = () => setApiReachable(false);
    window.addEventListener("online", observer.wake);
    window.addEventListener("offline", offline);
    document.addEventListener("visibilitychange", observer.wake);
    return () => {
      observer.stop();
      setApiReachable(true);
      window.removeEventListener("online", observer.wake);
      window.removeEventListener("offline", offline);
      document.removeEventListener("visibilitychange", observer.wake);
    };
  }, [personId, signInId]);
  const openSite = screen.kind === "signed_in" ? screen.site : null;
  const anySession = useMemo(
    () => (view ? sessionFromView(view) : null),
    [view],
  );
  const session = useMemo(() => {
    const code = view?.sites.find((s) => s.id === openSite)?.code;
    return view && code ? sessionFromView(view, code) : null;
  }, [view, openSite]);

  const sites = useMemo<ShellSites | null>(
    () =>
      view
        ? {
            organisation: view.organisation.name,
            online: connected,
            api: sitesApi,
            choices,
            locale,
            defaults,
            onSitesChanged,
            confirmAccess,
            onSwitchSite: (site) => dispatch({ type: "site_opened", site }),
          }
        : null,
    [
      view,
      connected,
      sitesApi,
      choices,
      locale,
      defaults,
      onSitesChanged,
      confirmAccess,
    ],
  );

  const organisationId = view?.organisation.id;
  const assetTypes = useMemo(
    () =>
      personId && organisationId
        ? {
            api: assetTypesApi,
            identity: { organisationId, personId },
            store,
          }
        : null,
    [assetTypesApi, personId, organisationId, store],
  );
  const people = useMemo<ShellPeople | undefined>(
    () =>
      view
        ? {
            api: peopleApi,
            sites: view.sites.filter((s) => mayManagePeople(s.roles)),
            onPeopleChanged: onSitesChanged,
          }
        : undefined,
    [view, peopleApi, onSitesChanged],
  );

  const chooser = (leaving: boolean) =>
    screen.kind === "signed_in" && anySession ? (
      <div className="auth-swap">
        <ChooseSiteSheet
          session={anySession}
          organisation={screen.view.organisation.name}
          email={screen.view.person.email}
          lastSite={state.lastSite}
          message={leaving ? null : (screen.toast?.text ?? null)}
          onOpen={
            leaving ? noop : (site) => dispatch({ type: "site_opened", site })
          }
          onSignOut={leaving ? noop : onSignOut}
        />
      </div>
    ) : null;

  if (continueSignedIn) return null;

  const guest = session?.guest;
  if (screen.kind === "signed_in" && session && guest)
    return (
      <GuestShell
        session={{ ...session, guest }}
        personId={screen.view.person.id}
        guests={guestsApi}
        works={workOrders.api}
        onSignOut={onSignOut}
      />
    );

  if (screen.kind === "signed_in" && session && sites && assetTypes) {
    return (
      <>
        <Shell
          session={session}
          sites={sites}
          people={people}
          locationsApi={locationsApi}
          assetsApi={assetsApi}
          partsApi={partsApi}
          assetTypes={assetTypes}
          audit={audit}
          labels={{ api: labelsApi, units: screen.view.organisation.units }}
          conflicts={conflicts}
          notifications={notifications}
          flags={flags}
          workOrders={workOrders}
          documents={documents}
          hasMeters
          ai={ai}
          email={screen.view.person.email}
          sync={{ kind: "synced" }}
          toast={screen.toast}
          entering={screen.leaving !== null}
          onSignOut={onSignOut}
        />
        {screen.leaving ? (
          <AuthFrame leaving>
            {screen.leaving.kind === "choose_site" ? (
              chooser(true)
            ) : (
              <Sheet
                screen={screen.leaving}
                remembered={state.remembered}
                choices={choices}
                online={online}
                dispatch={noop}
                onSignIn={noop}
                onNext={noop}
              />
            )}
          </AuthFrame>
        ) : null}
      </>
    );
  }

  if (screen.kind === "signed_in" && screen.site === null && anySession) {
    return (
      <AuthFrame status={signedOutStatus(state, online)}>
        {chooser(false)}
      </AuthFrame>
    );
  }

  if (screen.kind === "signed_in") {
    return (
      <AuthFrame>
        <div className="auth-swap">
          <NoSiteSheet
            email={screen.view.person.email}
            message={screen.toast?.text ?? null}
            onSignOut={onSignOut}
          />
        </div>
      </AuthFrame>
    );
  }

  if (screen.kind === "restore") {
    return (
      <AuthFrame status={signedOutStatus(state, online)}>
        <div key={restoreSheetKey(restoring.step)} className="auth-swap">
          <RestoreSheet
            state={restoring}
            flow={restore}
            online={online}
            timeZone={defaults.timeZone}
            onBack={() => dispatch({ type: "restore_back" })}
            onSignIn={() => reopen.current()}
          />
        </div>
      </AuthFrame>
    );
  }

  if (screen.kind === "link") {
    return (
      <AuthFrame status={signedOutStatus(state, online)}>
        <div key={`link-${screen.step.kind}`} className="auth-swap">
          <LinkSheet
            screen={screen}
            dispatch={dispatch}
            onSubmit={onLinkSubmit}
            onRetry={readLink}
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
        online={online}
        dispatch={dispatch}
        onSignIn={onSignIn}
        onNext={onNext}
      />
    </AuthFrame>
  );
}
