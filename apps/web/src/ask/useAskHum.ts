import { type AskScope, askConversation, type Session } from "@hum/session";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createAskApi } from "../ask-api.ts";
import { createMonitorApi } from "../monitor-api.ts";
import { createReportBuilderApi } from "../report-builder-api.ts";
import {
  type AskedChart,
  type AskStart,
  askGate,
  askReader,
  openAsk,
  pressAsk,
  putAway,
} from "./ask-model.ts";
import { chartSource } from "./chart-source.ts";

/**
 * The one Ask Hum conversation, kept by the shell across its pages. Another
 * account, site or set of roles gets a new, empty one before anything draws.
 */
export function useAskHum({
  session,
  personId,
  enabled,
  online,
  place,
  context,
  onSignedOut,
}: {
  session: Session;
  personId: string;
  /** Whether this person may read the site's work here. */
  enabled: boolean;
  online: boolean;
  /** The page, board and record on screen (`askPlace`); a change checks again. */
  place: string;
  /** What the page on screen is about; it never changes an open conversation. */
  context: AskScope;
  onSignedOut: () => void;
}) {
  const api = useMemo(() => createAskApi(), []);
  const signedOut = useRef(onSignedOut);
  signedOut.current = onSignedOut;
  const { key, siteId } = askReader(session, personId);
  const talk = useMemo(() => {
    const made = askConversation({
      ask: api.ask,
      onSignedOut: () => signedOut.current(),
    });
    made.setReader(enabled ? { key, siteId } : null);
    return made;
  }, [api, enabled, key, siteId]);
  useEffect(() => {
    talk.setReader(enabled ? { key, siteId } : null);
    return () => talk.setReader(null);
  }, [talk, enabled, key, siteId]);
  useSyncExternalStore(talk.subscribe, talk.version, talk.version);

  const gate = useMemo(() => askGate(talk), [talk]);
  useLayoutEffect(
    () => gate.arrive({ session, place, online }),
    [gate, session, place, online],
  );

  const charts = useMemo(
    () => ({ ...createReportBuilderApi(), ...createMonitorApi(siteId) }),
    [siteId],
  );
  const [thread, setThread] = useState({ count: 0, chart: false });
  const about = useRef<AskStart | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const startFrom = (next: AskStart) => {
    const { origin, scope } = next;
    about.current = next;
    setThread(({ count }) => ({ count: count + 1, chart: origin !== null }));
    talk.start(scope, origin && chartSource(charts, siteId, origin));
  };
  const start = (scope: AskScope) => startFrom({ origin: null, scope });
  const openFrom = (next: AskStart) =>
    openAsk(talk, about.current, next, startFrom);
  return {
    talk,
    state: gate.read({ session, place, online }),
    enabled,
    online,
    context,
    /** Counts conversations, so one's unsent words never reach the next. */
    thread: thread.count,
    /** Whether it is about one chart, which is never the whole page. */
    aboutChart: thread.chart && talk.subject()?.source !== null,
    triggerRef,
    start,
    /** A page's or record's own shortcut: its scope, restored if already open. */
    open: (scope: AskScope) => openFrom({ origin: null, scope }),
    /** The same for one chart; another chart always starts over. */
    openChart: (asked: AskedChart) => openFrom(asked),
    press: () => pressAsk(talk, () => start(context)),
    putAway: () => putAway(talk),
  };
}

export type AskHum = ReturnType<typeof useAskHum>;
