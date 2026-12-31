import type { DocumentGroup, PmDraftPage } from "@hum/session";
import type { PagesOf } from "./document-pages.ts";

/** The most manuals Hum reads for one phrase. */
const MAX_MANUALS = 5;
/** Answers kept, and as many versions that gave no pages. */
const MAX_KEPT = 500;
/** Lookups at a time, each for one manual and phrase, whoever shares its read. */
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

/** Keeps the newest `MAX_KEPT`. */
function keep<T>(map: Map<string, T>, key: string, value: T) {
  map.delete(key);
  const oldest = map.size >= MAX_KEPT && map.keys().next().value;
  if (oldest) map.delete(oldest);
  map.set(key, value);
}

/**
 * Finds the page of a manual that names what earlier work shares. A manual is
 * read once for everything asked of it, and each question gets its own match.
 * What is known is kept in memory by version, whose file never changes, and
 * never says who may read it: the caller passes only manuals the reader may
 * open now.
 */
export function createManualSupport(
  pagesOf: PagesOf,
  now: () => number = Date.now,
) {
  const kept = new Map<string, number | null>();
  /** The versions a read gave no pages for, and when to read each again, if ever. */
  const noPages = new Map<string, number>();
  const searching = new Map<string, Promise<void>>();
  const reading = new Map<string, Promise<PmDraftPage[] | null>>();
  let queue: Promise<unknown> = Promise.resolve();
  /** The last manual read, since a part and a remedy are often asked for together. */
  let last: { version_id: string; pages: PmDraftPage[] } | null = null;

  const keyOf = ({ version_id }: Manual, phrases: readonly string[]) =>
    JSON.stringify([version_id, phrases]);

  /** A version's pages, or null when this read gave none. */
  async function readNow(version_id: string) {
    try {
      if (last?.version_id === version_id) return last.pages;
      const read = await pagesOf(version_id);
      if ("pages" in read) {
        last = { version_id, pages: read.pages };
        noPages.delete(version_id);
        return read.pages;
      }
      // `busy` passes, so the next look tries again. A read that ran out of
      // time or memory says `too_large`, and a slow moment passes too. The
      // others are the file's own, which never changes.
      if (read.problem !== "busy")
        keep(
          noPages,
          version_id,
          read.problem === "too_large" ? now() + CUT_SHORT_MS : Infinity,
        );
    } catch (err) {
      console.error("reading a manual failed:", err);
    } finally {
      // With what it found in place, so nobody who asks now starts another.
      reading.delete(version_id);
    }
    return null;
  }

  function pagesFor({ version_id }: Manual) {
    const under = reading.get(version_id);
    if (under) return under;
    // One file at a time, so a planner's PM draft always finds a free reader.
    const read = queue.then(() => readNow(version_id));
    reading.set(version_id, read);
    queue = read;
    return read;
  }

  function search(manual: Manual, phrases: readonly string[]): Promise<void> {
    const key = keyOf(manual, phrases);
    const under = searching.get(key);
    if (under) return under;
    if (searching.size >= MAX_WAITING) return Promise.resolve();
    const job = pagesFor(manual)
      .then((pages) => {
        if (pages) keep(kept, key, pageNaming(pages, phrases));
      })
      .catch((err) => console.error("searching a manual failed:", err))
      .finally(() => searching.delete(key));
    searching.set(key, job);
    return job;
  }

  /**
   * What is known now: the first manual with a page, and whether any is unread.
   * One due another read still has no page, until `look` has read it.
   */
  function known(
    manuals: readonly Manual[],
    phrases: readonly string[],
    { due = false } = {},
  ) {
    for (const manual of manuals) {
      const page = kept.get(keyOf(manual, phrases));
      if (typeof page === "number")
        return { found: { ...manual, page }, unread: null };
      if (page === null) continue;
      const again_at = noPages.get(manual.version_id);
      if (again_at === undefined || (due && again_at <= now()))
        return { found: null, unread: manual };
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
      for (;;) {
        const { unread } = known(manuals, phrases, { due: true });
        if (!unread) return;
        await search(unread, phrases);
        // It was busy, broke or was refused a place: the next read tries again.
        if (known(manuals, phrases, { due: true }).unread === unread) return;
      }
    },
  };
}
