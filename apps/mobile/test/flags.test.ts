import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { roles } from "@hum/session";
import { DeviceStore } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import { flagCopy, flagProblemText } from "../src/flags/copy.ts";
import { pictureSizeFor, usablePhoto } from "../src/flags/photo.ts";
import {
  commandFlag,
  editFlag,
  flagsOf,
  raiseFlag,
} from "../src/flags/store.ts";
import { hasPrimarySlot, primaryAction } from "../src/shell/tabs.ts";
import { assertNoBannedTerms, designMd } from "./glossary.ts";

const SITE = "6f1c2a52-0d0e-4b65-9a57-1f0d7c3b9a01";
const LINE = "1b2c3d4e-5f60-4718-8293-a4b5c6d7e8f9";
const ME = {
  id: "0d9c8b7a-6f5e-4d3c-8b2a-1f0e9d8c7b6a",
  name: "Marcus Bell",
  role: "Technician" as const,
};

const dirs: string[] = [];
after(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

function storeWithLine(): DeviceStore {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-flags-"));
  dirs.push(dir);
  const store = DeviceStore.open(
    nodeSqliteDriver(path.join(dir, "phone.sqlite")),
  );
  store.applyPull({
    sites: [SITE],
    pages: [
      {
        site_id: SITE,
        cursor: "c1",
        more: false,
        rows: [
          {
            table: "location",
            row: {
              id: LINE,
              site_id: SITE,
              name: "Line 2",
              code: "LOC-0001",
              parent_id: null,
              deleted_at: null,
              version: 1,
              field_versions: {},
            },
          },
        ],
      },
    ],
  });
  return store;
}

describe("the phone's primary slot (rule 9)", () => {
  it("holds + for roles that add assets, a flag for Technician and Team lead, nothing for the rest", () => {
    const slot = Object.fromEntries(
      roles.map((r) => [r, primaryAction("assets", [r])]),
    );
    assert.deepEqual(slot, {
      Requester: null,
      Viewer: null,
      Technician: "flag",
      "Team lead": "flag",
      Planner: "add",
      Storekeeper: "add",
      Supervisor: "add",
      Manager: "add",
      Admin: "add",
    });
    assert.equal(primaryAction("inbox", ["Technician"]), null);
    assert.equal(hasPrimarySlot(["Technician"]), true);
    assert.equal(hasPrimarySlot(["Viewer"]), false);
  });
});

describe("flags on the phone", () => {
  it("raises a flag with no signal, shows it waiting and queued, and lets its raiser edit and withdraw it", () => {
    const store = storeWithLine();
    const raised = raiseFlag(store, SITE, {
      name: " Small pump ",
      location_id: LINE,
      near_asset_id: null,
      note: "  ",
      photo: "/9j/4AAQSkZJRg==",
    });
    assert.ok(raised.ok);
    let [flag] = flagsOf(store, SITE, ME);
    assert.equal(flag?.name, "Small pump");
    assert.equal(flag?.note, null);
    assert.equal(flag?.status, "waiting");
    assert.equal(flag?.sync, "saved_on_device");
    assert.ok(flag?.photo_id);
    assert.deepEqual(
      store.outbox().map((e) => e.change.table),
      ["equipment_flag_photo", "equipment_flag"],
    );

    assert.ok(
      editFlag(store, SITE, raised.id, { name: "Booster pump" }, null).ok,
    );
    [flag] = flagsOf(store, SITE, ME);
    assert.equal(flag?.name, "Booster pump");
    assert.equal(flag?.photo_id, null);

    assert.ok(commandFlag(store, SITE, raised.id, { kind: "withdraw" }, ME).ok);
    [flag] = flagsOf(store, SITE, ME);
    assert.equal(flag?.status, "dismissed");
    assert.equal(flag?.withdrawn, true);
    assert.deepEqual(editFlag(store, SITE, raised.id, { name: "Too late" }), {
      ok: false,
      problem: "flag_handled",
    });
    assert.equal(flagsOf(store, SITE, ME)[0]?.name, "Booster pump");
  });

  it("refuses a flag without a name or in a place this phone doesn't hold", () => {
    const store = storeWithLine();
    const draft = {
      name: "Pump",
      location_id: LINE,
      near_asset_id: null,
      note: null,
      photo: null,
    };
    assert.deepEqual(raiseFlag(store, SITE, { ...draft, name: " " }), {
      ok: false,
      problem: "name_blank",
    });
    assert.deepEqual(raiseFlag(store, SITE, { ...draft, location_id: SITE }), {
      ok: false,
      problem: "flag_place_missing",
    });
    assert.equal(store.outbox().length, 0);
  });
});

describe("flag photos", () => {
  it("takes the largest camera size up to 1600 px, else Medium", () => {
    assert.equal(
      pictureSizeFor(["4032x3024", "1920x1080", "1280x720", "640x480"]),
      "1280x720",
    );
    assert.equal(pictureSizeFor(["Photo", "High", "Medium", "Low"]), "Medium");
    assert.equal(pictureSizeFor([]), undefined);
  });

  it("keeps only a JPEG that fits", () => {
    assert.equal(usablePhoto("/9j/AAAA"), "/9j/AAAA");
    assert.equal(usablePhoto("data:image/jpeg;base64,/9j/AAAA"), "/9j/AAAA");
    assert.equal(usablePhoto("iVBORw0KGgo="), null);
    assert.equal(usablePhoto(undefined), null);
  });
});

function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (typeof value === "function") {
    const fn = value as (...args: unknown[]) => string;
    return [fn("Home Plant", "Marcus Bell", 3)];
  }
  if (value && typeof value === "object")
    return Object.values(value).flatMap(strings);
  return [];
}

describe("flag copy", () => {
  const all = [
    ...strings(flagCopy),
    flagProblemText("name_blank"),
    flagProblemText("reason_blank", "Marcus Bell"),
  ];

  it("says equipment only in the flag's own lines, word for word from DESIGN.md", () => {
    for (const line of all.filter((l) => /equipment/i.test(l)))
      assert.ok(
        designMd.includes(
          line.replace("Home Plant", "<site>").replaceAll("’", "'"),
        ),
        `"${line}" is not in DESIGN.md`,
      );
    assertNoBannedTerms(all.filter((l) => !/equipment/i.test(l)));
  });

  it("uses the glossary's flag words", () => {
    assert.equal(flagCopy.addFromFlag, "Add asset from this flag");
    assert.equal(
      flagCopy.withdrawnBy("Marcus Bell"),
      "Withdrawn by Marcus Bell",
    );
    for (const line of all) {
      assert.doesNotMatch(line, /['"]/, line);
      assert.doesNotMatch(line, /draft asset|pending asset|asset request/i);
    }
  });
});
