import { t } from "@hum/i18n/mobile";
import {
  parseSimilarFixSummary,
  type SimilarFix,
  type SimilarFixSummary,
  siteClock,
  siteDay,
} from "@hum/session";
import { type Transport, TransportError } from "@hum/sync/device";
import { type Answer, type ApiOptions, apiCaller } from "../auth/api.ts";
import { storeFileName } from "../sync/person-store.ts";
import type { PhoneFix } from "./similar-fixes.ts";
import type { WorkOrderNode } from "./store.ts";

const refusal = (body: unknown) =>
  isObject(body) && body.error === "not_found" ? ("not_found" as const) : null;

/**
 * The AI lines' own calls (#1477): `read` asks the AI nothing, `write` has it
 * write them. They don't ask for `?sources=1`: that answer counts other work,
 * and must never be kept in place of this one (#1695).
 */
export function summaryApi(
  server: string,
  token: string,
  options: ApiOptions = {},
) {
  const call = apiCaller(server, refusal, options);
  const at = (method: "GET" | "POST") => (id: string, signal: AbortSignal) =>
    call(
      `/api/work-orders/${encodeURIComponent(id)}/similar-fixes/summary`,
      { method, secret: true, token, signal },
      parseSimilarFixSummary,
    );
  return { read: at("GET"), write: at("POST") };
}

/** Whose lines these are, and the roles they were read under. */
export interface SummaryScope {
  server: string;
  personId: string;
  siteId: string;
  access: string;
}

export interface KeptSummary {
  id: string;
  text: string;
  written_at: string;
  fetched_at: string;
  /** The earlier work as this phone held it then (`heldCopy`). */
  copy: string;
}

export interface KeptSummaries {
  /** The lines kept for a work order, if the phone still holds the same earlier work. */
  read(id: string, copy: string | null): KeptSummary | null;
  /**
   * Notes that Hum is asked now. Answers can land in another order than they
   * were asked for, so one says nothing about a work order that a later ask
   * already settled.
   */
  ask(): number;
  save(entry: KeptSummary, asked?: number): void;
  /**
   * Forgets one work order's lines, or the whole site's. `unless` are the lines
   * Hum just gave: those same ones stay.
   */
  drop(id?: string, asked?: number, unless?: SummaryLines): void;
}

type SummaryLines = Pick<KeptSummary, "text" | "written_at">;

/** The part of expo-sqlite's key-value file this uses. */
export interface SummaryFile {
  getItemSync(key: string): string | null;
  setItemSync(key: string, value: string): void;
  clearSync(): unknown;
}

const MAX_KEPT = 50;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isKept = (value: unknown): value is KeptSummary =>
  isObject(value) &&
  [value.id, value.text, value.written_at, value.fetched_at, value.copy].every(
    (field) => typeof field === "string",
  );

/** One file per server and person, next to their sync store, never inside it. */
export const summaryFileName = (server: string, personId: string) =>
  storeFileName(server, personId).replace(/^hum-sync-/, "hum-similar-");

/**
 * The AI lines this phone fetched, for when it has no signal. `clear` empties
 * a person's file; what was opened before it saves nothing more, so a late
 * answer can't bring the lines back.
 */
export function summaryShelf(file: (name: string) => SummaryFile) {
  const cleared = new Map<string, number>();
  let asks = 0;
  /** The roles each file and site was last opened under. */
  const opened = new Map<string, string>();
  /** The latest ask that settled each work order, or a whole site. */
  const settled = new Map<string, number>();
  const attempt = <T>(act: () => T): T | null => {
    try {
      return act();
    } catch (err) {
      console.error("similar fix summaries on this phone failed:", err);
      return null;
    }
  };
  return {
    open(scope: SummaryScope): KeptSummaries {
      const name = summaryFileName(scope.server, scope.personId);
      const since = cleared.get(name);
      const key = `similar-fixes:${scope.siteId}`;
      const at = (...id: string[]) => JSON.stringify([name, key, ...id]);
      opened.set(at(), scope.access);
      const ask = () => ++asks;
      const settledAt = (id: string) =>
        Math.max(settled.get(at()) ?? 0, settled.get(at(id)) ?? 0);
      const load = (): KeptSummary[] => {
        const body: unknown = attempt(() =>
          JSON.parse(file(name).getItemSync(key) ?? "null"),
        );
        return isObject(body) &&
          body.server === scope.server &&
          body.personId === scope.personId &&
          body.siteId === scope.siteId &&
          body.access === scope.access &&
          Array.isArray(body.kept)
          ? body.kept.filter(isKept)
          : [];
      };
      const store = (kept: KeptSummary[]) => {
        if (cleared.get(name) === since && opened.get(at()) === scope.access)
          attempt(() =>
            file(name).setItemSync(key, JSON.stringify({ ...scope, kept })),
          );
      };
      return {
        read: (id, copy) =>
          load().find((kept) => kept.id === id && kept.copy === copy) ?? null,
        ask,
        save: (entry, asked = ask()) => {
          if (asked < settledAt(entry.id)) return;
          settled.set(at(entry.id), asked);
          store(
            [entry, ...load().filter(({ id }) => id !== entry.id)].slice(
              0,
              MAX_KEPT,
            ),
          );
        },
        drop: (id, asked = ask(), unless) => {
          if (asked < (id ? settledAt(id) : (settled.get(at()) ?? 0))) return;
          settled.set(id ? at(id) : at(), asked);
          const all = load();
          const left = all.filter((kept) =>
            id
              ? kept.id !== id ||
                (kept.text === unless?.text &&
                  kept.written_at === unless.written_at)
              : settledAt(kept.id) > asked,
          );
          if (left.length < all.length) store(left);
        },
      };
    },
    clear(server: string, personId: string) {
      const name = summaryFileName(server, personId);
      cleared.set(name, (cleared.get(name) ?? 0) + 1);
      attempt(() => file(name).clearSync());
    },
  };
}

/**
 * Runs `forget` when Hum refuses a cursor it didn't give out: it was restored
 * (Restore rule 8), or what this person may read there changed.
 */
export function onCursorRefused<T extends Transport>(
  transport: T,
  forget: () => void,
): T {
  return {
    ...transport,
    pull: async (request, signal) => {
      try {
        return await transport.pull(request, signal);
      } catch (err) {
        if (err instanceof TransportError && err.refusedCursors) forget();
        throw err;
      }
    },
  };
}

/** The earlier work this phone lists with no signal, or null while a change to it waits to sync. */
export function heldCopy(
  held: readonly PhoneFix[],
  orders: readonly Pick<WorkOrderNode, "id" | "sync" | "details_unsent">[],
): string | null {
  const synced = new Set(
    orders
      .filter((w) => w.sync === "synced" && !w.details_unsent)
      .map(({ id }) => id),
  );
  return held.length > 0 && held.every(({ id }) => synced.has(id))
    ? JSON.stringify(held)
    : null;
}

/** Whether two lists of parts agree. A phone can't name parts from stock, only count them. */
function sameParts(held: SimilarFix["parts"], parts: SimilarFix["parts"]) {
  const total = (of: SimilarFix["parts"]) =>
    Math.round(of.reduce((sum, { quantity }) => sum + quantity, 0) * 1000);
  return held.some(({ name }) => name === t("mobile.similar.partUnknown"))
    ? total(held) === total(parts)
    : held.length === parts.length &&
        held.every(
          ({ name, quantity }, i) =>
            name === parts[i]?.name && quantity === parts[i]?.quantity,
        );
}

/**
 * Whether the phone's own list is the work Hum listed, saying the same. The
 * order may differ: Hum can date a guest's work that their phone can't.
 */
export const holdsSame = (
  held: readonly PhoneFix[],
  fixes: readonly PhoneFix[],
) =>
  held.length === fixes.length &&
  fixes.every((fix) => {
    const own = held.find(({ id }) => id === fix.id);
    return (
      own?.problem === fix.problem &&
      own.cause === fix.cause &&
      own.remedy === fix.remedy &&
      own.worked_ms === fix.worked_ms &&
      sameParts(own.parts, fix.parts)
    );
  });

export interface Summaries {
  api: ReturnType<typeof summaryApi>;
  open: () => KeptSummaries;
}

/** Nothing, bars while Hum writes, or the words. */
export type SummaryShown =
  | null
  | "writing"
  | { text: string; written_at: string };

export const SUMMARY_WAIT_MS = 3000;

/**
 * Follows the AI lines for the list on screen until they are there or three
 * seconds pass. Words written from any other list are left out. Returns what
 * stops it, after which it shows and keeps nothing more.
 */
export function followSummary({
  summaries,
  id,
  list,
  copy,
  show,
}: {
  summaries: Summaries;
  id: string;
  /** The fixes on screen, as JSON. */
  list: string;
  /** The same work as this phone holds it now; null when it holds it otherwise. */
  copy: () => string | null;
  show: (shown: SummaryShown) => void;
}): () => void {
  const kept = summaries.open();
  const control = new AbortController();
  const { signal } = control;
  const stop = () => {
    control.abort();
    clearTimeout(timer);
  };
  /** What Hum said when asked then. No answer at all leaves the kept lines as they are. */
  const hear = (
    answer: Answer<SimilarFixSummary, "not_found">,
    asked: number,
  ): SummaryShown => {
    if (answer.kind === "unreachable") return null;
    const found = answer.kind === "ok" ? answer.value : null;
    if (!found?.summary) {
      kept.drop(found && !found.ai_on ? undefined : id, asked);
      return null;
    }
    const { text, written_at, fixes } = found.summary;
    const listed = JSON.stringify(fixes) === list;
    const held = listed ? copy() : null;
    if (held)
      kept.save(
        {
          id,
          text,
          written_at,
          fetched_at: new Date().toISOString(),
          copy: held,
        },
        asked,
      );
    else kept.drop(id, asked, { text, written_at });
    return listed ? { text, written_at } : null;
  };
  const end = (shown: SummaryShown) => {
    stop();
    show(shown);
  };
  const timer = setTimeout(() => end(null), SUMMARY_WAIT_MS);
  void (async () => {
    const readAt = kept.ask();
    const found = await summaries.api.read(id, signal);
    if (signal.aborted) return;
    const shown = hear(found, readAt);
    if (found.kind !== "ok" || !found.value.ready || found.value.summary)
      return end(shown);
    show("writing");
    const writeAt = kept.ask();
    const written = await summaries.api.write(id, signal);
    if (!signal.aborted) end(hear(written, writeAt));
  })();
  return stop;
}

/** `Written today, 07:58`, and when the phone fetched it if it shows a kept one. */
export function summaryTimes(
  written_at: string,
  fetched_at: string | null,
  zone: string,
  now: Date,
): string[] {
  const at = (instant: string) => {
    const day = siteDay(instant, zone, now);
    return {
      day: day.kind === "today" ? null : day.text,
      time: siteClock(instant, zone),
    };
  };
  const written = at(written_at);
  const fetched = fetched_at === null ? null : at(fetched_at);
  if (fetched?.day === written.day && fetched.time === written.time)
    return [
      written.day === null
        ? t("mobile.similar.bothToday", { time: written.time })
        : t("mobile.similar.bothOn", { day: written.day, time: written.time }),
    ];
  return [
    written.day === null
      ? t("mobile.similar.writtenToday", { time: written.time })
      : t("mobile.similar.writtenOn", { day: written.day, time: written.time }),
    ...(fetched
      ? [
          fetched.day === null
            ? t("mobile.similar.fetchedToday", { time: fetched.time })
            : t("mobile.similar.fetchedOn", {
                day: fetched.day,
                time: fetched.time,
              }),
        ]
      : []),
  ];
}
