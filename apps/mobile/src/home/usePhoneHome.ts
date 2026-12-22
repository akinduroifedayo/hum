import type { Session, ShortageAccess } from "@hum/session";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AppState } from "react-native";
import type { ArrangeLoss } from "./arrange.ts";
import { homeLayoutApi } from "./layout-api.ts";
import { monitorApi, shortagesRead } from "./monitor-api.ts";
import { siteHomeReads } from "./performance-api.ts";
import {
  backlogAskFrom,
  backlogBefore,
  openPhoneHome,
  type PhoneHome,
  phoneHomeKey,
} from "./phone-home.ts";

/** The shell's own screens for a Storekeeper's rows. One left out isn't offered. */
export type HomeOpeners = Pick<ShortageAccess, "openPickList" | "openReceipt">;

export interface PhoneHomeOptions {
  /** Kept current by the shell and read at each press. */
  openers: { readonly current: HomeOpeners };
  server: string;
  token: string;
  personId: string;
  siteId: string | null;
  session: Session | null;
  online: boolean;
  onLost: (error: ArrangeLoss) => void;
  /** Announces a change made on this phone. It must keep its identity. */
  dataChanged?: (listener: () => void) => () => void;
}

const nothing = {
  subscribe: () => () => {},
  before: () => null,
  askFrom: () => undefined,
};

/** The Backlog count Hum recorded for the date it compares with, once read. */
export function useBacklogBefore(home: PhoneHome | null): number | null {
  const monitor = home?.monitor;
  return useSyncExternalStore(
    monitor?.subscribe ?? nothing.subscribe,
    monitor ? () => backlogBefore(monitor.current()) : nothing.before,
  );
}

/** `backlogAskFrom`, kept current; undefined until Hum has answered. */
export function useBacklogAskFrom(
  home: PhoneHome | null,
): string | null | undefined {
  const monitor = home?.monitor;
  return useSyncExternalStore(
    monitor?.subscribe ?? nothing.subscribe,
    monitor
      ? () => backlogAskFrom(monitor.current().widgets.backlog)
      : nothing.askFrom,
  );
}

/** Null for a guest, or anyone who may not read the site's records. */
export function usePhoneHome(options: PhoneHomeOptions): PhoneHome | null {
  const { server, token, personId, siteId, session, online, dataChanged } =
    options;
  const [opened, setOpened] = useState<{
    key: string;
    home: PhoneHome;
  } | null>(null);
  const latest = useRef(options);
  latest.current = options;
  const signedInAs = useRef(session);
  if (session) signedInAs.current = session;
  const key = phoneHomeKey(session, personId);
  // Nothing read for another site or role shows, not even for one render.
  const home = opened?.key === key ? opened.home : null;
  useEffect(() => {
    const person = signedInAs.current;
    if (key === null || siteId === null || person === null) return;
    const made = openPhoneHome({
      reads: {
        monitor: monitorApi(server, token, siteId),
        layout: homeLayoutApi(server, token, siteId),
        site: siteHomeReads(server, token, siteId),
        shortages: shortagesRead(server, token, siteId),
      },
      access: () => ({
        person_id: latest.current.personId,
        session: signedInAs.current ?? person,
        ...latest.current.openers.current,
      }),
      onLost: (error) => latest.current.onLost(error),
      ...(dataChanged ? { dataChanged } : {}),
    });
    setOpened({ key, home: made });
    return () => {
      made.close();
      setOpened(null);
    };
  }, [server, token, personId, siteId, key, dataChanged]);
  const wasOnline = useRef(online);
  useEffect(() => {
    const back = online && !wasOnline.current;
    wasOnline.current = online;
    if (!home) return;
    if (back) void home.refresh();
    const foreground = AppState.addEventListener("change", (now) => {
      if (now === "active") void home.refresh();
    });
    return () => foreground.remove();
  }, [home, online]);
  return home;
}
