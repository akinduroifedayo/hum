import { createHash } from "node:crypto";
import fs from "node:fs";
import type { Hono } from "hono";

/**
 * The API reference for this Hum's own version (#1468, API rule 6), readable
 * without signing in. Both files are built from the code by
 * `scripts/api-docs.mjs` and hold nothing from the install, so they are served
 * as they are. The page runs no script and may load nothing.
 */
export function mountApiDocs(app: Hono) {
  for (const [path, name, type] of [
    // i18n-ignore: a content type
    ["/api/docs", "reference.html", "text/html; charset=utf-8"],
    // i18n-ignore: a content type
    ["/api/openapi.json", "openapi.json", "application/json; charset=utf-8"],
  ] as const) {
    let held: { body: string; etag: string } | undefined;
    app.get(path, (c) => {
      if (!held) {
        const body = fs.readFileSync(
          new URL(`../data/api/${name}`, import.meta.url),
          "utf8",
        );
        const digest = createHash("sha256").update(body).digest("base64url");
        held = { body, etag: `"${digest}"` };
      }
      c.header("ETag", held.etag);
      c.header("Cache-Control", "no-cache");
      if (c.req.header("if-none-match") === held.etag) return c.body(null, 304);
      c.header("Content-Type", type);
      c.header("X-Content-Type-Options", "nosniff");
      c.header("Referrer-Policy", "no-referrer");
      c.header(
        "Content-Security-Policy",
        "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      );
      return c.body(held.body);
    });
  }
}
