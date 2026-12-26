import type { Session } from "@hum/session";
import type { DeviceStore } from "@hum/sync/device";
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { firstWeekApi } from "./api.ts";
import { phoneFirstWeek } from "./storage.ts";
import {
  type FirstWeekState,
  type FirstWeekStore,
  firstWeekStore,
  installOf,
  isAdminSomewhere,
} from "./store.ts";
import { onReturn } from "./sync.ts";

/** The signed-in Admin's first week store; null for everyone else. */
export function useFirstWeek({
  server,
  token,
  personId,
  session,
  online,
  records,
  onLost,
}: {
  server: string;
  token: string;
  personId: string;
  session: Session | null;
  online: boolean;
  records: () => DeviceStore | null;
  onLost: (error: "signed_out" | "session_ended") => void;
}): FirstWeekStore | null {
  const latest = useRef({ records, onLost });
  latest.current = { records, onLost };
  const admin = session === null ? null : isAdminSomewhere(session);
  const store = useMemo(
    () =>
      admin
        ? firstWeekStore({
            api: firstWeekApi(server, token),
            saved: phoneFirstWeek.open(server, personId),
            install: (site) =>
              installOf(latest.current.records()?.cursors() ?? {}, site),
            now: Date.now,
            onLost: (error) => latest.current.onLost(error),
          })
        : null,
    [admin, server, token, personId],
  );
  useEffect(() => () => store?.close(), [store]);
  useEffect(() => {
    if (session) store?.signedInAs(session);
  }, [store, session]);
  useEffect(() => store?.setOnline(online), [store, online]);
  useEffect(
    () => (store ? onReturn(AppState, store.refresh) : undefined),
    [store],
  );
  useEffect(() => {
    if (admin === false) phoneFirstWeek.forget(server, personId);
  }, [admin, server, personId]);
  return store;
}

const noList = () => null;
const noChanges = () => () => {};

export const useFirstWeekState = (
  store: FirstWeekStore | null,
): FirstWeekState | null =>
  useSyncExternalStore(store?.subscribe ?? noChanges, store?.state ?? noList);
