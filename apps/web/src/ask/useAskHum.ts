import { type AskScope, askConversation, type Session } from "@hum/session";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createAskApi } from "../ask-api.ts";
import { askReader, pressAsk, putAway, sameScope } from "./ask-model.ts";

/**
 * The one Ask Hum conversation, kept by the shell across its pages. Another
 * account, site or set of roles gets a new, empty one before anything draws.
 */
export function useAskHum({
  session,
  personId,
  enabled,
  online,
  context,
  onSignedOut,
}: {
  session: Session;
  personId: string;
  /** Whether this person may read the site's work here. */
  enabled: boolean;
  online: boolean;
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

  const checked = useRef(session);
  useEffect(() => {
    if (checked.current === session) return;
    checked.current = session;
    talk.recheck();
  }, [session, talk]);
  const wasOnline = useRef(online);
  useEffect(() => {
    const back = online && !wasOnline.current;
    wasOnline.current = online;
    if (back) talk.recheck();
  }, [online, talk]);

  const [thread, setThread] = useState(0);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const start = (scope: AskScope) => {
    setThread((n) => n + 1);
    talk.start(scope);
  };
  return {
    talk,
    state: talk.read(),
    enabled,
    online,
    context,
    /** Counts conversations, so one's unsent words never reach the next. */
    thread,
    triggerRef,
    start,
    /** A chart's or record's own shortcut: its scope, restored if already open. */
    open(scope: AskScope) {
      const now = talk.read();
      if (now.kind === "ready" && sameScope(now.scope, scope)) {
        if (now.view === "minimized") talk.restore();
      } else start(scope);
    },
    press: () => pressAsk(talk, () => start(context)),
    putAway: () => putAway(talk),
  };
}

export type AskHum = ReturnType<typeof useAskHum>;
