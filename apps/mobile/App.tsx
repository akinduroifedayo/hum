import { Geist_400Regular } from "@expo-google-fonts/geist/400Regular";
import { Geist_500Medium } from "@expo-google-fonts/geist/500Medium";
import { Geist_600SemiBold } from "@expo-google-fonts/geist/600SemiBold";
import { Geist_700Bold } from "@expo-google-fonts/geist/700Bold";
import {
  checkSessionStatus,
  observeSession,
  SESSION_STATUS_PATH,
  SYNC_IDENTITY_HEADER,
} from "@hum/session";
import { httpTransport, keepForReview } from "@hum/sync/device";
import { nativeFontFamilies } from "@hum/tokens";
import { useFonts } from "expo-font";
import { StatusBar } from "expo-status-bar";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import { Alert, AppState, Platform, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { useHumAppearance } from "./src/appearance";
import { authApi, type PhoneSignIn } from "./src/auth/api.ts";
import { ChooseSiteScreen } from "./src/auth/ChooseSiteScreen";
import { signOut } from "./src/auth/copy.ts";
import { FirstRunScreen } from "./src/auth/FirstRunScreen";
import { humCloudUrl } from "./src/auth/hum-cloud";
import { initialState, profileOf, reduce } from "./src/auth/machine.ts";
import { newProfile, type Profile } from "./src/auth/profile.ts";
import { SignInScreen } from "./src/auth/SignInScreen";
import { credentialFetch, devBuild } from "./src/auth/server.ts";
import {
  betterReason,
  explained,
  type LossReason,
  settledLoss,
} from "./src/auth/session-loss.ts";
import {
  deviceId,
  forgetToken,
  holdSignOut,
  loadSaved,
  phonePeople,
  saveProfile,
  saveSignIn,
  sendPendingSignOut,
} from "./src/auth/storage";
import { CheckingSignIn } from "./src/auth/ui";
import { phoneFirstWeek } from "./src/first-week/storage.ts";
import { phoneCompliance } from "./src/pm-compliance/storage.ts";
import { clearPushAccess, endPush } from "./src/push/phone";
import { SignedIn } from "./src/SignedIn";
import { AppInsets } from "./src/shell/frame";
import { ShellProvider } from "./src/shell/ui";
import { openPhoneStore } from "./src/sync";
import { pendingOf, REQUEST_MS } from "./src/sync/lane.ts";
import { TokensSample } from "./src/TokensSample";
import { phoneSummaries } from "./src/work-orders/similar-summary-storage.ts";
import {
  phoneApprovals,
  phoneWeekPms,
} from "./src/work-orders/week-pms-storage.ts";

const fontFamilies = [
  {
    fontFamily: nativeFontFamilies.sans,
    fontDefinitions: [
      { path: Geist_400Regular, weight: 400 },
      { path: Geist_500Medium, weight: 500 },
      { path: Geist_600SemiBold, weight: 600 },
      { path: Geist_700Bold, weight: 700 },
    ],
  },
];

const platform = Platform.OS === "android" ? "android" : "ios";

/** This person's queued changes, read from their own store and closed again. */
function queuedFor(profile: Profile): number {
  try {
    const store = openPhoneStore(profile.server, profile.view.person.id);
    try {
      return pendingOf(store);
    } finally {
      store.close();
    }
  } catch {
    return 0;
  }
}

type SessionOwner = {
  token: string;
  server: string;
  personId: string;
  retirement: "active" | "leaving" | "settled";
  /** The best reason heard so far. A sign-out underway can still fail and need it. */
  loss?: LossReason;
  /** Hum is being asked once more why the session ended. */
  asking?: boolean;
};

export function App() {
  const [fontsLoaded, fontError] = useFonts(fontFamilies);
  const { scheme, colors } = useHumAppearance();
  const [state, dispatch] = useReducer(reduce, initialState);
  const [showTokens, setShowTokens] = useState(false);
  const profile = profileOf(state);

  useEffect(() => {
    if (fontError) console.warn("Hum fonts could not load", fontError);
  }, [fontError]);

  useEffect(() => {
    loadSaved().then(({ profile, token }) => {
      dispatch({ type: "booted", profile, token, humCloud: humCloudUrl });
      sendPendingSignOut(authApi);
    });
    const foreground = AppState.addEventListener("change", (now) => {
      if (now === "active") sendPendingSignOut(authApi);
    });
    return () => foreground.remove();
  }, []);

  useEffect(() => {
    if (profile) saveProfile(profile);
  }, [profile]);

  const token = "token" in state ? state.token : null;
  const server = profile?.server;
  const personId = profile?.view.person.id;
  // Session identity stays stable through site, profile and network changes.
  // Callbacks keep this identity even after their screen has gone away.
  const owner = useMemo<SessionOwner | null>(
    () =>
      token && server && personId
        ? { token, server, personId, retirement: "active" }
        : null,
    [token, server, personId],
  );
  const currentOwner = useRef<typeof owner>(null);
  useLayoutEffect(() => {
    currentOwner.current = owner;
    return () => {
      currentOwner.current = null;
    };
  }, [owner]);
  // A lost session's screens stay closed while Hum is asked why it ended.
  // A sign-out underway asks nothing unless it fails.
  const [fenced, setFenced] = useState<{
    owner: SessionOwner;
    asking: boolean;
  } | null>(null);
  const closed = fenced && fenced.owner === owner ? fenced : null;
  const forgettingToken = useRef<Promise<void> | null>(null);
  const syncIdentity = profile?.view.sync_identity;
  const latestProfile = useRef(profile);
  latestProfile.current = profile;
  const endedReview = useRef<{
    server: string;
    personId: string;
    token: string;
  } | null>(null);
  const loseSession = useCallback(
    async (error: LossReason) => {
      const lost = owner;
      const lostProfile = latestProfile.current;
      if (
        !lost ||
        !lostProfile ||
        currentOwner.current !== lost ||
        lost.retirement === "settled"
      )
        return;
      lost.loss = betterReason(lost.loss, error);
      // Only the reason waits, for Hum or for a sign-out underway. What this
      // person had open closes now, and what they saved can't open again.
      setFenced({ owner: lost, asking: lost.retirement === "active" });
      phonePeople.clear(lost.server, lost.personId);
      phoneCompliance.clear(lost.server, lost.personId);
      phoneWeekPms.clear(lost.server, lost.personId);
      phoneFirstWeek.forgetList(lost.server, lost.personId);
      phoneApprovals.clear(lost.server, lost.personId);
      phoneSummaries.clear(lost.server, lost.personId);
      const waiting = () =>
        currentOwner.current === lost && lost.retirement === "active";
      if (!waiting()) return;
      // One check answers for every call that lost the session. Once Hum has
      // said why, the session settles on that without waiting for it.
      if (lost.asking && !explained(lost.loss)) return;
      lost.asking = true;
      const answer = await settledLoss(
        lost.loss,
        lostProfile,
        lost.token,
        authApi(lost.server),
      );
      lost.asking = false;
      // Another call may have told the owner more during the check.
      const reason = betterReason(lost.loss, answer);
      lost.loss = reason;
      if (!waiting()) return;
      // What arrives from here on is too late to change the reason.
      lost.retirement = "settled";
      if (typeof reason === "object") {
        endedReview.current = {
          server: lost.server,
          personId: lost.personId,
          token: lost.token,
        };
      }
      dispatch({ type: "session-lost", error: reason });
      forgettingToken.current = forgetToken().catch((err: unknown) =>
        console.error("could not forget retired session:", err),
      );
      // Hum ended the push device with the session; the extension lets it go.
      void clearPushAccess();
    },
    [owner],
  );

  useEffect(() => {
    if (state.kind !== "session-ended") return;
    const handoff = endedReview.current;
    if (!handoff) return;
    endedReview.current = null;
    const { server, personId, token } = handoff;
    // SignedIn has unmounted and retired ordinary sync. Open only the former
    // guest's outbox, for the write-only review intake.
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_MS);
    async function submit() {
      const store = openPhoneStore(server, personId);
      try {
        const transport = httpTransport({
          baseUrl: server,
          token: () => token,
          fetch: credentialFetch(server, devBuild),
        });
        await keepForReview(store, (request) =>
          transport.pushEndedGuest(request, controller.signal),
        );
      } finally {
        store.close();
      }
    }
    void submit()
      .catch((err: unknown) =>
        console.error("could not keep queued work for review:", err),
      )
      .finally(() => clearTimeout(timeout));
  }, [state.kind]);
  useEffect(() => {
    if (!token || !server) return;
    const send = credentialFetch(server, devBuild);
    const observer = observeSession({
      check: (signal) =>
        checkSessionStatus(() =>
          send(server + SESSION_STATUS_PATH, {
            headers: {
              authorization: `Bearer ${token}`,
              ...(syncIdentity ? { [SYNC_IDENTITY_HEADER]: syncIdentity } : {}),
            },
            signal,
          }),
        ),
      canCheck: () => AppState.currentState !== "background",
      onLost: loseSession,
    });
    const subscription = AppState.addEventListener("change", (now) => {
      if (now === "active") observer.wake();
    });
    return () => {
      observer.stop();
      subscription.remove();
    };
  }, [server, token, syncIdentity, loseSession]);

  const checking = state.kind === "checking" ? state.server : null;
  useEffect(() => {
    if (!checking) return;
    authApi(checking.address)
      .setupState()
      .then((answer) =>
        dispatch({
          type: "setup-checked",
          server: checking,
          answer: answer.kind === "ok" ? answer.value : "unreachable",
        }),
      );
  }, [checking]);

  const [queued, setQueued] = useState(0);
  const endedProfile = state.kind === "session-ended" ? state.profile : null;
  useEffect(() => {
    if (endedProfile) setQueued(queuedFor(endedProfile));
  }, [endedProfile]);

  const signedIn = useCallback(
    async (
      server: string,
      { session, token }: PhoneSignIn,
      via: "sign-in" | "setup",
      siteCode: string | null,
    ) => {
      const profile = { ...newProfile(server, session), siteCode };
      await forgettingToken.current;
      phonePeople.clear(server, session.person.id);
      await saveSignIn(profile, token);
      dispatch({ type: "signed-in", profile, token, via });
      sendPendingSignOut(authApi);
    },
    [],
  );

  const leaveSession = async (profile: Profile) => {
    const leaving = owner;
    if (
      !leaving ||
      currentOwner.current !== leaving ||
      leaving.retirement !== "active"
    )
      return;
    leaving.retirement = "leaving";
    const { server, personId, token } = leaving;
    try {
      await endPush(platform, server, token);
      if (currentOwner.current !== leaving) return;
      phonePeople.clear(server, personId);
      phoneCompliance.clear(server, personId);
      await holdSignOut(profile, token);
    } catch (error) {
      leaving.retirement = "active";
      if (leaving.loss) void loseSession(leaving.loss);
      throw error;
    }
    leaving.retirement = "settled";
    if (currentOwner.current !== leaving) return;
    phoneWeekPms.clear(server, personId);
    phoneFirstWeek.forgetList(server, personId);
    phoneApprovals.clear(server, personId);
    phoneSummaries.clear(server, personId);
    dispatch({ type: "signed-out" });
    sendPendingSignOut(authApi);
  };

  const lastSiteFor = (server: string, personId: string) =>
    profile?.server === server && profile.view.person.id === personId
      ? profile.siteCode
      : null;

  const bootScreen = (
    <View style={{ flex: 1, backgroundColor: colors.canvas }} />
  );
  const screen = (() => {
    if (!fontsLoaded && !fontError) return bootScreen;
    if (closed) return closed.asking ? <CheckingSignIn /> : bootScreen;
    switch (state.kind) {
      case "booting":
      case "checking":
        return bootScreen;
      case "first-run":
        return (
          <FirstRunScreen
            state={state}
            deviceId={deviceId}
            dispatch={dispatch}
            onSignedIn={(server, answer, siteCode) => {
              const { person, sites } = answer.session;
              const first = sites.find(({ code }) => code === siteCode);
              // First run makes this person's first week at that site.
              phoneFirstWeek
                .open(server, person.id)
                .saveKnown(first?.id ?? null);
              return signedIn(server, answer, "setup", siteCode);
            }}
          />
        );
      case "sign-in":
      case "session-ended":
        return (
          <SignInScreen
            key={state.kind}
            state={state}
            humCloud={humCloudUrl}
            queued={state.kind === "session-ended" ? queued : 0}
            deviceId={deviceId}
            dispatch={dispatch}
            onSignedIn={(server, answer) =>
              signedIn(
                server,
                answer,
                "sign-in",
                lastSiteFor(server, answer.session.person.id),
              )
            }
          />
        );
      case "choose-site":
        return (
          <ChooseSiteScreen
            profile={state.profile}
            onChoose={(siteCode) => dispatch({ type: "site-chosen", siteCode })}
            onSignOut={() => {
              const leave = () => leaveSession(state.profile);
              const pending = queuedFor(state.profile);
              if (pending === 0) return leave();
              Alert.alert(signOut.title(pending), signOut.body, [
                { text: signOut.cancel, style: "cancel" },
                { text: signOut.confirm, onPress: leave },
              ]);
            }}
          />
        );
      case "signed-in":
        return showTokens ? (
          <TokensSample onClose={() => setShowTokens(false)} />
        ) : (
          <SignedIn
            platform={platform}
            profile={state.profile}
            token={state.token}
            via={state.via}
            onProfile={(change) =>
              dispatch({ type: "profile-changed", change })
            }
            onLost={loseSession}
            onSignOut={() => leaveSession(state.profile)}
            onDesignTokens={() => setShowTokens(true)}
          />
        );
    }
  })();

  // The phone's gestures (#824) need one root for the whole app; a sheet's
  // own `Modal` adds its own.
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <StatusBar style={scheme === "dark" ? "light" : "dark"} />
        <AppInsets>
          {state.kind === "signed-in" && !closed ? (
            screen
          ) : (
            <ShellProvider platform={platform}>{screen}</ShellProvider>
          )}
        </AppInsets>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
