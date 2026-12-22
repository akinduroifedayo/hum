import { statSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { crc32, inflateSync } from "node:zlib";

/** The largest logo file read, in bytes. */
export const MAX_LOGO_BYTES = 1024 * 1024;
/** The longest side of a logo, in pixels. */
export const MAX_LOGO_SIDE = 1200;

/** The PNG logo of the organisation with this ID, or null when it has none to print. */
export type OrganisationLogos = (
  organisationId: string,
) => Promise<Uint8Array | null>;

const PNG_START = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PNG_KEPT = new Set(["IHDR", "PLTE", "tRNS", "IDAT", "IEND"]);
const PNG_INDEXED = 3;
const PNG_LAST_FILTER = 4;
const PNG_COLOURS = new Map([
  [0, { channels: 1, depths: [1, 2, 4, 8, 16] }],
  [2, { channels: 3, depths: [8, 16] }],
  [PNG_INDEXED, { channels: 1, depths: [1, 2, 4, 8] }],
  [4, { channels: 2, depths: [8, 16] }],
  [6, { channels: 4, depths: [8, 16] }],
]);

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
  const row = 1 + Math.ceil((width * colour.channels * depth) / 8);
  const size = height * row;
  const pixels = inflateSync(Buffer.concat(packed), { maxOutputLength: size });
  if (pixels.length !== size) return false;
  for (let at = 0; at < size; at += row)
    if (pixels.readUInt8(at) > PNG_LAST_FILTER) return false;
  return true;
}

/** The file with only the chunks that draw it, or null unless it is a whole PNG within bounds. */
function pngLogo(file: Buffer): Uint8Array | null {
  if (!file.subarray(0, PNG_START.length).equals(PNG_START)) return null;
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
    if (crc32(file.subarray(at + 4, end - 4)) !== file.readUInt32BE(end - 4))
      return null;
    const body = file.subarray(at + 8, end - 4);
    header ??= body;
    if (PNG_KEPT.has(type)) kept.push(file.subarray(at, end));
    if (type === "PLTE") palette = body.length > 0 && body.length % 3 === 0;
    if (
      (type === "tRNS" || type === "IDAT") &&
      header[9] === PNG_INDEXED &&
      !palette
    )
      return null;
    if (type === "IDAT") packed.push(body);
    if (type === "IEND")
      return holdsWholePng(header, packed) ? Buffer.concat(kept) : null;
    at = end;
  }
  return null;
}

/**
 * Logos the server's operator keeps in `directory`, one PNG per organisation,
 * named by its ID: `<id>.png`. A file that can't be used is logged and counts
 * as no logo. Throws when `directory` isn't one.
 */
export function createOrganisationLogos(directory: string): OrganisationLogos {
  const root = path.resolve(directory);
  if (!statSync(root, { throwIfNoEntry: false })?.isDirectory())
    throw new Error(`not a directory: ${root}`);
  return async (organisationId) => {
    const file = path.join(root, `${organisationId}.png`);
    try {
      const info = await stat(file);
      const logo =
        info.isFile() && info.size <= MAX_LOGO_BYTES
          ? pngLogo(await readFile(file))
          : null;
      if (!logo)
        console.error(
          `organisation logo not used: ${file} must be a whole PNG (not interlaced), at most ${MAX_LOGO_SIDE} pixels a side and ${MAX_LOGO_BYTES} bytes`,
        );
      return logo;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT")
        console.error(`could not read organisation logo ${file}:`, err);
      return null;
    }
  };
}
