import type { DocumentGroup, PmDraftPage } from "@hum/session";
import type { PagesOf } from "./document-pages.ts";

/** The most manuals Hum reads for one phrase. */
const MAX_MANUALS = 5;
const MAX_KEPT = 500;
const MAX_WAITING = 10;
/** How long a read that was cut short stands for "no page" before another. */
const CUT_SHORT_MS = 10 * 60_000;

/** One manual the reader may open now, at its newest version. */
export interface Manual {
  document_id: string;
  version_id: string;
  title: string;
  number: number;
}

/** The PDFs among a work order's technical documents, nearest owner first. */
export const manualsIn = (groups: readonly DocumentGroup[]): Manual[] =>
  groups
    .flatMap(({ documents }) => documents)
    .filter(({ newest }) => newest.mime_type === "application/pdf")
    .slice(0, MAX_MANUALS)
    .map(({ id, title, newest }) => ({
      document_id: id,
      version_id: newest.id,
      title,
      number: newest.number,
    }));

/** Text as it is compared: width, case and line breaks say nothing. */
const plain = (text: string) =>
  text.normalize("NFKC").toLocaleLowerCase("en").replace(/\s+/gu, " ").trim();

const LETTER = /[\p{L}\p{M}\p{N}]/u;
/** `Shaft seal ........ 42` points at a page and says nothing itself. */
const CONTENTS = /(?:\.\s?){4,}\s*\d+\s*$/u;

function timesNamed(text: string, phrase: string): number {
  let count = 0;
  for (
    let at = text.indexOf(phrase);
    at >= 0;
    at = text.indexOf(phrase, at + phrase.length)
  )
    if (
      !LETTER.test(text.slice(0, at).slice(-1)) &&
      !LETTER.test(text.charAt(at + phrase.length))
    )
      count += 1;
  return count;
}

/**
 * The page that names one of `phrases` most, whole and word for word, or null.
 * The first wins a tie. A near spelling, a plural and a contents line don't
 * count: Hum cites no page it would have to guess at.
 */
export function pageNaming(
  pages: readonly PmDraftPage[],
  phrases: readonly string[],
): number | null {
  const wanted = phrases.map(plain).filter((phrase) => phrase.length >= 3);
  let best = { page: null as number | null, count: 0 };
  for (const { page, text } of pages) {
    const said = plain(
      text
        .split("\n")
        .filter((line) => !CONTENTS.test(line))
        .join("\n"),
    );
    const count = Math.max(0, ...wanted.map((p) => timesNamed(said, p)));
    if (count > best.count) best = { page, count };
  }
  return best.page;
}

/**
 * Finds the page of a manual that names what earlier work shares. Each answer
 * is kept in memory by version, whose file never changes, and never says who
 * may read it: the caller passes only manuals the reader may open now.
 */
export function createManualSupport(
  pagesOf: PagesOf,
  now: () => number = Date.now,
) {
  const kept = new Map<string, { page: number | null; again_at?: number }>();
  const searching = new Map<string, Promise<void>>();
  let queue = Promise.resolve();
  /** The last manual read, since a part and a remedy are often asked for together. */
  let last: { version_id: string; pages: PmDraftPage[] } | null = null;

  const keyOf = ({ version_id }: Manual, phrases: readonly string[]) =>
    JSON.stringify([version_id, phrases]);

  function search(manual: Manual, phrases: readonly string[]): Promise<void> {
    const key = keyOf(manual, phrases);
    const under = searching.get(key);
    if (under) return under;
    if (searching.size >= MAX_WAITING) return Promise.resolve();
    // One file at a time, so a planner's PM draft always finds a free reader.
    const job = queue
      .then(async () => {
        const { version_id } = manual;
        const read =
          last?.version_id === version_id ? last : await pagesOf(version_id);
        if ("pages" in read) last = { version_id, pages: read.pages };
        // `busy` passes, so the next look tries again.
        if ("problem" in read && read.problem === "busy") return;
        const oldest = kept.size >= MAX_KEPT && kept.keys().next().value;
        if (oldest) kept.delete(oldest);
        if ("pages" in read)
          kept.set(key, { page: pageNaming(read.pages, phrases) });
        // A read that ran out of time or memory says so too, and a slow
        // moment passes. The others are the file's own, which never changes.
        else
          kept.set(key, {
            page: null,
            ...(read.problem === "too_large" && {
              again_at: now() + CUT_SHORT_MS,
            }),
          });
      })
      .catch((err) => console.error("reading a manual failed:", err))
      .finally(() => searching.delete(key));
    searching.set(key, job);
    queue = job;
    return job;
  }

  /** What is known now: the first manual with a page, and whether any is unread. */
  function known(
    manuals: readonly Manual[],
    phrases: readonly string[],
    isDue = (_again_at: number) => false,
  ) {
    for (const manual of manuals) {
      const answer = kept.get(keyOf(manual, phrases));
      if (!answer || (answer.again_at && isDue(answer.again_at)))
        return { found: null, unread: manual };
      const { page } = answer;
      if (page !== null) return { found: { ...manual, page }, unread: null };
    }
    return { found: null, unread: null };
  }

  return {
    /** Whether every manual that matters has been read for these phrases. */
    read: (manuals: readonly Manual[], phrases: readonly string[]) =>
      known(manuals, phrases).unread === null,

    find: (manuals: readonly Manual[], phrases: readonly string[]) =>
      known(manuals, phrases).found,

    /** Reads manuals in order until one names a phrase, or all are read. */
    async look(manuals: readonly Manual[], phrases: readonly string[]) {
      const unreadNow = () =>
        known(manuals, phrases, (again_at) => again_at <= now()).unread;
      for (;;) {
        const unread = unreadNow();
        if (!unread) return;
        await search(unread, phrases);
        // It was busy, broke or was refused a place: the next read tries again.
        if (unreadNow() === unread) return;
      }
    },
  };
}
