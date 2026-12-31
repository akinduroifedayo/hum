import { useEffect, useRef, useState } from "react";
import type { NativeScrollEvent, NativeSyntheticEvent } from "react-native";
import type { AuditApi } from "./api.ts";
import { type AuditScope, auditMemory } from "./memory.ts";
import {
  filterKey,
  nearEnd,
  type Older,
  shouldLoadOlder,
  type Trail,
  trailFrom,
  withOlder,
} from "./model.ts";
import type { AuditFilter } from "./types.ts";

export type Load = "asking" | "answered" | "unreachable" | "failed";

export interface PagesSource {
  api: AuditApi;
  /** Null when this person may not see these entries: nothing loads or shows. */
  scope: AuditScope | null;
  online: boolean;
  onLost: (error: "signed_out" | "session_ended") => void;
  /** Set for one record's Activity, never for the site's trail. */
  record?: {
    /** This phone made the record and Hum may not have it yet. */
    unsent: () => boolean;
    /** Hum said the record isn't available: once until it answers otherwise. */
    onGone?: () => void;
  };
}

export interface Pages {
  key: string;
  trail: Trail | null;
  load: Load;
  /**
   * Hum said the record isn't available. It holds, whatever `load` says,
   * until Hum gives the record again. Only a record's Activity has it.
   */
  gone: boolean;
  older: Older;
  loadOlder: () => void;
  retry: () => void;
  /** For the scroll view: the next page loads 5 rows from the end. */
  onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => void;
}

/**
 * Pages of one filter set from Hum, 50 at a time, newest first. Each answer
 * is remembered in this session's audit memory (scoped to person, site and
 * roles, never on disk), so with no connection the screen shows what was
 * last loaded. A refusal forgets it. A new `generation` asks again for the
 * same filter set, keeping what shows until Hum answers.
 */
export function useAuditPages(
  source: PagesSource,
  filter: AuditFilter,
  generation = 0,
): Pages {
  const key = filterKey(filter);
  const { scope, online } = source;
  const scopeId = scope ? JSON.stringify(scope) : null;
  const [loaded, setLoaded] = useState<{
    scopeId: string;
    trail: Trail;
  } | null>(null);
  const [load, setLoad] = useState<Load>("asking");
  const [older, setOlder] = useState<Older>("idle");
  const [attempt, setAttempt] = useState(0);
  /** `auditMemory` holds what is gone, and tells no one. */
  const [, redraw] = useState(0);
  /** The ask Hum last answered with `gone`, so a sync it starts isn't a loop. */
  const goneAsk = useRef("");
  const request = useRef(0);
  /** What the person last asked for that Hum answered. */
  const answered = useRef("");
  const latest = useRef({ source, filter });
  latest.current = { source, filter };
  const lost = (error: string): error is "signed_out" | "session_ended" =>
    error === "signed_out" || error === "session_ended";
  const gone =
    scope !== null &&
    source.record !== undefined &&
    auditMemory.isGone(scope, filter);
  const trail = gone
    ? null
    : scope && loaded?.scopeId === scopeId && loaded.trail.key === key
      ? loaded.trail
      : scope
        ? auditMemory.read(scope, key)
        : null;

  /** Takes Hum's answer that the record isn't available; false for any other. */
  const wentGone = (
    at: AuditScope,
    f: AuditFilter,
    ask: string,
    unsent: boolean | undefined,
    error: string,
  ): boolean => {
    // Hum can't have lost a record it didn't have when it was asked.
    if (error !== "not_found" || unsent !== false) return false;
    auditMemory.forgetRecord(at, f);
    setLoaded(null);
    setOlder("idle");
    setLoad("failed");
    redraw((n) => n + 1);
    if (goneAsk.current !== ask) {
      goneAsk.current = ask;
      latest.current.source.record?.onGone?.();
    }
    return true;
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: key stands for the filter, scopeId for the scope; attempt and generation ask again
  useEffect(() => {
    setOlder("idle");
    const mine = ++request.current;
    const { source: s, filter: f } = latest.current;
    const at = s.scope;
    if (!at || scopeId === null) return;
    if (!s.online) {
      setLoad("unreachable");
      return;
    }
    // The same ask once more is a sync's or a connection's, not the person's.
    const ask = `${scopeId} ${key} ${attempt}`;
    if (goneAsk.current !== ask) setLoad("asking");
    const unsent = s.record?.unsent();
    void s.api.page(f, answered.current === ask).then((answer) => {
      if (mine !== request.current) return;
      if (answer.kind === "ok") {
        answered.current = ask;
        const next = trailFrom(key, answer.value, Date.now());
        auditMemory.write(at, next);
        goneAsk.current = "";
        if (s.record) auditMemory.isBack(at, f);
        setLoaded({ scopeId, trail: next });
        setLoad("answered");
      } else if (answer.kind === "unreachable") setLoad("unreachable");
      else if (lost(answer.error.error))
        latest.current.source.onLost(answer.error.error);
      else if (!wentGone(at, f, ask, unsent, answer.error.error)) {
        auditMemory.forget(at, key);
        setLoaded(null);
        setLoad("failed");
      }
    });
    return () => {
      request.current += 1;
    };
  }, [key, online, scopeId, attempt, generation]);

  const fetchOlder = (from: Trail) => {
    const { source: s, filter: f } = latest.current;
    const at = s.scope;
    if (!at || scopeId === null || from.nextCursor === null || !s.online)
      return;
    setOlder("loading");
    const mine = request.current;
    const ask = `${scopeId} ${key} ${attempt}`;
    const unsent = s.record?.unsent();
    void s.api.page({ ...f, cursor: from.nextCursor }).then((answer) => {
      if (mine !== request.current) return;
      if (answer.kind === "ok") {
        const next = withOlder(from, answer.value, Date.now());
        auditMemory.write(at, next);
        setLoaded({ scopeId, trail: next });
        setOlder("idle");
      } else if (answer.kind === "refused" && lost(answer.error.error))
        latest.current.source.onLost(answer.error.error);
      else if (
        answer.kind !== "refused" ||
        !wentGone(at, f, ask, unsent, answer.error.error)
      )
        setOlder("failed");
    });
  };
  const loadOlder = () => {
    if (load !== "asking" && trail && shouldLoadOlder(trail, older, online))
      fetchOlder(trail);
  };
  return {
    key,
    trail,
    // For another record this is what the last one was told.
    load: scope ? load : "failed",
    gone,
    older,
    loadOlder,
    retry: () => {
      if (older === "failed" && trail) fetchOlder(trail);
      else setAttempt((n) => n + 1);
    },
    onScroll: (e) => {
      if (nearEnd(e.nativeEvent)) loadOlder();
    },
  };
}
