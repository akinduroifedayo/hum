import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import http from "node:http";
import { crc32 } from "node:zlib";
import { createRecord, withActor } from "@hum/db";
import {
  type ImportProposalSource,
  type ImportProposalsRequest,
  type ImportSelection,
  type ImportUpload,
  saidToSend,
} from "@hum/session";
import type { Pool } from "pg";
import {
  type AiConfig,
  createAiGateway,
  createAiService,
  parseAiConfig,
} from "../src/ai.ts";
import {
  type ImportAiUpload,
  type ImportSheetChoices,
  matchImportSources,
} from "../src/import-ai-sources.ts";
import { readSources } from "../src/import-sources.ts";
import { createImportsService } from "../src/imports.ts";
import { callHeaders, startSyncHarness } from "./sync-harness.ts";

const escaped = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;");

const columnName = (at: number): string =>
  (at >= 26 ? columnName(Math.floor(at / 26) - 1) : "") +
  String.fromCharCode(65 + (at % 26));

/** A ZIP that stores each part as it is. */
function stored(parts: [name: string, text: string][]): Buffer {
  const files: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of parts) {
    const body = Buffer.from(text);
    const path = Buffer.from(name);
    const facts = Buffer.alloc(26);
    facts.writeUInt16LE(20, 0);
    facts.writeUInt32LE(crc32(body), 10);
    facts.writeUInt32LE(body.length, 14);
    facts.writeUInt32LE(body.length, 18);
    facts.writeUInt16LE(path.length, 22);
    const place = Buffer.alloc(14);
    place.writeUInt32LE(offset, 10);
    const file = Buffer.concat([Buffer.from("PK\x03\x04"), facts, path, body]);
    directory.push(
      Buffer.from("PK\x01\x02"),
      Buffer.from([20, 0]),
      facts,
      place,
      path,
    );
    files.push(file);
    offset += file.length;
  }
  const listed = Buffer.concat(directory);
  const end = Buffer.alloc(18);
  end.writeUInt16LE(parts.length, 4);
  end.writeUInt16LE(parts.length, 6);
  end.writeUInt32LE(listed.length, 8);
  end.writeUInt32LE(offset, 12);
  return Buffer.concat([...files, listed, Buffer.from("PK\x05\x06"), end]);
}

/** An .xlsx with these sheets in order. An empty cell is left out of the file, as Excel does. */
export function workbook(
  file_name: string,
  sheets: [name: string, rows: string[][]][],
): ImportUpload {
  const head = '<?xml version="1.0" encoding="UTF-8"?>';
  const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const office =
    "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const packaged = "http://schemas.openxmlformats.org/package/2006";
  const types = "application/vnd.openxmlformats-officedocument.spreadsheetml";
  const numbered = sheets.map(([name, rows], at) => ({
    name,
    rows,
    n: at + 1,
  }));
  const bytes = stored([
    [
      "[Content_Types].xml",
      `${head}<Types xmlns="${packaged}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${types}.sheet.main+xml"/>${numbered.map(({ n }) => `<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="${types}.worksheet+xml"/>`).join("")}</Types>`,
    ],
    [
      "_rels/.rels",
      `${head}<Relationships xmlns="${packaged}/relationships"><Relationship Id="rId1" Type="${office}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    ],
    [
      "xl/workbook.xml",
      `${head}<workbook xmlns="${main}" xmlns:r="${office}"><sheets>${numbered.map(({ name, n }) => `<sheet name="${escaped(name)}" sheetId="${n}" r:id="rId${n}"/>`).join("")}</sheets></workbook>`,
    ],
    [
      "xl/_rels/workbook.xml.rels",
      `${head}<Relationships xmlns="${packaged}/relationships">${numbered.map(({ n }) => `<Relationship Id="rId${n}" Type="${office}/worksheet" Target="worksheets/sheet${n}.xml"/>`).join("")}</Relationships>`,
    ],
    ...numbered.map(({ rows, n }): [string, string] => [
      `xl/worksheets/sheet${n}.xml`,
      `${head}<worksheet xmlns="${main}"><sheetData>${rows
        .map(
          (cells, row) =>
            `<row r="${row + 1}">${cells
              .map((cell, at) =>
                cell === ""
                  ? ""
                  : `<c r="${columnName(at)}${row + 1}" t="inlineStr"><is><t xml:space="preserve">${escaped(cell)}</t></is></c>`,
              )
              .join("")}</row>`,
        )
        .join("")}</sheetData></worksheet>`,
    ]),
  ]);
  return { file_name, file: bytes.toString("base64") };
}

export const csv = (
  file_name: string,
  text: string | Buffer,
): ImportUpload => ({
  file_name,
  file: Buffer.from(text).toString("base64"),
});

/** The same numbered parts file and bin for the report and restore routes. */
export async function partFileAt(
  pool: Pool,
  actor: string,
  site: string,
  description = false,
) {
  const bin = await withActor(pool, actor, async (tx) => {
    const room = await createRecord(tx, "storeroom", {
      site_id: site,
      name: "Store",
    });
    return createRecord(tx, "storeroom_bin", {
      site_id: site,
      storeroom_id: room.id,
      name: "A",
    });
  });
  return (
    rows: string,
    continues?: string,
  ): [ImportUpload, ImportSelection] => [
    csv(
      "parts.csv",
      `ID,Name,Quantity,Cost${description ? ",Description" : ""}\n${rows}`,
    ),
    {
      sheet: null,
      header_row: 1,
      mappings: [
        {
          kind: "part",
          identify: 0,
          columns: description
            ? [null, "name", "quantity", "unit_cost", "description"]
            : [null, "name", "quantity", "unit_cost"],
          stock_unit: "each",
        },
      ],
      bins: [{ storeroom: "", bin: "", target: { id: bin.id } }],
      ...(continues && { continues, continues_file: "parts.csv" }),
    },
  ];
}

/** Reads an upload with Hum's reader, beside the person's choices for its sheets. */
export async function opened(
  upload: ImportUpload,
  ...choices: ImportSheetChoices[]
): Promise<ImportAiUpload & { upload: ImportUpload }> {
  const read = await readSources(upload);
  assert.ok("sources" in read, JSON.stringify(read));
  return { sources: read.sources, choices, upload };
}

/** What a client sends for a file: every sheet, with the choices for each in turn. */
export async function asked(
  upload: ImportUpload,
  ...choices: Partial<Omit<ImportProposalSource, "sheet">>[]
): Promise<ImportProposalsRequest["files"][number]> {
  const read = await readSources(upload);
  assert.ok("sources" in read, JSON.stringify(read));
  return {
    ...upload,
    sources: read.sources.map(({ sheet }, at) => ({
      sheet,
      header_row: 1,
      ...choices[at],
    })),
  };
}

/** No site's: what a request carries when its page was shown nothing. */
export const NO_DISCLOSURE = "0".repeat(64);

/** The disclosure an Admin's page is shown for the site now. */
export async function disclosureAt(
  pool: Pool,
  config: AiConfig,
  person: string,
  site: string,
): Promise<string> {
  const view = await createAiService({
    pool,
    config,
    fetch: async () => new Response(),
  }).view(person, site);
  return (
    ("import_disclosure" in view && view.import_disclosure) || NO_DISCLOSURE
  );
}

/** Hum with a loopback provider switched on, and a new site for each test. */
export async function startImportAi() {
  const requests: string[] = [];
  let answer: (res: http.ServerResponse) => void | Promise<void> = () => {};
  const server = http.createServer((req, res) => {
    if (req.url === "/check") {
      res.end();
      return;
    }
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
    });
    req.on("end", () => {
      requests.push(body);
      void answer(res);
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const config: AiConfig = parseAiConfig(
    {
      local_servers: [
        {
          id: "plant-model",
          label: "Plant model server",
          base_url: `http://127.0.0.1:${address.port}`,
          check_path: "/check",
          request_path: "/run",
          no_training: true,
        },
      ],
    },
    { HUM_AI_SECRET_KEY: randomBytes(32).toString("base64") },
  );
  const h = await startSyncHarness({ ai: { config, fetch } });
  const sam = await h.person("Sam Sample");
  const headers = h.bearer((await h.signIn(sam)).token);
  const ai = createAiService({ pool: h.appPool, config });
  const gateway = createAiGateway({ pool: h.appPool, config });

  /** What each site's page was first shown, as it keeps it while a person works. */
  const shown = new Map<string, string>();
  async function told(site: string): Promise<string> {
    const known = shown.get(site);
    if (known) return known;
    const now = await disclosureAt(h.appPool, config, sam, site);
    if (now !== NO_DISCLOSURE) shown.set(site, now);
    return now;
  }

  /** One call to the real routes, as Sam unless `who` says otherwise. */
  async function call(
    method: string,
    path: string,
    body?: unknown,
    who: Record<string, string> = headers,
    app: Pick<typeof h.app, "request"> = h.app,
  ) {
    const res = await app.request(`http://hum.test${path}`, {
      method,
      headers: callHeaders(who),
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    // biome-ignore lint/suspicious/noExplicitAny: answers vary by route
    return { status: res.status, body: text ? JSON.parse(text) : null } as any;
  }

  return {
    h,
    sam,
    headers,
    config,
    call,
    told,
    /** Asks the route for proposals about these files. */
    ask: async (
      site: string,
      files: ImportProposalsRequest["files"],
      id: string = randomUUID(),
      ...who: [Record<string, string>?, Pick<typeof h.app, "request">?]
    ) =>
      call(
        "POST",
        `/api/sites/${site}/imports/proposals`,
        {
          id,
          disclosure: await told(site),
          sends: saidToSend("import_matching"),
          files,
        },
        ...who,
      ),
    ai,
    gateway,
    imports: createImportsService({ pool: h.appPool }),
    /** Every request body the provider got since the last `newSite`. */
    requests,
    reply(body: unknown, status = 200, first?: () => Promise<unknown>) {
      answer = async (res) => {
        await first?.();
        res.writeHead(status, { "content-type": "application/json" });
        res.end(typeof body === "string" ? body : JSON.stringify(body));
      };
    },
    /** Leaves the provider's reply to `next`. */
    hold(next: typeof answer) {
      answer = next;
    },
    /** `matching: false` leaves import matching as every site starts: off. */
    async newSite({ matching = true } = {}): Promise<string> {
      requests.length = 0;
      const site = await h.createSite(
        `Plant ${randomUUID().slice(0, 8)}`,
        [sam],
        ["Admin"],
      );
      const on = await ai.setProvider(sam, site.id, true, {
        version: 0,
        mode: "local",
        profile_id: "plant-model",
      });
      assert.ok(!("error" in on), JSON.stringify(on));
      if (matching) await ai.setFeature(sam, site.id, "import_matching", true);
      await told(site.id);
      return site.id;
    },
    match: async (site: string, uploads: ImportAiUpload[]) =>
      matchImportSources(
        { pool: h.appPool, gateway },
        { person: sam, site, disclosure: await told(site), uploads },
      ),
    async close() {
      server.closeAllConnections();
      server.close();
      await h.close();
    },
  };
}
