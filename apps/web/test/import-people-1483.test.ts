import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  countImport,
  type ImportOutcome,
  type ImportReason,
  type ImportSet,
  parseImportReport,
} from "@hum/session";
import { createImportApi } from "../src/import-api.ts";
import { importCopy, importReason } from "../src/import-copy.ts";
import {
  chooseColumn,
  draftOf,
  errorRows,
  mappingOf,
  requestOf,
  saveOffers,
  startMatching,
} from "../src/import-model.ts";
import {
  apart,
  mayTick,
  nearPairs,
  pairedPeople,
} from "../src/import-people.ts";
import { noSupply } from "../src/import-supply.ts";
import {
  type Drawn,
  elements,
  mount,
  one,
  unmountAll,
} from "./drive-component.ts";

const { OpenImport } = await import("../src/import/OpenImport.tsx");
const { ImportReportView } = await import("../src/import/ImportReportView.tsx");
const { MergeDialog } = await import("../src/import/ImportPeople.tsx");

let row = 1;
const person = (
  name: string,
  source_id: string | null = null,
  given: Partial<ImportOutcome> = {},
): ImportOutcome => {
  row += 1;
  return {
    kind: "person",
    origins: [{ source: "crew.csv", row }],
    rows: [row],
    source_id,
    name,
    rate: null,
    result: "new",
    reason: null,
    parent: null,
    location: null,
    ...given,
  };
};
const refused = (reason: ImportReason) => ({
  result: "error" as const,
  reason,
});
const pairsOf = (...people: ImportOutcome[]) =>
  nearPairs(people).map((pair) => pair.map((p) => p.name));

describe("people who may be the same person (#1483)", () => {
  it("pairs names that differ by accents, order, an initial or one slip", () => {
    for (const [a, b] of [
      ["Vexa Quillbeam", "Vexah Quillbeam"],
      ["Vexa Quillbeam", "Quillbeam, Vexa"],
      ["José Marrow", "jose marrow"],
      ["R. Thistle", "Rowan Thistle"],
      ["Rowan J Thistle", "Rowan Thistle"],
      ["Rowan Thistle", "Rowna Thistle"],
      ["Rowan Thistle", "Rowan Thistke"],
    ] as const)
      assert.deepEqual(pairsOf(person(a), person(b)), [[a, b]]);
  });

  it("leaves alone names that only look a little alike", () => {
    for (const [a, b] of [
      ["Rowan Thistle", "Robin Thistle"],
      ["Fitter 1", "Fitter 2"],
      ["Ash", "Asa"],
      ["R Thistle", "Sage Thistle"],
      ["Rowan", "Rowan Thistle"],
      ["..", "--"],
    ] as const)
      assert.deepEqual(pairsOf(person(a), person(b)), []);
  });

  it("never pairs two emails, someone already in Hum, or a row that can't come in", () => {
    const [a, b] = ["Vexa Quillbeam", "Vexah Quillbeam"];
    const mail = "vexa@example.test";
    assert.equal(pairsOf(person(a, mail), person(b)).length, 1);
    assert.deepEqual(pairsOf(person(a, mail), person(b, "v@example.test")), []);
    assert.deepEqual(
      pairsOf(person(a), person(b, null, { result: "no_change" })),
      [],
    );
    assert.deepEqual(
      pairsOf(person(a), person(b, null, refused({ code: "rate_invalid" }))),
      [],
    );
    assert.equal(
      pairsOf(person(a), person(b, null, refused({ code: "name_ambiguous" })))
        .length,
      1,
    );
  });

  it("keeps every compatible pair of repeated names in input order", () => {
    const people = [
      person("Véxa Vexa", "a@example.test"),
      person("Vexa J Vexa"),
      person("Vexa Vexa", "b@example.test"),
      person("Vexa Vexa"),
    ];
    assert.deepEqual(
      nearPairs(people).map((pair) => pair.map((p) => people.indexOf(p))),
      [
        [0, 1],
        [0, 3],
        [1, 2],
        [1, 3],
        [2, 3],
      ],
    );
  });

  it("puts each pair together and nobody twice", () => {
    const names = ["Rowan Thistle", "Vexa Quill", "R Thistle", "Vexah Quill"];
    const people = [...names, "Rowan J Thistle"].map((n) => person(n));
    assert.deepEqual(
      pairedPeople(nearPairs(people)).map((p) => p.name),
      [
        "Rowan Thistle",
        "R Thistle",
        "Rowan J Thistle",
        "Vexa Quill",
        "Vexah Quill",
      ],
    );
  });

  it("looks through a full import at once", () => {
    const people = Array.from({ length: 2000 }, (_, i) => {
      const letters = i
        .toString(26)
        .replace(/\d/g, (d) => "qrstuvwxyz"[+d] ?? "");
      return person(`${letters}${letters} Thistle`);
    });
    const from = performance.now();
    nearPairs(people);
    assert.ok(performance.now() - from < 3000);
  });

  it("says why two people stay two", () => {
    const here = person("Moss", "m@example.test", { result: "no_change" });
    assert.equal(apart(person("Moss"), here), "inHum");
    assert.equal(
      apart(person("A", "a@example.test"), person("B", "b@example.test")),
      "emails",
    );
    assert.equal(apart(person("A", "a@example.test"), person("B")), null);
    assert.ok(mayTick(here));
    assert.ok(!mayTick(person("", null, refused({ code: "name_missing" }))));
  });
});

const HEADERS = ["Who", "Mail", "Wage"];
const item = (name = "crew.csv", headers = HEADERS) => ({
  upload: { file_name: name, file: "" },
  source: {
    name,
    sheet: null,
    rows: [
      headers,
      ["Vexa Quillbeam", "vexa@example.test", "31.50"],
      ["Vexah Quillbeam", "", "28"],
      ["Moss", "moss@example.test", ""],
      ["Sage", "nope", ""],
    ].map((cells, i) => ({ row: i + 1, cells })),
  },
});
function decided(of = item()) {
  const draft = draftOf(of, 1);
  assert.ok(draft.table);
  const matching = (["name", "email", "rate"] as const).reduce(
    (m, field, at) => chooseColumn(m, at, field),
    startMatching(draft.table, "person"),
  );
  return { ...draft, matches: [matching] };
}
const SET = "0d9ba9c0-51b6-4a44-9d8e-3c2f6b7a1483";

describe("the people of an import (#1483)", () => {
  afterEach(unmountAll);

  it("maps a name, an email and a rate, and asks for no identifying column", () => {
    const [matching] = decided().matches;
    assert.ok(matching);
    assert.deepEqual(mappingOf(matching), {
      kind: "person",
      identify: null,
      columns: ["name", "email", "rate"],
    });
  });

  it("offers to save the columns, and never a layout that holds an email", () => {
    const [offer] = saveOffers([decided()]);
    assert.deepEqual(offer?.sources, ["crew.csv"]);
    const held = item("crew.csv", ["Moss", "moss@example.test", "12"]);
    assert.deepEqual(saveOffers([decided(held)]), []);
  });

  it("says why each person can't come in, and never whose email it is", () => {
    const codes = [
      "email_invalid",
      "email_unavailable",
      "name_unusable",
      "name_ambiguous",
      "rate_invalid",
      "rates_differ",
    ] as const;
    const said = codes.map((code) => importReason({ code }, "person"));
    assert.equal(new Set(said).size, codes.length);
    assert.equal(said[1], "This email can’t be used here.");
    const csv = errorRows(
      "person",
      HEADERS,
      [
        {
          outcome: person("Sage", "nope", refused({ code: "email_invalid" })),
          cells: [["Sage", "nope", ""]],
        },
      ],
      [{ name: "crew.csv", headers: HEADERS }],
    );
    assert.match(csv, /crew\.csv.*People.*isn’t one Hum can use.*Sage.*nope/);
  });

  for (const narrow of [true, false])
    it(`merges, confirms and takes both back, ${narrow ? "narrow" : "wide"}`, async () => {
      const sent: ImportSet[] = [];
      const at = (row: number) => ({ source: "crew.csv", row });
      const shown = (
        rows: number[],
        name: string,
        source_id: string | null,
        given: Partial<ImportOutcome> = {},
      ) => ({ ...person(name, source_id, given), origins: rows.map(at), rows });
      const api = createImportApi(async (_, init) => {
        const set = JSON.parse(String(init?.body)) as ImportSet;
        sent.push(set);
        const merges = set.files[0]?.sources[0]?.people?.merges ?? [];
        const vexa = merges.length
          ? [shown([2, 3], "Vexah Quillbeam", "vexa@example.test")]
          : [
              shown([2], "Vexa Quillbeam", "vexa@example.test", {
                rate: "31.50",
              }),
              shown([3], "Vexah Quillbeam", null, { rate: "28" }),
            ];
        const outcomes = [
          ...vexa,
          shown([4], "Moss", "moss@example.test", { result: "no_change" }),
          shown([5], "Sage", "nope", refused({ code: "email_invalid" })),
        ];
        return Response.json({
          outcomes,
          counts: countImport(outcomes),
          digest: "d",
        });
      });
      const page = mount(OpenImport as Drawn["type"], {
        supplied: noSupply,
        siteId: "site",
        siteName: "Plant",
        sets: [
          {
            id: SET,
            name: "Crew",
            updated_at: "2026-12-26T00:00:00.000Z",
            headers: HEADERS,
            mappings: requestOf([decided()])?.files[0]?.sources[0]?.mappings,
          },
        ],
        open: { issues: [], items: [item()] },
        api,
        online: true,
        compact: narrow,
        narrow,
        heading: { current: null },
      });
      const settle = async () => {
        page.tree();
        await new Promise((done) => setTimeout(done, 5));
      };
      const find = (type: string) =>
        elements(page.tree()).filter(
          ({ type: t }) => typeof t === "function" && t.name === type,
        );
      const button = (label: string) =>
        elements(page.tree()).find(
          ({ type, props }) => type === "button" && props.children === label,
        );
      const list = () =>
        narrow
          ? (one(page.tree(), "RecordList").props.outcomes as ImportOutcome[])
          : (one(page.tree(), "PeopleGrid").props.people as ImportOutcome[]);
      const last = () => sent.at(-1)?.files[0]?.sources[0]?.people;
      await settle();

      assert.deepEqual(
        list().map((p) => p.name),
        ["Vexa Quillbeam", "Vexah Quillbeam", "Moss", "Sage"],
      );
      assert.equal(last(), undefined);
      // The first tab has a notice of its own.
      const notice = find("PairsNotice").at(-1);
      assert.equal(notice?.props.count, 1);
      notice?.props.onShow(true);
      assert.deepEqual(
        list().map((p) => p.name),
        ["Vexa Quillbeam", "Vexah Quillbeam"],
      );
      find("PairsNotice").at(-1)?.props.onShow(false);

      const tick = (at: number) => {
        const chosen = list()[at];
        if (!narrow) return one(page.tree(), "PeopleGrid").props.onTick(chosen);
        one(page.tree(), "RecordList").props.lead(chosen).props.onTick(chosen);
      };
      tick(0);
      tick(1);
      const [merge] = find("MergeAction");
      assert.equal(merge?.props.chosen.length, 2);
      merge?.props.onMerge();
      const [ask] = find("MergeDialog");
      assert.ok(ask);
      const [a, b] = ask.props.two;
      ask.props.onMerge(b, a);
      await settle();
      assert.deepEqual(last(), {
        confirmed: false,
        merges: [{ keep: at(3), other: at(2) }],
      });
      assert.equal(list().length, 3);
      assert.equal(
        find("PeopleDone")[0]?.props.said,
        "Merged as Vexah Quillbeam",
      );
      assert.equal(button("Import 1 person")?.props.disabled ?? true, true);

      button("Confirm for 1 person")?.props.onClick();
      await settle();
      assert.equal(last()?.confirmed, true);
      assert.equal(button("Import 1 person")?.props.disabled, false);
      assert.equal(find("PeopleDone")[0]?.props.said, "Confirmed for 1 person");

      find("PeopleDone")[0]?.props.onUndo();
      await settle();
      assert.deepEqual([last()?.confirmed, last()?.merges.length], [false, 1]);
      find("PeopleDone")[0]?.props.onUndo();
      await settle();
      assert.deepEqual(last(), { confirmed: false, merges: [] });
      assert.equal(find("PeopleDone")[0]?.props.said, null);
      assert.ok(button("Confirm for 2 people"));
    });

  it("chooses no name for the Admin when two people become one", () => {
    const merged: string[][] = [];
    const two = [person("Vexa", "v@example.test"), person("Vexah")];
    const page = mount(MergeDialog as Drawn["type"], {
      two,
      onClose() {},
      onApart() {},
      onMerge: (...names: ImportOutcome[]) =>
        merged.push(names.map((p) => p.name)),
    });
    const modal = () => one(page.tree(), "Modal").props;
    const submit = () => modal().onSubmit({ preventDefault() {} });
    submit();
    assert.deepEqual(merged, []);
    one(modal().body, "RadioGroup").props.onChange("1");
    submit();
    assert.deepEqual(merged, [["Vexah", "Vexa"]]);
  });

  it("lists in the report who came in Not invited, and who stayed after an undo", () => {
    const opened: string[] = [];
    const record = (name: string, given: Partial<ImportOutcome> = {}) => ({
      ...person(name, null, given),
      rate: undefined,
      record_id: SET,
      code: null,
      cells: null,
    });
    const outcomes = [
      record("Vexa Quillbeam"),
      record("Moss", { result: "no_change" }),
    ];
    const draw = (undone: object | null, kept: object[]) =>
      mount(ImportReportView as Drawn["type"], {
        report: parseImportReport({
          id: SET,
          number: 1,
          kind: "person",
          file_name: "crew.csv",
          created_at: "2026-12-26T09:00:00.000Z",
          created_by: "Ada Admin",
          counts: countImport(outcomes),
          undone,
          headers: HEADERS,
          sources: null,
          outcomes,
          kept,
          undo_first: null,
        }),
        siteName: "Plant",
        when: String,
        undo: null,
        compact: false,
        narrow: false,
        heading: { current: null },
        onNext() {},
        onOpenPeople: () => opened.push("people"),
      }).tree();
    const text = (tree: unknown) =>
      elements(tree).flatMap(({ props }) =>
        typeof props.children === "string" ? [props.children] : [],
      );
    const done = draw(null, []);
    assert.ok(
      text(done).includes(
        "1 person came in Not invited. Invite them when they need to sign in.",
      ),
    );
    elements(done)
      .find(({ props }) => props.children === "Open People & roles")
      ?.props.onClick();
    assert.deepEqual(opened, ["people"]);
    assert.deepEqual(
      one(done, "RecordGrid").props.columns.map((c: { key: string }) => c.key),
      ["row", "on-import", "file", "name"],
    );

    const undone = draw({ at: "2026-12-26T10:00:00.000Z", by: "Ada Admin" }, [
      { id: SET, code: null, name: "Vexa Quillbeam", reason: "invited" },
    ]);
    assert.ok(text(undone).includes("Still in Plant"));
    assert.ok(!text(undone).some((words) => /hidden|What to do/.test(words)));
  });

  it("says what an undo takes and what holds a person", () => {
    assert.match(importCopy.undoGoes("person", 2), /^2 people go/);
    assert.match(importCopy.undoStays("invited", 1), /invited or signed in/);
    assert.deepEqual(
      importCopy.dependents("person", {
        kind: "person_use",
        count: 1,
        on: 1,
        records: [],
      }),
      { made: "1 other record that names them", on: "On 1 imported person" },
    );
  });
});
