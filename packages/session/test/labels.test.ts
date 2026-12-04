import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";
import {
  codeProblem,
  labelLink,
  labelToken,
  normaliseCode,
  parseLabelLookup,
  parseLabelPrintRequest,
  parseLabelToken,
  readScannedLabel,
  scanOutcomeFor,
} from "../src/labels.ts";

const ID = "0f8e9764-1b2c-4d3e-8f90-a1b2c3d4e5f6";
const SERVER = "https://hum.example.test";

describe("label links come from the record's id and kind (Foundation rule 3)", () => {
  it("round-trips every id, and is the same each time", () => {
    for (let i = 0; i < 500; i++) {
      const id = randomUUID();
      for (const kind of ["asset", "location"] as const) {
        const token = labelToken({ kind, id });
        assert.equal(token.length, 23);
        assert.match(token, /^[al][A-Za-z0-9_-]{22}$/);
        assert.deepEqual(parseLabelToken(token), { kind, id });
        assert.equal(labelToken({ kind, id }), token);
      }
    }
  });

  it("gives the same UUID in two tables two different links", () => {
    const asset = labelToken({ kind: "asset", id: ID });
    const location = labelToken({ kind: "location", id: ID });
    assert.notEqual(asset, location);
    assert.equal(asset.slice(1), location.slice(1));
  });

  it("holds no name or code, only the opaque token", () => {
    assert.equal(
      labelLink(SERVER, { kind: "asset", id: ID }),
      `${SERVER}/q/${labelToken({ kind: "asset", id: ID })}`,
    );
  });

  it("refuses anything labelToken never makes", () => {
    const good = labelToken({ kind: "asset", id: ID });
    for (const bad of [
      "",
      good.slice(0, -1),
      `${good}A`,
      `x${good.slice(1)}`,
      `${good.slice(0, -1)}B`, // non-zero trailing bits: a second spelling
      good.replace(/.$/, "="),
      "a/../../etc/passwd",
    ])
      assert.equal(parseLabelToken(bad), null, bad);
  });
});

describe("a scanned QR opens only a label of this Hum server", () => {
  const ref = { kind: "location" as const, id: ID };
  const link = labelLink(SERVER, ref);

  it("reads this server's link, scheme and host in any case", () => {
    assert.deepEqual(readScannedLabel(link, SERVER), ref);
    assert.deepEqual(
      readScannedLabel(link.replace("https://hum", "HTTPS://HUM"), SERVER),
      ref,
    );
    assert.deepEqual(readScannedLabel(`  ${link}\n`, `${SERVER}/`), ref);
  });

  it("works for a server under a path", () => {
    const base = "https://plant.example.test/hum";
    assert.deepEqual(readScannedLabel(labelLink(base, ref), base), ref);
    assert.equal(
      readScannedLabel(labelLink(base, ref), "https://plant.example.test"),
      null,
    );
  });

  it("refuses another host, scheme, port, path, query or fragment", () => {
    const token = labelToken(ref);
    for (const text of [
      `https://evil.example.test/q/${token}`,
      `https://hum.example.test.evil.test/q/${token}`,
      `https://hum.example.test@evil.test/q/${token}`,
      `http://hum.example.test/q/${token}`,
      `https://hum.example.test:8443/q/${token}`,
      `https://hum.example.test/x/q/${token}`,
      `${link}?next=https://evil.test`,
      `${link}#x`,
      `${link}/`,
      "AST-0304",
      "javascript:alert(1)",
      token,
    ])
      assert.equal(readScannedLabel(text, SERVER), null, text);
  });
});

describe("edited codes", () => {
  it("are trimmed and upper case", () => {
    assert.equal(normaliseCode("  pump-07 "), "PUMP-07");
  });

  it("keep letters, digits and inner hyphens within 12 characters", () => {
    assert.equal(codeProblem("asset", "PUMP-07"), null);
    assert.equal(codeProblem("asset", ""), "blank");
    assert.equal(codeProblem("asset", "A".repeat(13)), "too_long");
    for (const bad of ["-P1", "P1-", "P 1", "P/1", "PÜMP"])
      assert.equal(codeProblem("asset", bad), "characters", bad);
  });

  it("can't take the shape of the other kind's server codes", () => {
    assert.equal(codeProblem("asset", "LOC-0012"), "reserved");
    assert.equal(codeProblem("location", "AST-0304"), "reserved");
    assert.equal(codeProblem("asset", "AST-0999"), null);
    assert.equal(codeProblem("location", "LOC-0999"), null);
  });
});

describe("print requests are bounded", () => {
  const options = { size: "sheet", stock: "avery_5163", cut_guides: false };
  const entry = (copies = 1, id: string = randomUUID()) => ({
    kind: "asset",
    id,
    copies,
  });

  it("reads a batch of 1,248 labels", () => {
    const entries = Array.from({ length: 624 }, () => entry(2));
    const parsed = parseLabelPrintRequest({
      entries,
      options,
      handoff: "print",
    });
    assert.equal(parsed?.entries.length, 624);
  });

  it("refuses empty, oversized, repeated or malformed batches", () => {
    const id = randomUUID();
    for (const body of [
      { entries: [], options, handoff: "print" },
      { entries: [entry(0)], options, handoff: "print" },
      { entries: [entry(100)], options, handoff: "print" },
      { entries: [entry(1.5)], options, handoff: "print" },
      {
        entries: Array.from({ length: 51 }, () => entry(99)),
        options,
        handoff: "print",
      },
      {
        entries: Array.from({ length: 2001 }, () => entry()),
        options,
        handoff: "print",
      },
      { entries: [entry(1, id), entry(1, id)], options, handoff: "print" },
      { entries: [{ kind: "flag", id, copies: 1 }], options, handoff: "print" },
      { entries: [entry(1, "not-a-uuid")], options, handoff: "print" },
      {
        entries: [entry()],
        options: { ...options, size: "huge" },
        handoff: "print",
      },
      { entries: [entry()], options, handoff: "share" },
    ])
      assert.equal(parseLabelPrintRequest(body), null);
  });
});

describe("lookups", () => {
  it("parse the three server outcomes", () => {
    assert.deepEqual(parseLabelLookup({ outcome: "no_access" }), {
      outcome: "no_access",
    });
    assert.deepEqual(parseLabelLookup({ outcome: "unknown" }), {
      outcome: "unknown",
    });
    assert.equal(
      parseLabelLookup({
        outcome: "found",
        site_id: "s",
        record: {
          kind: "asset",
          id: ID,
          name: "Drive Motor M-304",
          code: "AST-0304",
        },
      }).outcome,
      "found",
    );
  });

  it("open here, switch to a site the person may open, or refuse", () => {
    const record = {
      kind: "asset" as const,
      id: ID,
      name: "Pump",
      code: "AST-1",
    };
    assert.equal(
      scanOutcomeFor({ site_id: "a", record }, "a", () => true).outcome,
      "open",
    );
    assert.equal(
      scanOutcomeFor({ site_id: "b", record }, "a", (s) => s === "b").outcome,
      "switch",
    );
    for (const siteId of ["a", "c"])
      assert.deepEqual(
        scanOutcomeFor({ site_id: siteId, record }, "a", () => false),
        {
          outcome: "no_access",
        },
      );
  });
});
