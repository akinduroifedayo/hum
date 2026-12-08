import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEFAULT_SITE_REQUESTS, type RequestCode } from "@hum/session";
import { createRequestLinksApi } from "../src/request-links-api.ts";
import {
  codeCounts,
  draftChanges,
  draftOf,
  isDirty,
  keepSignIn,
  sortedCodes,
  withCode,
} from "../src/request-links-model.ts";

const saved = DEFAULT_SITE_REQUESTS;

const code = (n: number, paused = false): RequestCode => ({
  kind: n % 2 ? "asset" : "location",
  id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  name: `Filler ${n}`,
  code: `AST-${String(n).padStart(4, "0")}`,
  paused,
});

describe("request links settings", () => {
  it("starts clean from what Hum holds", () => {
    assert.equal(isDirty(draftOf(saved), saved), false);
    assert.deepEqual(draftChanges(draftOf(saved), saved), {
      ok: true,
      changes: {},
    });
  });

  it("sends only what changed", () => {
    const draft = {
      ...draftOf(saved),
      request_sign_in_required: true,
      request_photo_limit: " 3 ",
    };
    assert.equal(isDirty(draft, saved), true);
    assert.deepEqual(draftChanges(draft, saved), {
      ok: true,
      changes: { request_sign_in_required: true, request_photo_limit: 3 },
    });
  });

  it("is clean after keeping sign-in when only the switch changed", () => {
    const withSignIn = { ...saved, request_sign_in_required: true };
    const draft = { ...draftOf(withSignIn), request_sign_in_required: false };

    assert.equal(isDirty(draft, withSignIn), true);
    const kept = keepSignIn(draft);
    assert.equal(isDirty(kept, withSignIn), false);
    assert.deepEqual(draftChanges(kept, withSignIn), { ok: true, changes: {} });
  });

  it("keeps unsaved limit edits when keeping sign-in", () => {
    const withSignIn = { ...saved, request_sign_in_required: true };
    const draft = {
      ...draftOf(withSignIn),
      request_sign_in_required: false,
      request_limit_per_code: " 12 ",
      request_limit_per_device: " 7 ",
      request_photo_limit: " 3 ",
    };

    const kept = keepSignIn(draft);
    assert.deepEqual(kept, { ...draft, request_sign_in_required: true });
    assert.equal(isDirty(kept, withSignIn), true);
    assert.deepEqual(draftChanges(kept, withSignIn), {
      ok: true,
      changes: {
        request_limit_per_code: 12,
        request_limit_per_device: 7,
        request_photo_limit: 3,
      },
    });
  });

  it("puts an error beside each invalid limit and keeps what was typed", () => {
    const draft = {
      ...draftOf(saved),
      request_limit_per_code: "0",
      request_limit_per_device: "five",
      request_photo_limit: "21",
    };
    const result = draftChanges(draft, saved);
    assert.deepEqual(result, {
      ok: false,
      errors: {
        request_limit_per_code: "Enter a number from 1 to 1000.",
        request_limit_per_device: "Enter a whole number.",
        request_photo_limit: "Enter a number from 1 to 20.",
      },
    });
    assert.equal(draft.request_limit_per_device, "five");
  });

  it("counts active and paused codes without naming one", () => {
    assert.deepEqual(codeCounts([code(1), code(2, true), code(3)]), {
      active: 2,
      paused: 1,
    });
    assert.deepEqual(codeCounts([]), { active: 0, paused: 0 });
  });

  it("lists paused codes first and updates one after a pause", () => {
    const codes = [code(1), code(2), code(3, true)];
    assert.deepEqual(
      sortedCodes(codes).map((c) => c.code),
      ["AST-0003", "AST-0001", "AST-0002"],
    );
    const next = withCode(codes, { ...code(2), paused: true });
    assert.deepEqual(
      next.map((c) => c.paused),
      [false, true, true],
    );
  });
});

describe("request links API", () => {
  it("reads the site's codes and pauses one by its record", async () => {
    const sent: { url: string; method: string; body: unknown }[] = [];
    const api = createRequestLinksApi(async (input, init) => {
      sent.push({
        url: String(input),
        method: init?.method ?? "GET",
        body: typeof init?.body === "string" ? JSON.parse(init.body) : null,
      });
      return String(input).endsWith("/request-codes")
        ? Response.json({ codes: [code(1)] })
        : Response.json({ ...code(1), paused: true });
    });
    const codes = await api.codes("site-1");
    assert.deepEqual(codes, { ok: true, value: [code(1)] });
    const paused = await api.setPaused("asset", code(1).id, true);
    assert.deepEqual(paused, { ok: true, value: { ...code(1), paused: true } });
    assert.deepEqual(sent[1], {
      url: `/api/assets/${code(1).id}/requests-paused`,
      method: "PUT",
      body: { paused: true },
    });
  });

  it("passes the refusal through", async () => {
    const api = createRequestLinksApi(async () =>
      Response.json({ error: "not_allowed" }, { status: 403 }),
    );
    assert.deepEqual(await api.codes("site-1"), {
      ok: false,
      error: { error: "not_allowed" },
    });
  });
});
