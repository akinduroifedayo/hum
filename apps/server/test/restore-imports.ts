import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRecord, withActor } from "@hum/db";
import {
  DEFAULT_CLOSE_OUT_RULES,
  DEFAULT_PICK_LISTS,
  parseImportBatches,
  parseImportPreview,
  parseImportReport,
  parseImportUndo,
} from "@hum/session";
import type { Pool } from "pg";
import { createApp } from "../src/app.ts";
import { takingSuggestions } from "./import-answers.ts";
import { type HarnessAi, PASSWORD, services } from "./sync-harness.ts";

const email = "ada@example.test";
export async function startImports(pool: Pool) {
  const first = await services(pool).auth.setup({
    organisation: { name: "Mill", units: "metric" },
    admin: { name: "Ada West", email, password: PASSWORD },
    site: {
      name: "West Mill",
      code: "WEST",
      time_zone: "Europe/Berlin",
      currency: "EUR",
    },
    client: "phone",
    device_id: randomUUID(),
  });
  assert.ok(first.ok);
  const admin = first.view.person.id;
  const site = (await pool.query("SELECT id FROM site")).rows[0].id as string;
  await withActor(pool, admin, (tx) =>
    createRecord(tx, "site_closeout_setting", {
      site_id: site,
      rules: JSON.stringify(DEFAULT_CLOSE_OUT_RULES),
      lists: JSON.stringify(DEFAULT_PICK_LISTS),
    }),
  );
  return { admin, site };
}

export async function importsAt(
  pool: Pool,
  site: string,
  password = PASSWORD,
  device = randomUUID(),
  now?: () => number,
  ai?: HarnessAi,
) {
  const api = services(pool, undefined, undefined, now, ai);
  const app = createApp({
    checkDatabase: async () => ({ version: "test" }),
    services: api,
  });
  const login = await api.auth.signIn({
    email,
    password,
    client: "phone",
    device_id: device,
  });
  assert.ok(login.ok);
  const { token } = login;
  const root = `/api/sites/${site}/imports`;
  async function request(path: string, body?: object) {
    const res = await app.request(`http://hum.test${path}`, {
      method: body ? "POST" : "GET",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      ...(body && { body: JSON.stringify(body) }),
    });
    const data: unknown = await res.json();
    return { status: res.status, body: data };
  }
  async function call(path: string, body?: object, status = 200) {
    const { status: actual, body: data } = await request(path, body);
    assert.equal(actual, status, path);
    return data;
  }
  const answers = takingSuggestions((body) => request(`${root}/preview`, body));
  const preview = async (body: Record<string, unknown>) => {
    const seen = await answers.preview(body);
    assert.equal(seen.status, 200, JSON.stringify(seen.body));
    return parseImportPreview(seen.body);
  };
  /** Imports one file, or a set of them, as its preview says. */
  async function send(body: Record<string, unknown>, extra: object = {}) {
    const { digest } = await preview(body);
    return parseImportReport(
      await call(
        root,
        { ...answers.sent(body), id: randomUUID(), digest, ...extra },
        201,
      ),
    );
  }
  async function stageAttachment(name: string, text: string) {
    const id = randomUUID();
    const response = await app.request(
      `http://hum.test${root}/attachments/${id}`,
      {
        method: "PUT",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/octet-stream",
          "x-file-name": encodeURIComponent(name),
        },
        body: Buffer.from(text),
      },
    );
    assert.equal(response.status, 201, await response.text());
    return { id, files: 1 };
  }
  async function run(csv: string, kind: "location" | "asset" = "location") {
    const file = {
      file_name: `${kind}s.csv`,
      file: Buffer.from(csv).toString("base64"),
      mapping: {
        kind,
        columns:
          kind === "asset"
            ? [null, "name", "location", "parent"]
            : [null, "name"],
        identify: 0,
      },
    };
    return send(file);
  }
  const look = async (id: string) =>
    parseImportUndo(await call(`${root}/${id}/undo`));
  const post = (id: string, digest: string, status = 200) =>
    call(`${root}/${id}/undo`, { digest }, status);
  async function ready(id: string) {
    const plan = await look(id);
    assert.equal(plan.state, "ready");
    return plan.digest;
  }
  return {
    app,
    api,
    run,
    preview,
    send,
    stageAttachment,
    async open(path: string) {
      const response = await app.request(path, {
        headers: { authorization: `Bearer ${token}` },
      });
      assert.equal(response.status, 200, path);
      return Buffer.from(await response.arrayBuffer());
    },
    look,
    post,
    ready,
    call,
    list: async () => parseImportBatches(await call(root)),
    report: async (id: string) =>
      parseImportReport(await call(`${root}/${id}`)),
    undo: async (id: string) =>
      parseImportReport(await post(id, await ready(id))),
  };
}
