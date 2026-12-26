import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  countImport,
  type ImportField,
  type ImportPeopleChoice,
  readImportCsv,
} from "@hum/session";
import {
  BadMerge,
  type PeopleRead,
  type PeopleSite,
  plannedPerson,
  readPeople,
} from "../src/import-people-plan.ts";
import { type PlanSource, planImportSet } from "../src/import-plan.ts";

// #1483: what importing people would do, worked out without a database.

const NOBODY: PeopleSite = { people: [], reserved: [] };
const FIELDS: Partial<Record<string, ImportField>> = {
  Name: "name",
  Email: "email",
  Rate: "rate",
};

function crew(csv: string, name = "crew.csv"): PlanSource {
  const table = readImportCsv(Buffer.from(csv));
  assert.ok(!("problem" in table));
  return {
    name,
    table,
    mapping: {
      kind: "person",
      columns: table.headers.map((h) => FIELDS[h] ?? null),
      identify: null,
    },
  };
}

const plan = (
  files: PlanSource[],
  people = NOBODY,
  merges: ImportPeopleChoice["merges"] = [],
  read?: PeopleRead,
) =>
  planImportSet(
    files,
    { locations: [], assets: [], people },
    undefined,
    undefined,
    { merges, read },
  );
const told = ({ outcomes }: ReturnType<typeof plan>) =>
  outcomes.map((o) => [o.name, o.reason?.code ?? o.result, o.rows]);
const at = (row: number, source = "crew.csv") => ({ source, row });

describe("people in an import plan (#1483)", () => {
  it("makes the same email or spelling one person across files, with every origin", () => {
    const result = plan([
      crew("Name,Email,Rate\nMoss,moss@example.test,31.5\nIvy,,\n", "a.csv"),
      crew("Name,Email,Rate\nMoss B,MOSS@example.test,\nIvy,,20\n", "b.csv"),
    ]);
    assert.deepEqual(
      result.outcomes.map((o) => [o.name, o.source_id, o.result, o.origins]),
      [
        ["Moss", "moss@example.test", "new", [at(2, "a.csv"), at(2, "b.csv")]],
        ["Ivy", null, "new", [at(3, "a.csv"), at(3, "b.csv")]],
      ],
    );
    assert.deepEqual(
      result.people.people.map((p) => [p.rate, p.importable]),
      [
        ["31.5", true],
        ["20", true],
      ],
    );
  });

  it("puts a reason on each row it can't use, and accounts for every row once", () => {
    const long = "x".repeat(201);
    const result = plan([
      crew(
        [
          "Name,Email,Rate",
          "Moss,moss.example.test,",
          ",fern@example.test,",
          "reed@example.test,,",
          `${long},,`,
          "Ash,,abc",
          "Oak,,-4",
          "Elm,,0",
          "Yew,,",
          "Bay,,12.345",
          "Fir,,10",
          "Fir,,11",
          "Box,,10",
          "Box,,10.00",
          "Sorrel,,1,extra",
          ",,12",
        ].join("\n"),
      ),
    ]);
    assert.deepEqual(told(result), [
      ["Sorrel", "extra_cells", [15]],
      ["Moss", "email_invalid", [2]],
      ["", "name_missing", [3]],
      ["reed@example.test", "name_unusable", [4]],
      [long, "too_long", [5]],
      ["Ash", "rate_invalid", [6]],
      ["Oak", "rate_invalid", [7]],
      ["Elm", "new", [8]],
      ["Yew", "new", [9]],
      ["Bay", "rate_invalid", [10]],
      ["Fir", "rates_differ", [11, 12]],
      ["Box", "new", [13, 14]],
      ["", "name_missing", [16]],
    ]);
    assert.deepEqual(
      result.outcomes.flatMap((o) => o.rows).sort((a, b) => a - b),
      Array.from({ length: 15 }, (_, i) => i + 2),
    );
    assert.equal(countImport(result.outcomes).new, 3);
    assert.equal(
      result.people.people.find((p) => p.match.name === "Elm")?.rate,
      "0",
    );
  });

  it("links people already in Hum and never says who holds a hidden email", () => {
    const site: PeopleSite = {
      people: [{ id: "p1", name: "Moss Bell", email: "moss@example.test" }],
      reserved: ["fern@example.test"],
    };
    const result = plan(
      [
        crew(
          "Name,Email,Rate\nMossy,moss@example.test,abc\nFern,fern@example.test,3\n,moss@example.test,\n",
        ),
      ],
      site,
    );
    assert.deepEqual(told(result), [
      ["Mossy", "no_change", [2, 4]],
      ["Fern", "email_unavailable", [3]],
    ]);
    assert.deepEqual(result.existing, ["p1", null]);
    assert.deepEqual(result.outcomes[1]?.reason, { code: "email_unavailable" });
  });

  it("asks for an email where two people share a name, until they are merged", () => {
    const files = [
      crew("Name,Email\nElm,one@example.test\nElm,\nElm,two@example.test\n"),
    ];
    assert.deepEqual(told(plan(files)), [
      ["Elm", "new", [2]],
      ["Elm", "name_ambiguous", [3]],
      ["Elm", "new", [4]],
    ]);
    const merged = plan(files, NOBODY, [{ keep: at(4), other: at(3) }]);
    assert.deepEqual(told(merged), [
      ["Elm", "new", [2]],
      ["Elm", "new", [3, 4]],
    ]);
  });

  it("merges a pair by its rows and keeps the chosen name, through a chain", () => {
    const files = [
      crew("Name,Email,Rate\nSage,,\nSaige,sage@example.test,12\nSage P,,\n"),
    ];
    const both = plan(files, NOBODY, [
      { keep: at(2), other: at(3) },
      { keep: at(4), other: at(3) },
    ]);
    assert.deepEqual(told(both), [["Sage P", "new", [2, 3, 4]]]);
    assert.equal(both.outcomes[0]?.source_id, "sage@example.test");
    assert.equal(both.people.people[0]?.rate, "12");
    assert.equal(both.people.merges.length, 2);
  });

  it("takes the rate of the person whose name is kept, or the other's when they have none", () => {
    const files = [crew("Name,Rate\nSage,10\nSaige,20\nSayge,\n")];
    const rate = (keep: number, other: number) =>
      plan(files, NOBODY, [{ keep: at(keep), other: at(other) }])
        .people.people.filter((p) => p.match.mentions.length > 1)
        .map((p) => [p.match.name, p.rate]);
    assert.deepEqual(rate(3, 2), [["Saige", "20"]]);
    assert.deepEqual(rate(4, 2), [["Sayge", "10"]]);
  });

  it("refuses a merge across two emails or of a row no file has", () => {
    const files = [
      crew("Name,Email\nSage,one@example.test\nSaige,two@example.test\n"),
    ];
    for (const other of [at(3), at(9), at(2, "other.csv")])
      assert.throws(
        () => plan(files, NOBODY, [{ keep: at(2), other }]),
        BadMerge,
      );
  });

  it("never merges someone already in Hum", () => {
    const files = [crew("Name\nSage\nSaige\n")];
    const site = {
      ...NOBODY,
      people: [{ id: "p1", name: "Sage", email: null }],
    };
    const result = plan(files, site, [{ keep: at(2), other: at(3) }]);
    assert.deepEqual(told(result), [
      ["Sage", "no_change", [2]],
      ["Saige", "new", [3]],
    ]);
    assert.deepEqual(result.people.merges, []);
  });

  it("takes people another kind's rows name into the same plan", () => {
    const files = [crew("Name,Email\nMoss,moss@example.test\nAsh,ash\n")];
    const read = readPeople(files);
    const names = (name: string, index?: number) => ({
      source: "jobs.csv",
      row: 7,
      source_id: "W1",
      field: "assigned_to" as const,
      ...(index === undefined ? {} : { index }),
      name,
      email: null,
    });
    read.mentions.push(names("Moss", 0), names("Reed", 1), names("Ash", 2));
    const result = plan(files, NOBODY, [], read);
    assert.deepEqual(told(result), [
      ["Moss", "new", [2, 7]],
      ["Ash", "email_invalid", [3]],
      ["Reed", "new", [7]],
      ["Ash", "new", [7]],
    ]);
    const job = { source: "jobs.csv", row: 7, field: "assigned_to" as const };
    assert.equal(plannedPerson(result.people, job).outcome, 0);
    assert.equal(plannedPerson(result.people, { ...job, index: 1 }).outcome, 2);
    assert.deepEqual(result.outcomes[2]?.origins, [{ ...job, index: 1 }]);
    // The first name of a cell has one spelling, which the browser reads back.
    assert.deepEqual(result.outcomes[0]?.origins, [
      { source: "crew.csv", row: 2 },
      job,
    ]);
    assert.throws(
      () => plannedPerson(result.people, { ...job, index: 9 }),
      /no person/,
    );
  });
});
