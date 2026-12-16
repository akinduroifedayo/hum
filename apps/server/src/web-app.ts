import { realpathSync, statSync } from "node:fs";
import { readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export interface WebAppFile {
  readonly body: Uint8Array;
  readonly contentType: string;
  readonly cacheControl: string;
}

export interface WebApp {
  asset(pathname: string): Promise<WebAppFile | null>;
  index(): Promise<WebAppFile>;
}

export class WebAppConfigError extends Error {
  constructor(message: string) {
    super(message);
    // i18n-ignore: Error subclass name
    this.name = "WebAppConfigError";
  }
}

// i18n-ignore: HTTP Content-Type header values
const HTML_CONTENT_TYPE = "text/html; charset=utf-8";
// i18n-ignore: HTTP Content-Type header values
const JS_CONTENT_TYPE = "text/javascript; charset=utf-8";
// i18n-ignore: HTTP Content-Type header values
const JSON_CONTENT_TYPE = "application/json; charset=utf-8";

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  // i18n-ignore: HTTP Content-Type header value
  ".css": "text/css; charset=utf-8",
  ".html": HTML_CONTENT_TYPE,
  ".ico": "image/x-icon",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": JS_CONTENT_TYPE,
  ".json": JSON_CONTENT_TYPE,
  ".map": JSON_CONTENT_TYPE,
  ".mjs": JS_CONTENT_TYPE,
  ".png": "image/png",
  ".svg": "image/svg+xml",
  // i18n-ignore: HTTP Content-Type header value
  ".txt": "text/plain; charset=utf-8",
  ".wasm": "application/wasm",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

const SPA_TOKEN_PREFIX = /^\/(?:q|r|invite|reset)\//;

export function contentTypeFor(pathname: string): string {
  const ext = path.extname(pathname).toLowerCase();
  return CONTENT_TYPES[ext] ?? "application/octet-stream";
}

export function cacheControlFor(pathname: string): string {
  if (pathname === "/" || pathname === "/index.html") return "no-cache";
  if (pathname.startsWith("/assets/"))
    // i18n-ignore: HTTP Cache-Control header value
    return "public, max-age=31536000, immutable";
  // i18n-ignore: HTTP Cache-Control header value
  return "public, max-age=3600";
}

export function isAssetPath(pathname: string): boolean {
  if (pathname === "/assets" || pathname.startsWith("/assets/")) return true;
  if (SPA_TOKEN_PREFIX.test(pathname)) return false;
  const lastSegment = pathname.slice(pathname.lastIndexOf("/") + 1);
  return /\.[a-z0-9]+$/i.test(lastSegment);
}

function isWithinRoot(root: string, candidate: string): boolean {
  const rel = path.relative(root, candidate);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

function decodeRelativeSegments(pathname: string): string[] | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes("\0") || decoded.includes("\\")) return null;
  const segments = decoded.split("/").filter((segment) => segment.length > 0);
  if (segments.length === 0) return null;
  for (const segment of segments) {
    if (segment === "." || segment === "..") return null;
  }
  return segments;
}

function hasIndexHtml(dir: string): boolean {
  try {
    return statSync(path.join(dir, "index.html")).isFile();
  } catch {
    return false;
  }
}

export function createDiskWebApp(rootDir: string): WebApp {
  const resolvedRoot = path.resolve(rootDir);
  if (!hasIndexHtml(resolvedRoot)) {
    throw new WebAppConfigError(
      `Built web app directory has no index.html: ${resolvedRoot}`,
    );
  }
  const realRoot = realpathSync(resolvedRoot);
  const indexFile = realpathSync(path.join(realRoot, "index.html"));
  if (!isWithinRoot(realRoot, indexFile)) {
    throw new WebAppConfigError(
      `Built web app index.html resolves outside ${realRoot}`,
    );
  }

  return {
    async asset(pathname: string): Promise<WebAppFile | null> {
      const segments = decodeRelativeSegments(pathname);
      if (!segments) return null;
      const candidate = path.resolve(realRoot, ...segments);
      if (!isWithinRoot(realRoot, candidate)) return null;
      let realCandidate: string;
      try {
        realCandidate = await realpath(candidate);
      } catch {
        return null;
      }
      if (!isWithinRoot(realRoot, realCandidate)) return null;
      let info: Awaited<ReturnType<typeof stat>>;
      try {
        info = await stat(realCandidate);
      } catch {
        return null;
      }
      if (!info.isFile()) return null;
      const body = await readFile(realCandidate);
      return {
        body: new Uint8Array(body.buffer, body.byteOffset, body.byteLength),
        contentType: contentTypeFor(realCandidate),
        cacheControl: cacheControlFor(`/${segments.join("/")}`),
      };
    },

    async index(): Promise<WebAppFile> {
      const body = await readFile(indexFile);
      return {
        body: new Uint8Array(body.buffer, body.byteOffset, body.byteLength),
        contentType: HTML_CONTENT_TYPE,
        cacheControl: "no-cache",
      };
    },
  };
}

export function defaultWebDir(): string {
  return fileURLToPath(new URL("../../web/dist", import.meta.url));
}

export function loadWebApp(
  env: Readonly<Record<string, string | undefined>> = process.env,
  fallbackDir: string = defaultWebDir(),
): { webApp: WebApp | undefined; dir: string | undefined } {
  const configured = env.HUM_WEB_DIR?.trim();
  if (configured) {
    const dir = path.resolve(configured);
    return { webApp: createDiskWebApp(dir), dir };
  }
  const dir = path.resolve(fallbackDir);
  if (!hasIndexHtml(dir)) return { webApp: undefined, dir: undefined };
  return { webApp: createDiskWebApp(dir), dir };
}
