import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import type { ImportUpload } from "@hum/session";
import { proposeImportMatches } from "../src/import-ai.ts";
import type { ImportSourceMatches } from "../src/import-ai-sources.ts";
import { HEADINGS, readClosedBody, VALUES } from "./import-ai-closed-set.ts";
import {
  asked,
  csv,
  opened,
  startImportAi,
  workbook,
} from "./import-ai-harness.ts";

type Opened = Awaited<ReturnType<typeof opened>>;

const quoted = (cell: string) => `"${cell.replaceAll('"', '""')}"`;
const table = (...rows: string[][]) =>
  csv("a.csv", rows.map((row) => row.map(quoted).join()).join("\n"));

const columnsOf = (result: ImportSourceMatches) =>
  result.uploads.flatMap(({ sheets }) => sheets.flatMap((s) => s.columns));

const squashed = (text: string) =>
  text
    .replaceAll("#", "number")
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^\p{Alphabetic}\p{N}]/gu, "");

function seeded(seed: number) {
  let state = seed;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
  const upTo = (limit: number) => Math.floor(next() * limit);
  const pick = <T>(all: readonly T[]): T => {
    const picked = all[upTo(all.length)];
    assert.ok(picked !== undefined);
    return picked;
  };
  return { upTo, pick, chance: (share: number) => next() < share };
}

const procedures = [
  "Open main line weekly",
  "Verify name",
  "Hold open weekly",
  "Wear 2 gloves",
  "Isolate pump before work on line 3",
  "Lock valve 7 and tag it",
  "Never start motor without guard",
  "Do not open panel",
  "1. Stop tumbler.\n2. Check guard.",
  "Drain sump then close 2 valves",
  "Close status valve, number 4",
  "Replace filter",
  "Record reading daily",
  "Porter des gants",
  "Ventil schließen, 5 Minuten warten",
  "Cerrar la válvula",
  "必ず手袋を着用",
  "Наденьте перчатки",
  "أغلق الصمام",
  "वाल्व बंद करें",
];

const lookAlike: Record<string, string> = {
  a: "а",
  e: "е",
  o: "о",
  p: "р",
  c: "с",
};

const disguises: ((
  text: string,
  random: ReturnType<typeof seeded>,
) => string)[] = [
  (text) => text,
  (text) => text.toUpperCase(),
  (text) =>
    [...text]
      .map((c, at) => (at % 2 ? c.toUpperCase() : c.toLowerCase()))
      .join(""),
  (text) =>
    text
      .split(/\s+/)
      .map((word) => word.slice(0, 1).toUpperCase() + word.slice(1))
      .join(""),
  (text, { upTo }) => {
    const all = [...text];
    const from = upTo(all.length);
    return all.slice(from, from + 1 + upTo(9)).join("");
  },
  (text) => text.split(/\s+/)[0] ?? "",
  (text) => [...text].join("\u200b"),
  (text) => text.replace(/\s+/g, "\u200b"),
  (text) =>
    text.replace(/[!-~]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 65248)),
  (text) => text.replace(/[aeopc]/g, (c) => lookAlike[c] ?? c),
  (text) => text.replace(/[aeiou]/g, "$&\u0301"),
  (text) => text.replace(/\s+/g, "\n"),
  (text) => text.replace(/\s+/g, "_"),
  (text) => text.replace(/\s+/g, "-"),
  (text) => text.replace(/\s+/g, "\u00a0"),
  (text) => `1) ${text}`,
  (text) => `• ${text}\n• ${text}`,
  (text) => `[ ] ${text}`,
  (text) => `Status: ${text}`,
  (text) => `${text} (name)`,
];

const safeCells = ["Open", "PMP-204", "2026-09-29", "12.5", "Low", "", "hrs"];
const safeHeadings = [
  "ID",
  "Status",
  "Name",
  "Priority",
  "Unit",
  "Due date",
  "Serial Number",
  "Quantity",
  "Description",
  "Asset Type",
  "Area",
];

describe("only reviewed words and shapes leave Hum for an import (#1486)", () => {
  let t: Awaited<ReturnType<typeof startImportAi>>;
  let site: string;

  before(async () => {
    t = await startImportAi();
  });
  after(() => t.close());
  beforeEach(async () => {
    site = await t.newSite();
    t.reply({ proposals: [] });
  });

  async function received(...uploads: Opened[]) {
    t.requests.length = 0;
    const result = await t.match(site, uploads);
    assert.ok("outcome" in result, JSON.stringify(result));
    const direct = t.requests.splice(0);
    assert.ok(direct.length <= 1);
    // The person's route sends the same bytes, or none for a file it refuses.
    const answer = await t.ask(
      site,
      await Promise.all(uploads.map(({ upload }) => asked(upload))),
    );
    if (answer.status === 200) assert.deepEqual(t.requests, direct);
    else assert.deepEqual([answer.status, t.requests], [422, []]);
    const body = direct[0];
    return { result, body, sent: body ? readClosedBody(body) : [] };
  }

  const rowsReceived = async (...rows: string[][]) =>
    received(await opened(table(...rows), { header_row: 1 }));

  it("sends none of the four kinds of text that used to get out", async () => {
    const { result, sent } = await rowsReceived(
      ["Open main line weekly", "Verify name", "Status", "ID", "Barcode"],
      ["Zorbel", "Zorbel", "Hold open weekly", "Carry 2 gloves", "LX-1-B"],
      ["Zorbel", "Zorbel", "Open", "PMP-204", "4006381333931"],
      ["Zorbel", "Zorbel", "Call vendor on Friday", "", "LOCKER-9"],
    );
    assert.deepEqual(sent, [
      {
        sheet: "f1s1",
        id: "f1s1c3",
        header: "status",
        values: ["[masked]", "open"],
      },
      {
        sheet: "f1s1",
        id: "f1s1c4",
        header: "id",
        samples: ["[masked]", "A-#", ""],
      },
      {
        sheet: "f1s1",
        id: "f1s1c5",
        header: "barcode",
        samples: ["A-#-A", "#############", "A-#"],
      },
    ]);
    assert.deepEqual(
      columnsOf(result).map(({ manual, heading_masked }) => [
        manual,
        heading_masked,
      ]),
      [
        ["unreadable", true],
        ["unreadable", true],
        [null, false],
        [null, false],
        [null, false],
      ],
    );
  });

  it("keeps a column from the AI when one cell starts with a safety instruction", async () => {
    const { result, sent } = await rowsReceived(
      ["ID", "Name", "Status", "Title"],
      ["Wear 2 gloves", "Coil pump", "Open", "Replace filter"],
      ["PMP-204", "Never run dry", "Do not use", "Zorbel"],
    );
    assert.deepEqual(sent, [{ sheet: "f1s1", id: "f1s1c4", header: "title" }]);
    assert.deepEqual(
      columnsOf(result).map(({ manual }) => manual),
      ["procedure", "procedure", "procedure", null],
    );
  });

  it("sends every reviewed heading and value whole, and nothing for the rest", async () => {
    const headings = [...HEADINGS];
    const seen = new Set<string>();
    for (let at = 0; at < headings.length; at += 150) {
      const group = headings.slice(at, at + 150);
      const { sent } = await rowsReceived(
        group,
        group.map(() => "Zorbel"),
      );
      for (const { header } of sent) seen.add(header);
    }
    assert.deepEqual([...seen], headings);

    const values = [...VALUES];
    const got: string[] = [];
    for (let at = 0; at < values.length; at += 50) {
      const { sent } = await rowsReceived(
        ["Status"],
        ...values.slice(at, at + 50).map((value) => [value.toUpperCase()]),
      );
      got.push(...(sent[0]?.values ?? []));
    }
    assert.deepEqual(got, values);
  });

  it("sends no heading or value that also reads as an instruction", async () => {
    const orders = `Open|Close|Stop|Start|Test|Check|Clean|Inspect|Repair
      |Service|Drain|Vent|Lock|Tag|Isolate|Contact|Report|Record|Update|Order
      |Schedule|Install|Remove|Replace|Verify|Hold|Update frequency|Release
      |Record reading|Verify name|Close status|Check number|Order parts`
      .split("|")
      .map((order) => order.trim());
    const { sent } = await rowsReceived(
      orders,
      orders.map(() => "Zorbel"),
    );
    assert.deepEqual(sent, []);
    const allowed = ["Open"];
    for (const order of orders.filter((order) => !allowed.includes(order))) {
      const { sent } = await rowsReceived(["Status"], [order]);
      assert.deepEqual(sent[0]?.values, ["[masked]"], order);
    }
  });

  it("gets the same bytes for any other unlisted text in the same place", async () => {
    const swaps: [heading: string, ...texts: string[]][] = [
      [
        "Status",
        "Hold open weekly",
        "Zorbel",
        "Close 14 valves, then open the main line",
        "手袋",
        "-",
        "Verify",
        "🔒",
      ],
      [
        "ID",
        "Carry 2 gloves",
        "Quench 17 small mittens 3 times",
        "Zorbel",
        "Close valve",
        "+1 202-555-0104",
        "vexa@example.invalid",
        "7 手袋",
      ],
      ["ID", "PMP-204", "Gloves-2", "ISOLATEPUMP-90125", "q-1"],
      ["Due date", "May 5, 2026", "September 15, 2026"],
      ["Name", "Close main valve", "Zorbel", ""],
      ["Description", "Open the breaker", "Quellix, 14 times"],
    ];
    for (const [heading, ...texts] of swaps) {
      const bodies = new Map<string | undefined, string>();
      for (const text of texts) {
        const { body } = await rowsReceived(
          [heading, "Priority"],
          [text, "Low"],
          ["", "High"],
        );
        assert.ok(body?.includes(heading.toLowerCase()), text);
        bodies.set(body, text);
      }
      assert.equal(bodies.size, 1, [...bodies.values()].join(" / "));
    }
    const headings = ["Open main line weekly", "Zorbel", "手袋", "Name Vexa"];
    const bodies = new Set<string | undefined>();
    for (const heading of headings)
      bodies.add((await rowsReceived([heading, "ID"], ["x", "A1"])).body);
    assert.equal(bodies.size, 1);
  });

  it("shows no word, piece of a word or word length of a cell or heading", async () => {
    const text = "Brindow quellix 23 glintkiln-tumbler";
    const { body = "" } = await rowsReceived(
      [...safeHeadings, text],
      [...safeHeadings, text].map(() => text),
      [...safeHeadings, text].map(() => "Glintkiln-4417-Quellix"),
    );
    const columns = JSON.stringify(readClosedBody(body)).toLowerCase();
    for (const word of ["brindow", "quellix", "glintkiln", "tumbler"])
      for (let at = 0; at + 4 <= word.length; at++) {
        const piece = word.slice(at, at + 4);
        assert.ok(!columns.includes(piece), piece);
      }
    assert.doesNotMatch(columns, /23|4417|aa|##/);
  });

  it("lets no kind or field through that Hum doesn't have, whoever names it", async () => {
    const { gateway } = t;
    const ask = async (vocabulary: Record<string, string[]>) =>
      proposeImportMatches(
        { pool: t.h.appPool, gateway },
        {
          person: t.sam,
          site,
          disclosure: await t.told(site),
          files: [
            {
              sources: [
                {
                  headers: ["Name"],
                  header_row: 1,
                  rows: [{ row: 2, cells: ["Zorbel"] }],
                },
              ],
            },
          ],
          vocabulary,
        },
      );
    await ask({
      asset: ["name", "Vexa's tumbler", "open_main_line", "name.steps"],
      "Vexa Quillbeam": ["name"],
      constructor: ["name"],
    });
    const { kinds, fields } = JSON.parse(t.requests[0] ?? "").data;
    assert.deepEqual([kinds, fields], [["asset"], ["asset.name"]]);
    t.requests.length = 0;
    assert.deepEqual(await ask({ Glintkiln: ["name"] }), {
      outcome: "by_hand",
      why: "nothing_to_send",
    });
    assert.deepEqual(t.requests, []);
  });

  it("holds for generated procedure text, wherever it sits and however it is written", async () => {
    const seed = 1486;
    const random = seeded(seed);
    const { pick, upTo, chance } = random;
    const disguised = () => pick(disguises)(pick(procedures), random);
    const words = () => disguised().split(/\s+/);
    const heading = () => (chance(0.75) ? pick(safeHeadings) : disguised());
    const cell = () => (chance(0.5) ? pick(safeCells) : disguised());
    const row = (width: number) => Array.from({ length: width }, cell);

    const layouts: Record<string, () => string[][]> = {
      mixed: () => {
        const headings = Array.from({ length: 1 + upTo(6) }, heading);
        return [
          headings,
          ...Array.from({ length: 1 + upTo(4) }, () => row(headings.length)),
        ];
      },
      splitAcrossARow: () => {
        const parts = words();
        return [parts.map(() => pick(safeHeadings)), parts];
      },
      splitDownAColumn: () => [
        [pick(safeHeadings), "Name"],
        ...words().map((word) => [word, "x"]),
      ],
      procedureRowAsHeadings: () => [
        [disguised(), disguised(), "Name"],
        row(3),
        row(3),
      ],
      splitProcedureAsHeadings: () => {
        const parts = words();
        return [parts, row(parts.length)];
      },
      blankAndRepeatedHeadings: () => {
        const same = pick(safeHeadings);
        return [
          [same, "", same, "  "],
          ...Array.from({ length: 3 }, () => [
            pick(safeCells),
            disguised(),
            disguised(),
            disguised(),
          ]),
        ];
      },
      cellsPastTheLastHeading: () => [
        ["ID", "Status"],
        [...row(2), disguised(), disguised()],
        row(2),
      ],
    };

    const inName = () =>
      [...disguised().replace(/[\p{C}"<>&[\]:*?/\\']/gu, " ")]
        .slice(0, 28)
        .join("")
        .trim() || "x";
    const filled = (rows: string[][]) => {
      const width = Math.max(...rows.map(({ length }) => length));
      return rows.map((cells) => [
        ...cells,
        ...Array(width - cells.length).fill(""),
      ]);
    };

    let sentColumns = 0;
    let silent = 0;
    for (let round = 0; round < 300; round++) {
      const sheets = Array.from({ length: chance(0.12) ? 2 : 1 }, () =>
        pick(Object.values(layouts))(),
      );
      const upload: ImportUpload =
        sheets.length === 2 || chance(0.05)
          ? workbook(
              `${inName()}.xlsx`,
              sheets.map((rows, at) => [`${at} ${inName()}`, rows]),
            )
          : {
              ...table(...filled(sheets[0] ?? [])),
              file_name: `${inName()}.csv`,
            };
      const file = await opened(
        upload,
        ...sheets.map(() => ({ header_row: 1 })),
      );
      const { body, sent, result } = await received(file);
      const where = `seed ${seed}, round ${round}: ${JSON.stringify(sheets)}`;
      if (!body) {
        silent++;
        continue;
      }
      sentColumns += sent.length;
      const source = new Map(
        columnsOf(result).map(({ id, heading }) => [id, heading]),
      );
      for (const { id, sheet, header, values = [] } of sent) {
        assert.equal(squashed(source.get(id) ?? ""), squashed(header), where);
        const place = Number(id.slice(id.indexOf("c") + 1)) - 1;
        const cells = (sheets[Number(sheet.slice(3)) - 1] ?? [])
          .slice(1)
          .map((cells) => squashed(cells[place] ?? ""));
        for (const value of values)
          assert.ok(
            value === "[masked]" || cells.includes(squashed(value)),
            `${value} is no whole cell, ${where}`,
          );
      }
    }
    // The run means something only while many columns do go out.
    assert.ok(sentColumns > 300, `${sentColumns} columns sent`);
    assert.ok(silent > 0 && silent < 150, `${silent} files sent nothing`);
  });
});
