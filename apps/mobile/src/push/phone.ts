import { t } from "@hum/i18n/mobile";
import * as Notifications from "expo-notifications";
import * as TaskManager from "expo-task-manager";
import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { AppState, Platform } from "react-native";
import { devBuild, mayCarryCredentials } from "../auth/server.ts";
import { loadSaved } from "../auth/storage.ts";
import { humPush } from "./native.ts";
import { pushApi } from "./push-api.ts";
import { type TapTarget, tapTarget } from "./receive.ts";
import {
  initialRegistration,
  type PushPlatform,
  type RegistrationEffect,
  type RegistrationEvent,
  step,
} from "./registration.ts";
import { receiveWake, WAKE_WAIT_MS, type WakeIo, wakeOfTask } from "./wake.ts";

/**
 * Self-hosted push on the phone (#414, Notifications rule 10): the Android
 * wake task, which notifications show, the tap, registration and sign-out.
 * The rules live in `receive.ts`, `wake.ts` and `registration.ts`; this file
 * only hands them expo-notifications, the phone's module and the API.
 * `index.ts` imports it first, so a wake that launches the app headless finds
 * its task defined.
 */

const CHANNEL = "hum";
const WAKE_TASK = "hum-push-wake";
/** The wake fetch gives up when the late window closes. */
const WAKE_FETCH_MS = WAKE_WAIT_MS.inTime + WAKE_WAIT_MS.late;
/** Sign-out waits this long at most for the device to end. */
const UNREGISTER_MS = 2_000;
/** Wakes already handled, in case the provider sends one twice. */
const SEEN_LIMIT = 200;

let channel: Promise<void> | null = null;

/** Android's `hum` channel, made before the permission ask (Android 13). */
function ensureChannel(): Promise<void> {
  if (Platform.OS !== "android") return Promise.resolve();
  channel ??= Notifications.setNotificationChannelAsync(CHANNEL, {
    name: t("mobile.push.channel"),
    importance: Notifications.AndroidImportance.HIGH,
  }).then(
    () => undefined,
    () => {
      channel = null;
    },
  );
  return channel;
}

// A wake arrives with no title and stays hidden; what shows is the text or
// placeholder the task posts, or on iOS what the extension wrote.
Notifications.setNotificationHandler({
  handleNotification: async (notification) => {
    const { title, sound } = notification.request.content;
    const shows = typeof title === "string" && title !== "";
    return {
      shouldShowBanner: shows,
      shouldShowList: shows,
      shouldPlaySound: shows && sound !== null,
      shouldSetBadge: false,
    };
  },
});

// ---------------------------------------------------------------------------
// The Android wake

const androidWake: WakeIo = {
  // A signed-out phone opens nothing a server that missed the sign-out still seals.
  open: async (wakeId, sealed) =>
    humPush && (await loadSaved()).token
      ? humPush.openSealed(wakeId, sealed)
      : null,
  // With no saved sign-in there is nothing to ask, so the placeholder shows.
  fetch: async (wakeId) => {
    const { token } = await loadSaved();
    if (!token) return null;
    const answer = await pushApi(token.server, token.token, {
      timeoutMs: WAKE_FETCH_MS,
    }).wake(wakeId);
    return answer.kind === "ok" ? answer.value : null;
  },
  session: async () => (await loadSaved()).token?.token ?? null,
  show: async (post) => {
    await ensureChannel();
    await Notifications.scheduleNotificationAsync({
      identifier: post.identifier,
      content: post.content,
      trigger: { channelId: CHANNEL },
    });
  },
};

const seen: string[] = [];

if (Platform.OS === "android") {
  TaskManager.defineTask(WAKE_TASK, async ({ data, error }) => {
    if (error) return;
    const wake = wakeOfTask(data);
    if (!wake || seen.includes(wake.wakeId)) return;
    seen.push(wake.wakeId);
    if (seen.length > SEEN_LIMIT) seen.shift();
    await receiveWake(wake, androidWake).catch(() => {});
  });
  Notifications.registerTaskAsync(WAKE_TASK).catch(() => {});
}

// ---------------------------------------------------------------------------
// The tap

let pendingTap: TapTarget | null = null;
let lastResponse: string | null = null;
const tapListeners = new Set<() => void>();

function takeResponse(response: Notifications.NotificationResponse | null) {
  if (response?.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER)
    return;
  const { request, date } = response.notification;
  const key = `${request.identifier}:${date}`;
  if (key === lastResponse) return;
  lastResponse = key;
  pendingTap = tapTarget(request.content.data);
  for (const listener of tapListeners) listener();
}

// A tap that launched the app is the last response; later taps arrive here.
Notifications.addNotificationResponseReceivedListener(takeResponse);

function subscribeTaps(listener: () => void): () => void {
  tapListeners.add(listener);
  takeResponse(Notifications.getLastNotificationResponse());
  Notifications.clearLastNotificationResponse();
  return () => tapListeners.delete(listener);
}

/**
 * The tap waiting to open, and the call that says it opened. It waits
 * through sign-in, so a tap from a signed-out phone opens once signed in.
 */
export function usePushTap(): [TapTarget | null, () => void] {
  const tap = useSyncExternalStore(subscribeTaps, () => pendingTap);
  const opened = useCallback(() => {
    pendingTap = null;
    for (const listener of tapListeners) listener();
  }, []);
  return [tap, opened];
}

// ---------------------------------------------------------------------------
// Registration

async function askPermission(): Promise<boolean> {
  await ensureChannel();
  const now = await Notifications.getPermissionsAsync();
  if (now.granted) return true;
  if (!now.canAskAgain) return false;
  return (await Notifications.requestPermissionsAsync()).granted;
}

// Serialize Keychain changes so a write already crossing the bridge finishes
// before sign-out clears it. A registration reply after cancellation is ignored.
let wakeAccessQueue: Promise<void> = Promise.resolve();
let cancelRegistration: (() => void) | undefined;

function changeWakeAccess<T>(change: () => Promise<T>): Promise<T> {
  const done = wakeAccessQueue.then(change);
  wakeAccessQueue = done.then(
    () => {},
    () => {},
  );
  return done;
}

function phoneKey(): Promise<string | null> {
  return changeWakeAccess(
    async () => humPush?.sealedKey().catch(() => null) ?? null,
  );
}

/** Null where the build has no provider set up (Android without Firebase). */
function deviceToken(): Promise<string | null> {
  return Notifications.getDevicePushTokenAsync().then(
    (given) => (typeof given.data === "string" ? given.data : null),
    () => null,
  );
}

export function clearPushAccess(): Promise<void> {
  cancelRegistration?.();
  return changeWakeAccess(async () =>
    humPush?.clearWakeAccess().catch(() => {}),
  );
}

type Runs = {
  [K in RegistrationEffect["kind"]]: (
    effect: Extract<RegistrationEffect, { kind: K }>,
  ) => Promise<void>;
};

function effectRuns(
  server: string,
  token: string,
  siteId: () => string | null,
  dispatch: (event: RegistrationEvent) => void,
  timeoutMs?: number,
  isLive: () => boolean = () => false,
): Runs {
  const api = pushApi(server, token, timeoutMs ? { timeoutMs } : {});
  return {
    read_mode: async () => {
      const site = siteId();
      if (!site) return dispatch({ kind: "mode_failed" });
      const answer = await api.mode(site);
      if (answer.kind === "ok") dispatch({ kind: "mode", mode: answer.value });
      else if (answer.kind === "refused" && answer.error.error === "no_inbox")
        dispatch({ kind: "mode", mode: "no_inbox" });
      else dispatch({ kind: "mode_failed" });
    },
    ask_permission: async () =>
      dispatch({
        kind: "permission",
        granted: await askPermission().catch(() => false),
      }),
    get_token: async () => {
      const [given, sealedKey] = await Promise.all([deviceToken(), phoneKey()]);
      dispatch({ kind: "token", token: given, sealedKey });
    },
    // The extension holds the session only where the app itself may send it.
    set_wake_access: ({ scope }) =>
      changeWakeAccess(async () => {
        if (isLive() && humPush && mayCarryCredentials(server, devBuild))
          await humPush.setWakeAccess(server, token, scope);
      }),
    register: async ({ body }) => {
      const answer = await api.register(body);
      dispatch(
        answer.kind === "ok"
          ? { kind: "register_done", ok: true, scope: answer.value }
          : { kind: "register_done", ok: false },
      );
    },
    unregister: async () => {
      await api.unregister();
    },
    clear_wake_access: clearPushAccess,
  };
}

function run(runs: Runs, effect: RegistrationEffect): Promise<void> {
  const handle = runs[effect.kind] as (e: RegistrationEffect) => Promise<void>;
  return handle(effect);
}

/**
 * Registers this phone session for push while signed in: on mount, back in
 * the foreground, on a site change that lets the mode be read, and when the
 * provider changes the token.
 */
export function usePushRegistration({
  platform,
  server,
  token,
  siteId,
}: {
  platform: PushPlatform;
  server: string;
  token: string;
  siteId: string | null;
}): void {
  const site = useRef(siteId);
  site.current = siteId;
  const start = useRef<() => void>(() => {});
  useEffect(() => {
    let state = initialRegistration(platform);
    let live = true;
    const dispatch = (event: RegistrationEvent) => {
      if (!live) return;
      const next = step(state, event);
      state = next.state;
      for (const effect of next.effects) run(runs, effect).catch(() => {});
    };
    const runs = effectRuns(
      server,
      token,
      () => site.current,
      dispatch,
      undefined,
      () => live,
    );
    const cancel = () => {
      live = false;
    };
    cancelRegistration = cancel;
    start.current = () => dispatch({ kind: "start" });
    start.current();
    const foreground = AppState.addEventListener("change", (now) => {
      if (now === "active") dispatch({ kind: "start" });
    });
    const tokens = Notifications.addPushTokenListener((given) => {
      if (!live || typeof given.data !== "string") return;
      const changed = given.data;
      phoneKey().then((sealedKey) =>
        dispatch({ kind: "token_changed", token: changed, sealedKey }),
      );
    });
    return () => {
      cancel();
      if (cancelRegistration === cancel) cancelRegistration = undefined;
      start.current = () => {};
      foreground.remove();
      tokens.remove();
    };
  }, [platform, server, token]);
  useEffect(() => {
    if (siteId) start.current();
  }, [siteId]);
}

/**
 * Sign-out first clears the extension's session and the sealed-text key,
 * then ends this phone's push device with the still-valid token. Hum also
 * ends the device with the session, so a lost DELETE leaves nothing.
 */
export async function endPush(
  platform: PushPlatform,
  server: string,
  token: string,
): Promise<void> {
  const runs = effectRuns(
    server,
    token,
    () => null,
    () => {},
    UNREGISTER_MS,
  );
  const { effects } = step(initialRegistration(platform), {
    kind: "signed_out",
  });
  for (const effect of effects) await run(runs, effect).catch(() => {});
}
