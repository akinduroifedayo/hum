// Serves one web bundle and passes /api to the shared API. node serve.mjs <dir> <port> <api port>
import { createServer, request } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
const [dir, port, api] = process.argv.slice(2);
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".wasm": "application/wasm", ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png" };
createServer((q, s) => {
  if (q.url.startsWith("/api")) {
    const headers = { ...q.headers, host: `127.0.0.1:${api}` };
    if (headers.origin) headers.origin = `http://127.0.0.1:${api}`;
    const up = request({ host: "127.0.0.1", port: api, path: q.url, method: q.method, headers }, (r) => { s.writeHead(r.statusCode, r.headers); r.pipe(s); });
    up.on("error", () => { s.statusCode = 502; s.end(); });
    s.on("close", () => up.destroy());
    q.pipe(up);
    return;
  }
  let file = join(dir, normalize(decodeURIComponent(q.url.split("?")[0])));
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(dir, "index.html");
  s.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream" });
  s.end(readFileSync(file));
}).listen(Number(port), "127.0.0.1");
