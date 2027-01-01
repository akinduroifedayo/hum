const FORMULA = /^(?:[\t\r\n]|\s*[=+\-@])/;

/** Always quoted, and never read as a formula by a spreadsheet, as the server's `csvCell`. */
const cell = (text: string): string =>
  exactCell(FORMULA.test(text) ? `'${text}` : text);
const exactCell = (text: string): string => `"${text.replace(/"/g, '""')}"`;

/** `exact` cells are written as they are, for a file that goes back to Hum. */
export const csvText = (
  rows: readonly (readonly string[])[],
  exact?: (row: number, column: number) => boolean,
): string =>
  `\uFEFF${rows
    .map(
      (row, r) =>
        `${row
          .map((text, c) => (exact?.(r, c) ? exactCell(text) : cell(text)))
          .join(",")}\r\n`,
    )
    .join("")}`;
