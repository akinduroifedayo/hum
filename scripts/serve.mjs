// Serves a built web app and passes /api to the running server, as one origin.
import http from "node:http"; import { readFile } from "node:fs/promises"; import { extname, join, normalize } from "node:path";
const [dir, port, api] = process.argv.slice(2);
const types = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".json": "application/json", ".woff2": "font/woff2", ".png": "image/png", ".webmanifest": "application/manifest+json" };
http.createServer(async (q, s) => {
  if (q.url.startsWith("/api")) {
    const up = http.request({ host: "127.0.0.1", port: Number(api), path: q.url, method: q.method, headers: q.headers }, (r) => { s.writeHead(r.statusCode, r.headers); r.pipe(s); });
    up.on("error", () => s.destroy()); s.on("close", () => up.destroy()); q.pipe(up); return;
  }
  const path = normalize(new URL(q.url, "http://x").pathname);
  const get = (f) => readFile(join(dir, f)).then((b) => { s.writeHead(200, { "content-type": types[extname(f)] ?? "application/octet-stream" }); s.end(b); });
  await get(path === "/" ? "index.html" : path).catch(() => get("index.html"));
}).listen(Number(port), "127.0.0.1");
