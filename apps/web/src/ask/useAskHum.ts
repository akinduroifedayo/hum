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
import { askGate, askReader, openAsk, pressAsk, putAway } from "./ask-model.ts";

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

  const [thread, setThread] = useState(0);
  const about = useRef<AskScope | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const start = (scope: AskScope) => {
    about.current = scope;
    setThread((n) => n + 1);
    talk.start(scope);
  };
  return {
    talk,
    state: gate.read({ session, place, online }),
    enabled,
    online,
    context,
    /** Counts conversations, so one's unsent words never reach the next. */
    thread,
    triggerRef,
    start,
    /** A chart's or record's own shortcut: its scope, restored if already open. */
    open: (scope: AskScope) => openAsk(talk, about.current, scope, start),
    press: () => pressAsk(talk, () => start(context)),
    putAway: () => putAway(talk),
  };
}

export type AskHum = ReturnType<typeof useAskHum>;
