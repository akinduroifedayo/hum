import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { NativeScrollEvent, NativeSyntheticEvent } from "react-native";
import type { AuditApi } from "./api.ts";
import { type AuditScope, auditMemory, type RefusalMarks } from "./memory.ts";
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
    /** Keeps a refusal past this session. */
    marks?: RefusalMarks;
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
    /** The ask it answers. */
    asked: number;
  } | null>(null);
  const [load, setLoad] = useState<Load>("asking");
  const [older, setOlder] = useState<Older>("idle");
  const [attempt, setAttempt] = useState(0);
  /** Asks again for what an answer here could no longer be used for. */
  const [again, setAgain] = useState(0);
  const version = useSyncExternalStore(
    auditMemory.listen,
    auditMemory.version,
    auditMemory.version,
  );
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
    auditMemory.isGone(scope, filter, source.record.marks);
  const mayUse = (asked: number) =>
    scope !== null &&
    !(source.record
      ? auditMemory.isRefused(scope, filter, asked)
      : auditMemory.isOver(asked));
  const trail = gone
    ? null
    : scope &&
        loaded?.scopeId === scopeId &&
        loaded.trail.key === key &&
        mayUse(loaded.asked)
      ? loaded.trail
      : scope
        ? auditMemory.read(scope, key)
        : null;

  /** This page shows Hum's answer that the record isn't available. */
  const showGone = (ask: string) => {
    setLoaded(null);
    setOlder("idle");
    setLoad("failed");
    if (goneAsk.current === ask) return;
    goneAsk.current = ask;
    latest.current.source.record?.onGone?.();
  };
  /**
   * Whether an answer can be used. What it says about a record counts wherever
   * the person is by now; only a page still open on it shows it.
   */
  const heard = (
    at: AuditScope,
    f: AuditFilter,
    asked: number,
    /** Undefined for the site's trail, which no one record's answer is about. */
    unsent: boolean | undefined,
    marks: RefusalMarks | undefined,
    answer: Awaited<ReturnType<AuditApi["page"]>>,
  ): "usable" | "gone" | "old" => {
    if (auditMemory.isOver(asked)) return "old";
    if (unsent === undefined) return "usable";
    if (answer.kind === "ok" && f.cursor === undefined)
      return auditMemory.confirm(at, f, asked, marks) ? "usable" : "old";
    // Hum can't have lost a record it didn't have when it was asked.
    if (
      answer.kind === "refused" &&
      answer.error.error === "not_found" &&
      !unsent
    )
      return auditMemory.refuse(at, f, asked, marks) ? "gone" : "old";
    return auditMemory.isRefused(at, f, asked) ? "old" : "usable";
  };

  /** What this page had is over, or another page brought the record back. */
  const wasGone = useRef(gone);
  // biome-ignore lint/correctness/useExhaustiveDependencies: version stands for what auditMemory holds
  useEffect(() => {
    const isBack = wasGone.current && !gone;
    wasGone.current = gone;
    if (gone || !scope) return;
    if (loaded ? !mayUse(loaded.asked) : isBack && load === "failed") {
      setLoaded(null);
      setAgain((n) => n + 1);
    }
  }, [gone, version]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: key stands for the filter, scopeId for the scope; attempt, generation and again ask again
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
    const asked = auditMemory.ask();
    void s.api.page(f, answered.current === ask).then((answer) => {
      const use = heard(at, f, asked, unsent, s.record?.marks, answer);
      if (mine !== request.current) return;
      if (use === "gone") return showGone(ask);
      if (use === "old") {
        if (s.record && auditMemory.isGone(at, f, s.record.marks))
          setLoad("failed");
        else setAgain((n) => n + 1);
        return;
      }
      if (answer.kind === "ok") {
        answered.current = ask;
        const next = trailFrom(key, answer.value, Date.now());
        auditMemory.write(at, next, asked);
        goneAsk.current = "";
        setLoaded({ scopeId, trail: next, asked });
        setLoad("answered");
      } else if (answer.kind === "unreachable") setLoad("unreachable");
      else if (lost(answer.error.error))
        latest.current.source.onLost(answer.error.error);
      else {
        auditMemory.forget(at, key);
        setLoaded(null);
        setLoad("failed");
      }
    });
    return () => {
      request.current += 1;
    };
  }, [key, online, scopeId, attempt, generation, again]);

  const fetchOlder = (from: Trail) => {
    const { source: s, filter: f } = latest.current;
    const at = s.scope;
    if (!at || scopeId === null || from.nextCursor === null || !s.online)
      return;
    setOlder("loading");
    const mine = request.current;
    const ask = `${scopeId} ${key} ${attempt}`;
    const unsent = s.record?.unsent();
    const asked = auditMemory.ask();
    const page = { ...f, cursor: from.nextCursor };
    void s.api.page(page).then((answer) => {
      const use = heard(at, page, asked, unsent, s.record?.marks, answer);
      if (mine !== request.current) return;
      if (use === "gone") return showGone(ask);
      if (use === "old") return setOlder("idle");
      if (answer.kind === "ok") {
        const next = withOlder(from, answer.value, Date.now());
        auditMemory.write(at, next, asked);
        setLoaded({ scopeId, trail: next, asked });
        setOlder("idle");
      } else if (answer.kind === "refused" && lost(answer.error.error))
        latest.current.source.onLost(answer.error.error);
      else setOlder("failed");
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
