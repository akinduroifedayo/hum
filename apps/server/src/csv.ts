const CSV_FORMULA = /^(?:[\t\r\n]|\s*[=+\-@])/;

/** One CSV cell: always quoted, and never read as a formula by a spreadsheet. */
export function csvCell(value: string | null): string {
  const text = value ?? "";
  const safe = CSV_FORMULA.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}
