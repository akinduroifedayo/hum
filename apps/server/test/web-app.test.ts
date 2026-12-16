import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createApp } from "../src/app.ts";
import {
  createDiskWebApp,
  loadWebApp,
  WebAppConfigError,
} from "../src/web-app.ts";

const okDb = async () => ({ version: "PostgreSQL 16.0" });

async function makeTempWebDir() {
  const base = await mkdtemp(path.join(os.tmpdir(), "hum-web-app-test-"));
  const webDir = path.join(base, "dist");
  await mkdir(path.join(webDir, "assets", "pdfjs-6.5.438"), {
    recursive: true,
  });
  await writeFile(
    path.join(webDir, "index.html"),
    '<!doctype html><html><body><div id="root"></div><script type="module" src="/assets/index-abc123.js"></script></body></html>',
  );
  await writeFile(
    path.join(webDir, "assets", "index-abc123.js"),
    'console.log("hum-web");',
  );
  await writeFile(
    path.join(webDir, "assets", "index-abc123.css"),
    "body { margin: 0; }",
  );
  await writeFile(
    path.join(webDir, "assets", "pdfjs-6.5.438", "jbig2.wasm"),
    new Uint8Array([0x00, 0x61, 0x73, 0x6d]),
  );
  await writeFile(
    path.join(webDir, "assets", "geist.woff2"),
    new Uint8Array([0x77, 0x4f, 0x46, 0x32]),
  );
  await writeFile(path.join(base, "secret.txt"), "do-not-serve");
  await symlink(
    path.join(base, "secret.txt"),
    path.join(webDir, "assets", "leak.txt"),
  );
  return {
    base,
    webDir,
    cleanup: () => rm(base, { recursive: true, force: true }),
  };
}

test("serves web entry page, built assets, and direct SPA routes on the same app as /api", async () => {
  const fixture = await makeTempWebDir();
  try {
    const app = createApp({
      checkDatabase: okDb,
      webApp: createDiskWebApp(fixture.webDir),
    });

    const home = await app.request("/");
    assert.equal(home.status, 200);
    assert.equal(home.headers.get("content-type"), "text/html; charset=utf-8");
    assert.equal(home.headers.get("cache-control"), "no-cache");
    assert.equal(home.headers.get("x-content-type-options"), "nosniff");
    const homeHtml = await home.text();
    assert.match(homeHtml, /\/assets\/index-abc123\.js/);

    const headHome = await app.request("/", { method: "HEAD" });
    assert.equal(headHome.status, 200);
    assert.equal(
      headHome.headers.get("content-type"),
      "text/html; charset=utf-8",
    );
    assert.equal(
      headHome.headers.get("content-length"),
      String(Buffer.byteLength(homeHtml)),
    );
    assert.equal(await headHome.text(), "");

    const js = await app.request("/assets/index-abc123.js");
    assert.equal(js.status, 200);
    assert.equal(
      js.headers.get("content-type"),
      "text/javascript; charset=utf-8",
    );
    assert.equal(
      js.headers.get("cache-control"),
      "public, max-age=31536000, immutable",
    );
    assert.equal(await js.text(), 'console.log("hum-web");');

    const css = await app.request("/assets/index-abc123.css");
    assert.equal(css.status, 200);
    assert.equal(css.headers.get("content-type"), "text/css; charset=utf-8");

    const wasm = await app.request("/assets/pdfjs-6.5.438/jbig2.wasm");
    assert.equal(wasm.status, 200);
    assert.equal(wasm.headers.get("content-type"), "application/wasm");
    assert.deepEqual(
      new Uint8Array(await wasm.arrayBuffer()),
      new Uint8Array([0x00, 0x61, 0x73, 0x6d]),
    );

    const font = await app.request("/assets/geist.woff2");
    assert.equal(font.status, 200);
    assert.equal(font.headers.get("content-type"), "font/woff2");

    for (const route of [
      "/q/aSampleLabelToken",
      "/r/sampleRequestToken",
      "/invite/sampleInviteToken",
      "/invite/malformed.token",
      "/reset/sampleResetToken",
      "/tokens",
    ]) {
      const res = await app.request(route);
      assert.equal(res.status, 200, `expected 200 for ${route}`);
      assert.equal(
        res.headers.get("content-type"),
        "text/html; charset=utf-8",
        `expected HTML for ${route}`,
      );
      assert.equal(await res.text(), homeHtml);
    }
  } finally {
    await fixture.cleanup();
  }
});

test("keeps /health and /api behavior and returns 404 for missing assets, non-GET, and traversal", async () => {
  const fixture = await makeTempWebDir();
  try {
    const app = createApp({
      checkDatabase: okDb,
      webApp: createDiskWebApp(fixture.webDir),
    });

    for (const pathName of ["/health", "/api/health"]) {
      const res = await app.request(pathName);
      assert.equal(res.status, 200);
      assert.match(res.headers.get("content-type") ?? "", /application\/json/);
      const body = (await res.json()) as { ok: boolean; service: string };
      assert.equal(body.ok, true);
      assert.equal(body.service, "hum-server");
    }

    for (const missing of [
      "/api",
      "/api/does-not-exist",
      "/assets/missing.js",
      "/assets/pdfjs-6.5.438/missing.wasm",
      "/favicon.ico",
      "/assets/leak.txt",
      "/assets/../../secret.txt",
      "/%2e%2e/secret.txt",
    ]) {
      const res = await app.request(missing);
      assert.equal(res.status, 404, `expected 404 for ${missing}`);
      const text = await res.text();
      assert.doesNotMatch(text, /do-not-serve/);
      assert.doesNotMatch(text, /<!doctype html>/i);
    }

    const postRoot = await app.request("/", { method: "POST" });
    assert.equal(postRoot.status, 404);
  } finally {
    await fixture.cleanup();
  }
});

test("loadWebApp honors HUM_WEB_DIR and fails fast when configured path lacks index.html", async () => {
  const fixture = await makeTempWebDir();
  try {
    const fromEnv = loadWebApp({ HUM_WEB_DIR: fixture.webDir }, "/nonexistent");
    assert.ok(fromEnv.webApp);
    assert.equal(fromEnv.dir, path.resolve(fixture.webDir));

    const fromFallback = loadWebApp({}, fixture.webDir);
    assert.ok(fromFallback.webApp);
    assert.equal(fromFallback.dir, path.resolve(fixture.webDir));

    const missingFallback = loadWebApp({}, path.join(fixture.base, "absent"));
    assert.equal(missingFallback.webApp, undefined);
    assert.equal(missingFallback.dir, undefined);

    assert.throws(
      () => loadWebApp({ HUM_WEB_DIR: path.join(fixture.base, "absent") }),
      WebAppConfigError,
    );
  } finally {
    await fixture.cleanup();
  }
});
