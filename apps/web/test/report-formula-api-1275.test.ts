import assert from "node:assert/strict";
import { it } from "node:test";
import type { SaveReportFormula } from "@hum/session";
import { createReportFormulaApi } from "../src/report-formula-api.ts";

const id = "20000000-0000-4000-8000-000000000001";
const asked: SaveReportFormula = {
  name: "Work orders",
  description: "How many there are",
  revision: 0,
  formula: {
    expression: { kind: "count", where: null },
    classes: null,
    formats: [],
  },
};
const saved = { ...asked, id, revision: 1 };

function api(status: number, body: unknown) {
  const calls: [method: string, path: string, body: unknown][] = [];
  const formulas = createReportFormulaApi(async (path, init) => {
    calls.push([
      init?.method ?? "GET",
      String(path),
      init?.body ? JSON.parse(String(init.body)) : null,
    ]);
    return new Response(JSON.stringify(body), { status });
  });
  return { formulas, calls };
}

it("lists and saves personal formulas", async () => {
  const list = api(200, { formulas: [saved] });
  assert.deepEqual(await list.formulas.list("s 1"), {
    ok: true,
    value: [saved],
  });
  const one = api(200, saved);
  assert.deepEqual(await one.formulas.save("s 1", id, asked), {
    ok: true,
    value: saved,
  });
  assert.deepEqual(
    [...list.calls, ...one.calls],
    [
      ["GET", "/api/sites/s%201/report-formulas", null],
      ["PUT", `/api/sites/s%201/report-formulas/${id}`, asked],
    ],
  );
});

it("tells a refusal from an answer it can't read", async () => {
  for (const [status, error] of [
    [404, "not_found"],
    [409, "changed"],
    [409, "name_taken"],
  ] as const)
    assert.deepEqual(
      await api(status, { error }).formulas.save("s1", id, asked),
      { ok: false, error: { error } },
    );
  const broken = api(200, { formulas: [{ ...saved, formula: "count()" }] });
  assert.partialDeepStrictEqual(await broken.formulas.list("s1"), {
    ok: false,
    error: { error: "server_error" },
  });
});
