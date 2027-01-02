// How a quote is compared with the text it is said to come from.

const WORD = /[\p{L}\p{N}]/u;
const MIN_QUOTE = 3;

/** A break in the page's layout, each one character, where a space would be. */
const WRAP = "\n";
/** A new line that starts like a sentence. */
export const NEW_LINE = "\u2028";
/** A blank line, or a new list item. */
const NEW_BLOCK = "\u2029";

const breakOf = (run: string, next: string) =>
  !/[\n\r\u2028\u2029]/.test(run)
    ? " "
    : /\n\s*\n|\u2029/.test(run.replace(/\r\n?/g, "\n")) ||
        /^(?:[-•*·▪●] ?|\d{1,2}[.)] )\S/u.test(next)
      ? NEW_BLOCK
      : /^\p{Lu}\p{Ll}/u.test(next)
        ? NEW_LINE
        : WRAP;

/**
 * Text with its spacing and typographic marks made plain, in its own case. A
 * line break stays as one character, so a place here is the same place in
 * `plainQuoteText`.
 */
export const laidOutText = (text: string) =>
  text
    .normalize("NFKC")
    .replace(/\u00ad/g, "")
    .replace(/(\p{L})-\s*\n\s*(\p{L})/gu, "$1$2")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[‐-―−]/g, "-")
    .trim()
    .replace(/\s+/g, (run, at: number, whole: string) =>
      breakOf(run, whole.slice(at + run.length, at + run.length + 6)),
    );

/** Text with its spacing and typographic marks made plain, in its own case. */
export const plainQuoteText = (text: string) =>
  laidOutText(text).replace(/\s/g, " ");

/** Text as a quote is compared: case, spacing and typographic marks don't count. */
const comparable = (text: string) => plainQuoteText(text).toLowerCase();

/** Each place the quote stands in the text, whole words only. */
export function quotePlaces(
  quote: string,
  text: string,
): { start: number; end: number }[] {
  const wanted = comparable(quote);
  const within = comparable(text);
  const places: { start: number; end: number }[] = [];
  if ([...wanted].length < MIN_QUOTE) return places;
  const cuts = (a: string | undefined, b: string | undefined) =>
    a !== undefined && b !== undefined && WORD.test(a) && WORD.test(b);
  for (
    let start = within.indexOf(wanted);
    start !== -1;
    start = within.indexOf(wanted, start + 1)
  ) {
    const end = start + wanted.length;
    if (
      !cuts(within[start - 1], wanted[0]) &&
      !cuts(wanted.at(-1), within[end])
    )
      places.push({ start, end });
  }
  return places;
}

/** Whether the quote stands in the text, whole words only. */
export const quoteStands = (quote: string, text: string) =>
  quotePlaces(quote, text).length > 0;
