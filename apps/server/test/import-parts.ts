import type { ImportField, ImportReport, ImportSelection } from "@hum/session";
import { TextReader, Uint8ArrayWriter, ZipWriter } from "@zip.js/zip.js";

export type Kind = "asset" | "location";
export type Choice = Partial<
  Pick<
    ImportSelection,
    "continues" | "continues_file" | "system" | "confirmed_id_column"
  >
>;
/** One table to import: a file, or a sheet of a workbook. */
export type Part = { name: string; kind: Kind; csv: string; choice: Choice };
export type Sent = {
  file_name: string;
  file: string;
  sources: ImportSelection[];
};
export type Way = "files" | "sheets" | "split sheets";

const FIELD: Readonly<Record<string, ImportField>> = {
  Name: "name",
  Title: "name",
  Parent: "parent",
  Under: "parent",
  Location: "location",
  Place: "location",
  Serial: "serial_number",
  Make: "make",
};
const columnsOf = (csv: string) =>
  (csv.split("\n")[0] ?? "").split(",").map((head) => FIELD[head] ?? null);
const base64 = (text: string) => Buffer.from(text).toString("base64");

export const asFiles = (parts: readonly Part[]): Sent[] =>
  parts.map(({ name, kind, csv, choice }) => ({
    file_name: `${name}.csv`,
    file: base64(csv),
    sources: [
      {
        sheet: null,
        header_row: 1,
        mappings: [{ kind, identify: 0, columns: columnsOf(csv) }],
        ...choice,
      },
    ],
  }));

/** One workbook with a sheet for each part, in this order. */
export async function asSheets(parts: readonly Part[]): Promise<Sent[]> {
  const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const office =
    "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const files: Record<string, string> = {
    "xl/workbook.xml": `<workbook xmlns="${main}" xmlns:r="${office}"><sheets>${parts
      .map(
        ({ name }, i) =>
          `<sheet name="${name}" sheetId="${i + 1}" r:id="r${i + 1}"/>`,
      )
      .join("")}</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${parts
      .map(
        (_, i) =>
          `<Relationship Id="r${i + 1}" Type="${office}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
      )
      .join("")}</Relationships>`,
  };
  for (const [i, { csv }] of parts.entries())
    files[`xl/worksheets/sheet${i + 1}.xml`] =
      `<worksheet xmlns="${main}"><sheetData>${csv
        .split("\n")
        .map(
          (line, r) =>
            `<row r="${r + 1}">${line
              .split(",")
              .map(
                (cell, c) =>
                  `<c r="${String.fromCharCode(65 + c)}${r + 1}" t="inlineStr"><is><t>${cell}</t></is></c>`,
              )
              .join("")}</row>`,
        )
        .join("")}</sheetData></worksheet>`;
  const zip = new ZipWriter(new Uint8ArrayWriter());
  for (const [name, xml] of Object.entries(files))
    await zip.add(name, new TextReader(xml));
  return [
    {
      file_name: "book.xlsx",
      file: Buffer.from(await zip.close()).toString("base64"),
      sources: parts.map(({ name, kind, csv, choice }) => ({
        sheet: name,
        header_row: 1,
        mappings: [{ kind, identify: 0, columns: columnsOf(csv) }],
        ...choice,
      })),
    },
  ];
}

/** One file for each source, with a column that says which kind each row is. */
export function asSplit(parts: readonly Part[]): Sent[] {
  const all = new Map<string, Part[]>();
  for (const p of parts)
    all.set(p.name.slice(0, 1), [...(all.get(p.name.slice(0, 1)) ?? []), p]);
  return [...all].map(([source, kinds]) => {
    const its = kinds.toSorted((a, b) => (a.kind > b.kind ? -1 : 1));
    // Each kind has its own columns, so a heading never says two things.
    const width = its.map(({ csv }) => columnsOf(csv).length);
    const at = its.map((_, i) =>
      width.slice(0, i).reduce((sum, w) => sum + w, 1),
    );
    const blank = (n: number) => Array.from({ length: n }, () => "");
    const total = width.reduce((sum, w) => sum + w, 1);
    const lines = its.flatMap(({ kind, csv }, i) =>
      csv
        .split("\n")
        .slice(1)
        .map((row) => [
          kind,
          ...blank((at[i] ?? 1) - 1),
          ...row.split(","),
          ...blank(total - (at[i] ?? 1) - (width[i] ?? 0)),
        ]),
    );
    return {
      file_name: `${source}-all.csv`,
      file: base64(
        [
          [
            "Type",
            ...its.flatMap(({ kind, csv }) =>
              (csv.split("\n")[0] ?? "").split(",").map((h) => `${kind} ${h}`),
            ),
          ],
          ...lines,
        ]
          .map((cells) => cells.join(","))
          .join("\n"),
      ),
      sources: [
        {
          sheet: null,
          header_row: 1,
          split: {
            column: 0,
            choices: its.map(({ kind }) => ({ value: kind, kind })),
          },
          mappings: its.map(({ kind, csv }, i) => ({
            kind,
            identify: at[i] ?? 1,
            columns: [
              ...blank(at[i] ?? 1).map(() => null),
              ...columnsOf(csv),
              ...blank(total - (at[i] ?? 1) - (width[i] ?? 0)).map(() => null),
            ],
          })),
          ...its[0]?.choice,
        },
      ],
    };
  });
}

/** What each file goes by, in each way of sending them. */
export const sentAs = (name: string, way: Way) =>
  way === "files"
    ? `${name}.csv`
    : way === "sheets"
      ? `book.xlsx › ${name}`
      : `${name.slice(0, 1)}-all.csv`;
/** The parts, each said to continue the file of an import with its own name. */
export const again = (
  { id }: Pick<ImportReport, "id">,
  parts: readonly Part[],
  way: Way = "files",
) =>
  parts.map((p) => ({
    ...p,
    choice: {
      ...p.choice,
      continues: id,
      continues_file: sentAs(p.name, way),
    },
  }));
/** The same parts the other way round. */
export const orders = <T>(parts: readonly T[]) => [
  [...parts],
  parts.toReversed(),
];

export function randomFrom(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
