#!/usr/bin/env node
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const listen = Number(arg("listen"));
const metro = Number(arg("metro"));
const out = arg("out");
if (!listen || !metro || !out) {
  console.error(
    "usage: metro-release-proxy.mjs --listen <port> --metro <port> --out <dir>",
  );
  process.exit(2);
}
fs.mkdirSync(out, { recursive: true });

http
  .createServer((req, res) => {
    const bundle = /\.bundle\?/.test(req.url ?? "");
    const url = bundle
      ? req.url
          .replace("dev=true", "dev=false")
          .replace("lazy=true", "lazy=false")
      : req.url;
    const upstream = http.request(
      {
        host: "127.0.0.1",
        port: metro,
        path: url,
        method: req.method,
        headers: {
          ...req.headers,
          host: `localhost:${metro}`,
          ...(bundle
            ? {
                accept: "application/javascript",
                "accept-encoding": "identity",
              }
            : {}),
        },
      },
      (answer) => {
        const chunks = [];
        answer.on("data", (c) => chunks.push(c));
        answer.on("end", () => {
          const body = Buffer.concat(chunks);
          const headers = { ...answer.headers };
          delete headers["transfer-encoding"];
          headers["content-length"] = String(body.length);
          res.writeHead(answer.statusCode ?? 502, headers);
          res.end(body);
          if (bundle && answer.statusCode === 200) {
            const sha = createHash("sha256").update(body).digest("hex");
            fs.writeFileSync(path.join(out, `${sha}.bundle`), body);
            console.log(`${new Date().toISOString()} ${sha} ${url}`);
          }
        });
      },
    );
    upstream.on("error", (err) => {
      res.writeHead(502);
      res.end(String(err));
    });
    req.pipe(upstream);
  })
  .listen(listen, "127.0.0.1", () =>
    console.log(`release proxy on 127.0.0.1:${listen} -> Metro ${metro}`),
  );
