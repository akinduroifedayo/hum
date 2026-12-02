export interface ParsedCsvRow {
  rowNumber: number; // 1-based physical line/record index (header is 1, first data row is 2)
  values: Record<string, string>;
}

export interface ParsedCsv {
  headers: string[];
  rows: ParsedCsvRow[];
}

/**
 * RFC-4180 compliant CSV parser: handles UTF-8 BOM, quoted fields,
 * embedded commas, escaped double quotes (""), embedded newlines, and CRLF/LF.
 */
export function parseCsv(input: string): ParsedCsv {
  const clean = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const records: Array<{ fields: string[]; startRowNumber: number }> = [];
  let fields: string[] = [];
  let current = '';
  let inQuotes = false;
  let logicalRecordIndex = 1;
  let recordStartIndex = 1;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      fields.push(current);
      current = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && clean[i + 1] === '\n') {
        i++;
      }
      fields.push(current);
      current = '';
      if (!(fields.length === 1 && fields[0].trim() === '')) {
        records.push({ fields, startRowNumber: recordStartIndex });
      }
      fields = [];
      logicalRecordIndex++;
      recordStartIndex = logicalRecordIndex;
    } else {
      current += ch;
    }
  }

  if (inQuotes) {
    throw new Error(`Unterminated quoted field starting at row ${recordStartIndex}`);
  }

  if (current.length > 0 || fields.length > 0) {
    fields.push(current);
    if (!(fields.length === 1 && fields[0].trim() === '')) {
      records.push({ fields, startRowNumber: recordStartIndex });
    }
  }

  if (records.length === 0) {
    return { headers: [], rows: [] };
  }

  const headers = records[0].fields.map((h) => h.trim());
  const rows: ParsedCsvRow[] = [];

  for (let r = 1; r < records.length; r++) {
    const rec = records[r];
    const values: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      values[headers[c]] = (rec.fields[c] ?? '').trim();
    }
    rows.push({ rowNumber: rec.startRowNumber, values });
  }

  return { headers, rows };
}

export function serializeCsv(headers: string[], rows: Array<Record<string, string>>): string {
  const escapeCell = (val: string): string => {
    if (val.includes(',') || val.includes('"') || val.includes('\n') || val.includes('\r')) {
      return `"${val.replace(/"/g, '""')}"`;
    }
    return val;
  };
  const lines = [headers.map(escapeCell).join(',')];
  for (const row of rows) {
    lines.push(headers.map((h) => escapeCell(row[h] ?? '')).join(','));
  }
  return lines.join('\n') + '\n';
}
