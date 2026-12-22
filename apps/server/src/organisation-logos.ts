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

function jpegLogo(file: Buffer): ReportPdfLogo | null {
  let at = JPEG_START.length;
  while (at + 10 <= file.length) {
    const marker = file.readUInt16BE(at);
    if (marker >= 0xffc0 && marker <= 0xffc2) {
      const height = file.readUInt16BE(at + 5);
      const width = file.readUInt16BE(at + 7);
      const whole =
        file.readUInt8(at + 4) === 8 &&
        [1, 3].includes(file.readUInt8(at + 9)) &&
        fits(width, height) &&
        file.lastIndexOf(JPEG_END) > at;
      return whole ? { format: "jpeg", bytes: file } : null;
    }
    if (marker !== 0xffc4 && marker < 0xffdb) return null;
    at += 2 + file.readUInt16BE(at + 2);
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
