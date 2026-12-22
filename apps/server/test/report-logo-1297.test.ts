import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, it } from "node:test";
import { crc32, deflateSync } from "node:zlib";
import { createRecord, type Site, withActor } from "@hum/db";
import { nodeLabelFonts } from "@hum/labels/node-fonts";
import { type ReportPdfLogo, reportPdf } from "@hum/labels/report-pdf";
import { newReportChart } from "@hum/session";
import { getDocument, OPS } from "pdfjs-dist/legacy/build/pdf.mjs";
import {
  createOrganisationLogos,
  MAX_LOGO_BYTES,
  MAX_LOGO_SIDE,
} from "../src/organisation-logos.ts";
import { createReportExports } from "../src/report-exports.ts";
import {
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

const MM = 72 / 25.4;

let h: SyncHarness;
let directory = "";
before(async () => {
  directory = await mkdtemp(path.join(os.tmpdir(), "hum-logos-"));
  h = await startSyncHarness();
});
after(async () => {
  await h?.close();
  await rm(directory, { recursive: true, force: true });
});

function chunk(type: string, body: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(body.length);
  const named = Buffer.concat([Buffer.from(type, "latin1"), body]);
  const sum = Buffer.alloc(4);
  sum.writeUInt32BE(crc32(named));
  return Buffer.concat([length, named, sum]);
}

/** An RGB PNG of one colour; `over` replaces parts to break it. */
function png(
  width: number,
  height: number,
  over: {
    pixels?: Buffer;
    colour?: number;
    interlace?: number;
    extra?: Buffer[];
  } = {},
): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.writeUInt8(8, 8);
  header.writeUInt8(over.colour ?? 2, 9);
  header.writeUInt8(over.interlace ?? 0, 12);
  const row = Buffer.alloc(1 + width * 3, 0x60);
  row.writeUInt8(0, 0);
  const pixels =
    over.pixels ?? Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    ...(over.extra ?? []),
    chunk("IDAT", deflateSync(pixels)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const JPEG_START = Buffer.from([0xff, 0xd8]);
const JPEG_END = Buffer.from([0xff, 0xd9]);

function segment(marker: number, body: readonly number[]): Buffer {
  const head = Buffer.alloc(4);
  head.writeUInt16BE(0xff00 + marker, 0);
  head.writeUInt16BE(2 + body.length, 2);
  return Buffer.concat([head, Buffer.from(body)]);
}

/** How many Huffman codes there are of each length from 1 to 16 bits. */
const codes = (...counts: number[]) =>
  Array.from({ length: 16 }, (_, n) => counts[n] ?? 0);

/**
 * A whole baseline JPEG of one grey, in its parts. The first block steps down
 * from mid-grey (`10`, `011111`) and ends (`0`); every other block says no
 * change (`0`) and ends (`0`). Ones fill the last byte.
 */
function jpegParts(width: number, height: number, channels = 3) {
  const each = Array.from({ length: channels }, (_, n) => n + 1);
  const blocks = Math.ceil(width / 8) * Math.ceil(height / 8) * channels;
  const bits = 9 + 2 * (blocks - 1);
  const data = Buffer.alloc(Math.ceil(bits / 8));
  data.writeUInt8(0x9f, 0);
  data.writeUInt8(0xff >> (bits % 8), data.length - 1);
  return {
    quantisation: segment(0xdb, [0, ...Array.from({ length: 64 }, () => 8)]),
    frame: segment(0xc0, [
      8,
      height >> 8,
      height & 0xff,
      width >> 8,
      width & 0xff,
      channels,
      ...each.flatMap((id) => [id, 0x11, 0]),
    ]),
    huffman: Buffer.concat([
      segment(0xc4, [0x00, ...codes(1, 1), 0, 6]),
      segment(0xc4, [0x10, ...codes(1), 0]),
    ]),
    scan: segment(0xda, [channels, ...each.flatMap((id) => [id, 0]), 0, 63, 0]),
    data,
  };
}

const jpegOf = (...parts: Buffer[]) =>
  Buffer.concat([JPEG_START, ...parts, JPEG_END]);

function jpeg(width: number, height: number, channels = 3): Buffer {
  const parts = jpegParts(width, height, channels);
  const { quantisation, frame, huffman, scan, data } = parts;
  return jpegOf(quantisation, frame, huffman, scan, data);
}

interface Drawn {
  pixels: [number, number];
  left: number;
  bottom: number;
  width: number;
  height: number;
}

type Matrix = [number, number, number, number, number, number];
const START: Matrix = [1, 0, 0, 1, 0, 0];
const times = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

/**
 * The pictures on each page, all of which must decode, and the highest point
 * any first-page text reaches.
 */
async function drawnIn(file: Uint8Array) {
  const loading = getDocument({ data: new Uint8Array(file), verbosity: 0 });
  const pdf = await loading.promise;
  const pages: Drawn[][] = [];
  for (let n = 1; n <= pdf.numPages; n += 1) {
    const page = await pdf.getPage(n);
    const { fnArray, argsArray } = await page.getOperatorList();
    const pictures: Drawn[] = [];
    const kept: Matrix[] = [];
    let at = START;
    for (const [index, op] of fnArray.entries()) {
      const args = argsArray[index];
      if (op === OPS.save) kept.push(at);
      else if (op === OPS.restore) at = kept.pop() ?? START;
      else if (op === OPS.transform)
        at = times(at, Array.from(args as Iterable<number>) as Matrix);
      else if (op === OPS.paintImageXObject) {
        const id: string = args[0];
        const held = id.startsWith("g_") ? page.commonObjs : page.objs;
        const decoded = await new Promise((resolve) => held.get(id, resolve));
        assert.ok(decoded, "a picture in the PDF didn't decode");
        pictures.push({
          pixels: [args[1], args[2]],
          left: at[4],
          bottom: at[5],
          width: at[0],
          height: at[3],
        });
      }
    }
    pages.push(pictures);
  }
  const { items } = await (await pdf.getPage(1)).getTextContent();
  const texts = items.flatMap((item) =>
    "str" in item && item.str.trim() ? [item] : [],
  );
  const words = texts.map(({ str }) => str).join(" ");
  const top = Math.max(
    ...texts.map(({ transform }) => transform[5] + transform[3]),
  );
  await loading.destroy();
  return { pages, words, top };
}

const report = async (logo: ReportPdfLogo | null, rows = 1) =>
  drawnIn(
    await reportPdf({
      logo,
      organisation: "Example Foods Ltd ".repeat(12),
      title: "Weekly review",
      facts: ["Example Bottling 1"],
      blocks: [
        {
          kind: "table",
          columns: ["Work order"],
          rows: Array.from({ length: rows }, (_, n) => [`WO-${n}`]),
        },
      ],
      pageText: (page, pages) => `${page} / ${pages}`,
      fonts: await nodeLabelFonts(),
    }),
  );

const near = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 0.1, `${actual} is not ${expected}`);

it("fits a logo above the company name in its own shape, on the first page only", async () => {
  const shapes = [
    { format: "png", make: png, side: [1200, 100], fit: [60, 5] },
    { format: "png", make: png, side: [100, 1200], fit: [16 / 12, 16] },
    { format: "png", make: png, side: [40, 20], fit: [40 / MM, 20 / MM] },
    { format: "jpeg", make: jpeg, side: [600, 600], fit: [16, 16] },
  ] as const;
  for (const { format, make, side, fit } of shapes) {
    const bytes = make(side[0], side[1]);
    const { pages, words, top } = await report({ format, bytes }, 200);
    assert.ok(pages.length > 1);
    assert.deepEqual(
      pages.map((pictures) => pictures.length),
      pages.map((_, n) => (n === 0 ? 1 : 0)),
    );
    const [picture] = pages[0] ?? [];
    assert.ok(picture);
    assert.deepEqual(picture.pixels, [...side]);
    near(picture.width, fit[0] * MM);
    near(picture.height, fit[1] * MM);
    near(picture.left, 15 * MM);
    near(picture.bottom + picture.height, (297 - 15) * MM);
    assert.ok(top < picture.bottom, `text at ${top} over ${picture.bottom}`);
    assert.match(words, /Example Foods Ltd/);
  }
});

it("starts with the company name at the top margin when there is no logo", async () => {
  const { pages, words, top } = await report(null);
  assert.deepEqual(pages, [[]]);
  assert.match(words, /Example Foods Ltd/);
  near(top, (297 - 15) * MM);
});

it("embeds a logo whose bytes are a view into a larger buffer", async () => {
  for (const [format, file] of [
    ["png", png(40, 20)],
    ["jpeg", jpeg(40, 20)],
  ] as const) {
    const shared = Buffer.concat([Buffer.alloc(64, 0x11), file]);
    const { pages } = await report({ format, bytes: shared.subarray(64) });
    assert.deepEqual(pages[0]?.[0]?.pixels, [40, 20]);
  }
});

it("reads an organisation's own PNG or JPEG and drops a PNG's other chunks", async () => {
  const logoOf = createOrganisationLogos(directory);
  const [first, second, none] = [randomUUID(), randomUUID(), randomUUID()];
  const note = chunk("tEXt", Buffer.from("Comment\0Private remark"));
  await writeFile(
    path.join(directory, `${first}.png`),
    png(40, 20, { extra: [note] }),
  );
  await writeFile(path.join(directory, `${second}.jpg`), jpeg(30, 30));

  const plain = await logoOf(first);
  const photo = await logoOf(second);
  assert.ok(plain && photo);
  assert.equal(plain.format, "png");
  assert.deepEqual(Buffer.from(plain.bytes), png(40, 20));
  assert.equal(photo.format, "jpeg");
  assert.deepEqual(Buffer.from(photo.bytes), jpeg(30, 30));
  assert.equal(await logoOf(none), null);
});

it("treats a file it can't safely print as no logo, and logs it", async (t) => {
  const logged = t.mock.method(console, "error", () => {});
  const logoOf = createOrganisationLogos(directory);
  const whole = png(40, 20);
  const { quantisation, frame, huffman, scan, data } = jpegParts(40, 20);
  const bad: Record<string, Buffer> = {
    empty: Buffer.alloc(0),
    "another format": Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"),
    "too many bytes": Buffer.concat([whole, Buffer.alloc(MAX_LOGO_BYTES)]),
    "too wide": png(MAX_LOGO_SIDE + 1, 1),
    "no width": png(0, 20),
    "cut short": whole.subarray(0, whole.length - 20),
    "fewer pixels than it says": png(40, 20, { pixels: Buffer.alloc(10) }),
    "more pixels than it says": png(40, 20, {
      pixels: Buffer.alloc(5_000_000),
    }),
    interlaced: png(40, 20, { interlace: 1 }),
    "no palette": png(40, 20, { colour: 3, pixels: Buffer.alloc(41 * 20) }),
    "a JPEG too tall": jpeg(1, MAX_LOGO_SIDE + 1),
    "a CMYK JPEG": jpeg(40, 20, 4),
    "a JPEG cut short": jpeg(40, 20).subarray(0, -2),
    "a JPEG with only a frame header": jpegOf(frame),
    "a JPEG with no scan": jpegOf(quantisation, frame, huffman),
    "a JPEG with an empty scan": jpegOf(quantisation, frame, huffman, scan),
    "a JPEG with too little scan data": jpegOf(
      quantisation,
      frame,
      huffman,
      scan,
      data.subarray(0, 1),
    ),
    "a JPEG with no frame": jpegOf(quantisation, huffman, scan, data),
    "a JPEG with no Huffman tables": jpegOf(quantisation, frame, scan, data),
    "a JPEG with no quantisation table": jpegOf(frame, huffman, scan, data),
  };
  for (const [name, file] of Object.entries(bad)) {
    const id = randomUUID();
    const calls = logged.mock.callCount();
    await writeFile(path.join(directory, `${id}.png`), file);
    assert.equal(await logoOf(id), null, name);
    assert.equal(logged.mock.callCount(), calls + 1, name);
  }
});

it("refuses a logo folder that doesn't exist", () => {
  assert.throws(
    () => createOrganisationLogos(path.join(directory, "missing")),
    /not a directory/,
  );
});

/** A company with one site and one person who may read it. */
const company = (name: string) =>
  withActor(h.pool, "system:test", async (tx) => {
    const organisation = await createRecord(tx, "organisation", { name });
    const site = await createRecord<Site>(tx, "site", {
      organisation_id: organisation.id,
      name: `${name} plant`,
      code: "ONE",
      time_zone: "Europe/Berlin",
      currency: "EUR",
    });
    const person = await createRecord(tx, "person", {
      organisation_id: organisation.id,
      name: `${name} reader`,
    });
    await createRecord(tx, "site_member", {
      site_id: site.id,
      person_id: person.id,
      roles: ["Viewer"],
    });
    return {
      name,
      organisation: organisation.id,
      site: site.id,
      person: person.id,
    };
  });

it("puts only the site's own company logo in its PDFs, and none in a CSV", async (t) => {
  const mills = await company("Sample Mills");
  const dairy = await company("Sample Dairy");
  const { reportRuns } = services(h.appPool);
  const readLogo = createOrganisationLogos(directory);
  const askedFor: string[] = [];
  const exports = createReportExports({
    pool: h.appPool,
    fonts: nodeLabelFonts,
    logoOf: (organisationId) => {
      askedFor.push(organisationId);
      return readLogo(organisationId);
    },
  });
  async function fileFor(
    { person, site }: typeof mills,
    format: "pdf" | "summary_csv" = "pdf",
  ) {
    const run = randomUUID();
    const chart = newReportChart(randomUUID(), "backlog_count");
    const running = await reportRuns.start(person, site, run, {
      kind: "definition",
      name: "Weekly review",
      definition: { charts: [chart] },
    });
    assert.ok(!("error" in running), JSON.stringify(running));
    await reportRuns.idle();
    const id = randomUUID();
    const started = await exports.start(person, site, run, {
      id,
      format,
      handoff: "download",
      charts: [chart.id],
    });
    assert.ok(!("error" in started), JSON.stringify(started));
    await exports.idle();
    const file = await exports.file(person, site, run, id);
    assert.ok(!("error" in file), JSON.stringify(file));
    return file.body;
  }

  const millsLogo = path.join(directory, `${mills.organisation}.png`);
  await writeFile(millsLogo, png(40, 20));
  await writeFile(
    path.join(directory, `${dairy.organisation}.png`),
    png(30, 30),
  );
  for (const [who, pixels] of [
    [mills, [40, 20]],
    [dairy, [30, 30]],
  ] as const) {
    const { pages, words } = await drawnIn(await fileFor(who));
    const sizes = pages.flat().map((picture) => picture.pixels);
    assert.deepEqual(sizes, [pixels]);
    assert.ok(words.includes(who.name), words);
  }

  await rm(millsLogo);
  const { pages, words } = await drawnIn(await fileFor(mills));
  assert.deepEqual(pages.flat(), []);
  assert.ok(words.includes(mills.name), words);

  const logged = t.mock.method(console, "error", () => {});
  await writeFile(
    path.join(directory, `${mills.organisation}.jpg`),
    jpegOf(jpegParts(600, 600).frame),
  );
  const broken = await drawnIn(await fileFor(mills));
  assert.equal(logged.mock.callCount(), 1);
  assert.deepEqual(broken.pages.flat(), []);
  near(broken.top, (297 - 15) * MM);

  await fileFor(mills, "summary_csv");
  assert.deepEqual(askedFor, [
    mills.organisation,
    dairy.organisation,
    mills.organisation,
    mills.organisation,
  ]);
});
