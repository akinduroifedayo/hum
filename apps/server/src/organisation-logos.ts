import { statSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { inflateSync } from "node:zlib";
import type { ReportPdfLogo } from "@hum/labels/report-pdf";

/** The largest logo file read, in bytes. */
export const MAX_LOGO_BYTES = 1024 * 1024;
/** The longest side of a logo, in pixels. */
export const MAX_LOGO_SIDE = 1200;

/** The logo of the organisation with this ID, or null when it has none to print. */
export type OrganisationLogos = (
  organisationId: string,
) => Promise<ReportPdfLogo | null>;

const ENDINGS = ["png", "jpg", "jpeg"];
const PNG_START = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PNG_KEPT = new Set(["IHDR", "PLTE", "tRNS", "IDAT", "IEND"]);
const PNG_INDEXED = 3;
const PNG_COLOURS = new Map([
  [0, { channels: 1, depths: [1, 2, 4, 8, 16] }],
  [2, { channels: 3, depths: [8, 16] }],
  [PNG_INDEXED, { channels: 1, depths: [1, 2, 4, 8] }],
  [4, { channels: 2, depths: [8, 16] }],
  [6, { channels: 4, depths: [8, 16] }],
]);
const JPEG_START = Buffer.from([0xff, 0xd8]);
const JPEG_END = Buffer.from([0xff, 0xd9]);
const JPEG_HUFFMAN = 0xffc4;
const JPEG_SCAN = 0xffda;
const JPEG_QUANTISATION = 0xffdb;

const fits = (width: number, height: number) =>
  Math.min(width, height) > 0 && Math.max(width, height) <= MAX_LOGO_SIDE;

function holdsWholePng(header: Buffer, packed: readonly Buffer[]): boolean {
  if (header.length !== 13) return false;
  const width = header.readUInt32BE(0);
  const height = header.readUInt32BE(4);
  const depth = header.readUInt8(8);
  const colour = PNG_COLOURS.get(header.readUInt8(9));
  const plain = header.subarray(10).every((method) => method === 0);
  if (!plain || !colour?.depths.includes(depth) || !fits(width, height))
    return false;
  const size = height * (1 + Math.ceil((width * colour.channels * depth) / 8));
  const pixels = inflateSync(Buffer.concat(packed), { maxOutputLength: size });
  return pixels.length === size;
}

function pngLogo(file: Buffer): ReportPdfLogo | null {
  const kept: Buffer[] = [PNG_START];
  const packed: Buffer[] = [];
  let header: Buffer | null = null;
  let palette = false;
  let at = PNG_START.length;
  while (at + 12 <= file.length) {
    const end = at + 12 + file.readUInt32BE(at);
    const type = file.toString("latin1", at + 4, at + 8);
    if (end > file.length || (type === "IHDR") !== (header === null))
      return null;
    const body = file.subarray(at + 8, end - 4);
    header ??= body;
    if (PNG_KEPT.has(type)) kept.push(file.subarray(at, end));
    if (type === "PLTE") palette = true;
    if (
      (type === "tRNS" || type === "IDAT") &&
      header[9] === PNG_INDEXED &&
      !palette
    )
      return null;
    if (type === "IDAT") packed.push(body);
    if (type === "IEND")
      return holdsWholePng(header, packed)
        ? { format: "png", bytes: Buffer.concat(kept) }
        : null;
    at = end;
  }
  return null;
}

interface JpegFrame {
  channels: number;
  /** The 8 × 8 blocks it takes to cover the picture once. */
  blocks: number;
}

function jpegFrame(body: Buffer): JpegFrame | null {
  if (body.length < 6 || body.readUInt8(0) !== 8) return null;
  const height = body.readUInt16BE(1);
  const width = body.readUInt16BE(3);
  const channels = body.readUInt8(5);
  return [1, 3].includes(channels) &&
    body.length === 6 + 3 * channels &&
    fits(width, height)
    ? { channels, blocks: Math.ceil(width / 8) * Math.ceil(height / 8) }
    : null;
}

/** Whether pixel data follows the scan header: every block takes at least one bit. */
function holdsJpegScan(
  file: Buffer,
  header: Buffer,
  data: number,
  { channels, blocks }: JpegFrame,
): boolean {
  const scanned = header[0] ?? 0;
  const starts = file[data] !== 0xff || file[data + 1] === 0;
  return (
    scanned > 0 &&
    scanned <= channels &&
    header.length === 4 + 2 * scanned &&
    starts &&
    (file.lastIndexOf(JPEG_END) - data) * 8 >= blocks
  );
}

function jpegLogo(file: Buffer): ReportPdfLogo | null {
  const seen = new Set<number>();
  let frame: JpegFrame | null = null;
  let at = JPEG_START.length;
  while (at + 4 <= file.length) {
    const marker = file.readUInt16BE(at);
    const end = at + 2 + file.readUInt16BE(at + 2);
    if (end < at + 4 || end > file.length) return null;
    const body = file.subarray(at + 4, end);
    if (marker === JPEG_SCAN) {
      const whole =
        frame !== null &&
        seen.has(JPEG_QUANTISATION) &&
        seen.has(JPEG_HUFFMAN) &&
        holdsJpegScan(file, body, end, frame);
      return whole ? { format: "jpeg", bytes: file } : null;
    }
    if (marker >= 0xffc0 && marker <= 0xffc2) {
      if (frame) return null;
      frame = jpegFrame(body);
      if (!frame) return null;
    } else if (marker !== JPEG_HUFFMAN && marker < JPEG_QUANTISATION)
      return null;
    seen.add(marker);
    at = end;
  }
  return null;
}

function logoIn(file: Buffer): ReportPdfLogo | null {
  if (file.subarray(0, PNG_START.length).equals(PNG_START))
    return pngLogo(file);
  if (file.subarray(0, JPEG_START.length).equals(JPEG_START))
    return jpegLogo(file);
  return null;
}

/**
 * Logos the server's operator keeps in `directory`, one file per organisation,
 * named by its ID: `<id>.png`, `<id>.jpg` or `<id>.jpeg`. A file that can't be
 * used is logged and counts as no logo. Throws when `directory` isn't one.
 */
export function createOrganisationLogos(directory: string): OrganisationLogos {
  const root = path.resolve(directory);
  if (!statSync(root, { throwIfNoEntry: false })?.isDirectory())
    throw new Error(`not a directory: ${root}`);
  return async (organisationId) => {
    for (const ending of ENDINGS) {
      const file = path.join(root, `${organisationId}.${ending}`);
      try {
        const info = await stat(file);
        const logo =
          info.isFile() && info.size <= MAX_LOGO_BYTES
            ? logoIn(await readFile(file))
            : null;
        if (!logo)
          console.error(
            `organisation logo not used: ${file} must be a whole PNG (not interlaced) or an RGB or greyscale JPEG, at most ${MAX_LOGO_SIDE} pixels a side and ${MAX_LOGO_BYTES} bytes`,
          );
        return logo;
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === "ENOENT") continue;
        console.error(`could not read organisation logo ${file}:`, err);
        return null;
      }
    }
    return null;
  };
}
