// Serves a web build and passes /api to a running Hum, as `vite preview` does.
//   node preview.mjs <build> <port> <Hum's port>
// Vite allows one preview for each checkout at a time; this run needs two.
import { existsSync, readFileSync } from "node:fs";
import http from "node:http";
import { extname, join, normalize } from "node:path";

const [build, port, hum] = process.argv.slice(2);
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
http.createServer((req, res) => {
  const { pathname } = new URL(req.url, "http://x");
  if (/^\/(api|health)/.test(pathname)) {
    const up = http.request({ host: "127.0.0.1", port: hum, path: req.url, method: req.method, headers: req.headers }, (answer) => {
      res.writeHead(answer.statusCode, answer.headers);
      answer.pipe(res);
    });
    up.on("error", () => res.writeHead(502).end());
    return req.pipe(up);
  }
  const wanted = join(build, normalize(pathname));
  const file = extname(wanted) && existsSync(wanted) ? wanted : join(build, "index.html");
  res.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream" }).end(readFileSync(file));
}).listen(Number(port), "localhost");
