import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { flagsHeld, flagsOnAsset, keptPhotosOn, roles } from "@hum/session";
import { DeviceStore } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import { assetFlagsOf, flagPhotoSource } from "../src/flags/api.ts";
import { flagCopy, flagProblemText } from "../src/flags/copy.ts";
import { pictureSizeFor, usablePhoto } from "../src/flags/photo.ts";
import { locationFromScan, locationMatches } from "../src/flags/scan.ts";
import {
  addAssetFromFlag,
  commandFlag,
  editFlag,
  flagsOf,
  raiseFlag,
} from "../src/flags/store.ts";
import {
  flagTipMemory,
  flagTipShows,
  type KeyValue,
  tipFileName,
} from "../src/flags/tip.ts";
import { addActions, primaryAction } from "../src/shell/tabs.ts";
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
    // #857: the floating slot is the add button wherever the person has one.
    assert.deepEqual(addActions({ held: ["Technician"], guest: false }), [
      "work-order",
      "flag",
    ]);
    assert.deepEqual(addActions({ held: ["Viewer"], guest: false }), []);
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

  it("hides another raiser's flag at once when handling is taken away, before the site downloads again", () => {
    const store = storeWithLine();
    const theirs = "7a6b5c4d-3e2f-4a1b-9c8d-7e6f5a4b3c2d";
    store.applyPull({
      sites: [SITE],
      pages: [
        {
          site_id: SITE,
          cursor: "c2",
          more: false,
          rows: [
            {
              table: "equipment_flag",
              row: {
                id: theirs,
                site_id: SITE,
                name: "Leaking valve",
                location_id: LINE,
                status: "waiting",
                created_by: "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
                raised_by_name: "Dana Ortiz",
                created_at: "2026-12-01T09:00:00.000Z",
                deleted_at: null,
                version: 1,
                field_versions: {},
              },
            },
          ],
        },
      ],
    });
    const mine = raiseFlag(store, SITE, {
      name: "Small pump",
      location_id: LINE,
      near_asset_id: null,
      note: null,
      photo: null,
    });
    assert.ok(mine.ok);
    const held = (handle: boolean) =>
      flagsHeld(flagsOf(store, SITE, ME), {
        personId: ME.id,
        siteId: SITE,
        may: { flag: true, handle },
      }).map((f) => f.id);
    assert.deepEqual(held(true).sort(), [mine.id, theirs].sort());
    assert.deepEqual(held(false), [mine.id]);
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

describe("adding an asset from a flag on the phone", () => {
  const TYPE = "7a6b5c4d-3e2f-4a1b-9c8d-7e6f5a4b3c2d";
  const PLANNER = { id: ME.id, name: "Priya Nair", role: "Planner" as const };

  it("queues the asset with the chosen type and state, then the add naming it, and links both ways", () => {
    const store = storeWithLine();
    const raised = raiseFlag(store, SITE, {
      name: "Booster pump",
      location_id: LINE,
      near_asset_id: null,
      note: "By the drain",
      photo: "/9j/4AAQSkZJRg==",
    });
    assert.ok(raised.ok);
    const added = addAssetFromFlag(
      store,
      SITE,
      raised.id,
      {
        name: "Booster Pump BP-2",
        location_id: LINE,
        parent_id: null,
        asset_type_id: TYPE,
        state: "in_storage",
        make: null,
        model: null,
        serial_number: null,
        installed_on: null,
        field_values: {},
      },
      true,
      PLANNER,
    );
    assert.ok(added.ok);
    const create = store
      .outbox()
      .map((e) => e.change)
      .find((c) => c.table === "asset");
    assert.equal(create?.op, "create");
    assert.equal(create?.fields.asset_type_id, TYPE);
    assert.equal(create?.fields.state, "in_storage");
    // The asset goes up before the add that names it, so a refused add leaves it.
    assert.deepEqual(
      store.outbox().map((e) => e.change.table),
      ["equipment_flag_photo", "equipment_flag", "asset", "equipment_flag"],
    );
    const flags = flagsOf(store, SITE, PLANNER);
    assert.equal(flags[0]?.status, "added");
    assert.equal(flags[0]?.asset_id, added.id);
    // The asset page lists the flag and the photo kept on it.
    assert.deepEqual(
      flagsOnAsset(flags, added.id).map((f) => f.id),
      [raised.id],
    );
    assert.deepEqual(keptPhotosOn(flags, added.id), [flags[0]?.photo_id]);
  });
});

describe("photos kept on an asset, from Hum", () => {
  const ASSET = "3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f";
  const PHOTO = "9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b";

  it("asks for the open asset's kept photos with the session token", async () => {
    const seen: { url: string; auth: string | undefined }[] = [];
    const answer = await assetFlagsOf(
      "https://hum.example.test",
      "t0ken",
      ASSET,
      {
        fetch: async (url, init) => {
          seen.push({
            url,
            auth: (init.headers as Record<string, string>).authorization,
          });
          return new Response(
            JSON.stringify({ flags: [], kept_photos: [PHOTO] }),
            { status: 200 },
          );
        },
      },
    );
    assert.deepEqual(answer, {
      kind: "ok",
      value: { flags: [], kept_photos: [PHOTO] },
    });
    assert.deepEqual(seen, [
      {
        url: `https://hum.example.test/api/assets/${ASSET}/flags`,
        auth: "Bearer t0ken",
      },
    ]);
    const garbled = await assetFlagsOf("https://hum.example.test", "t", ASSET, {
      fetch: async () => new Response("{}", { status: 200 }),
    });
    assert.equal(garbled.kind, "unreachable");
  });

  it("reads a kept photo through Hum's checked route, never with a token over plain http", () => {
    assert.deepEqual(
      flagPhotoSource("https://hum.example.test", "t0ken", PHOTO, false),
      {
        uri: `https://hum.example.test/api/flag-photos/${PHOTO}`,
        headers: { authorization: "Bearer t0ken" },
      },
    );
    assert.equal(
      flagPhotoSource("http://hum.example.test", "t0ken", PHOTO, false),
      null,
    );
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

describe("Scan a location label in the flag form", () => {
  const places = [{ id: LINE }];
  const line = {
    kind: "location" as const,
    id: LINE,
    name: "Line 2",
    code: "LOC-0001",
  };

  it("fills Location only from a location label at the form's site that the form offers", () => {
    assert.deepEqual(
      locationFromScan({ outcome: "open", record: line }, places),
      { kind: "fill", locationId: LINE },
    );
  });

  it("leaves the location unchanged with one message for anything else", () => {
    const other = "2a3b4c5d-6e7f-4809-91a2-b3c4d5e6f708";
    for (const scan of [
      // An asset label at this site.
      {
        outcome: "open" as const,
        record: { ...line, kind: "asset" as const },
      },
      // A location this form can't offer (removed or not on this phone).
      { outcome: "open" as const, record: { ...line, id: other } },
      // A location label from another site.
      { outcome: "switch" as const, site_id: other, record: line },
      { outcome: "no_access" as const },
      { outcome: "unknown" as const },
      { outcome: "offline_miss" as const },
      { outcome: "needs_review" as const },
      { outcome: "not_hum" as const, text: "https://example.com/x" },
      {
        outcome: "ask_server" as const,
        ref: { kind: "location" as const, id: LINE },
      },
    ])
      assert.deepEqual(locationFromScan(scan, places), { kind: "message" });
  });

  it("offers only this site's locations under Type code", () => {
    const other = "2a3b4c5d-6e7f-4809-91a2-b3c4d5e6f708";
    const found = [
      { site_id: SITE, record: line },
      { site_id: SITE, record: { ...line, kind: "asset" as const } },
      { site_id: other, record: line },
      { site_id: SITE, record: { ...line, id: other } },
    ];
    assert.deepEqual(locationMatches(found, SITE, places), [found[0]]);
  });

  it("says so plainly, naming the site", () => {
    assert.equal(
      flagCopy.scanNotLocation("Home Plant"),
      "That isn’t a location label at Home Plant. The location didn’t change.",
    );
    assert.equal(flagCopy.scanLocation, "Scan a location label");
  });
});

describe("the one-time flag tip on an asset page", () => {
  const server = "https://hum.example.com";
  const kv = (): KeyValue & { data: Map<string, string> } => {
    const data = new Map<string, string>();
    return {
      data,
      get: (key) => data.get(key) ?? null,
      set: (key, value) => {
        data.set(key, value);
      },
    };
  };
  const anchor = { onAssetPage: true, slotIsFlag: true, covered: false };

  it("shows the first time a person sees the flag FAB on an asset page, then never again", () => {
    const file = kv();
    const memory = flagTipMemory(file, { server, personId: ME.id });
    assert.equal(flagTipShows({ ...anchor, seen: memory.seen() }), true);
    memory.markSeen();
    assert.equal(flagTipShows({ ...anchor, seen: memory.seen() }), false);
    // Read again, as on the next launch.
    assert.equal(flagTipMemory(file, { server, personId: ME.id }).seen(), true);
  });

  it("is kept per person and server", () => {
    const file = kv();
    flagTipMemory(file, { server, personId: ME.id }).markSeen();
    assert.equal(
      flagTipMemory(file, {
        server,
        personId: "7e6d5c4b-3a29-4180-9f7e-6d5c4b3a2918",
      }).seen(),
      false,
    );
    assert.equal(
      flagTipMemory(file, {
        server: "https://other.example.com",
        personId: ME.id,
      }).seen(),
      false,
    );
    assert.notEqual(
      tipFileName(server, ME.id),
      tipFileName(server, "7e6d5c4b-3a29-4180-9f7e-6d5c4b3a2918"),
    );
    assert.match(tipFileName(server, ME.id), /^hum-tips-[0-9a-f]{8}-/);
  });

  it("shows only on an asset page whose primary slot is the flag, with nothing over it", () => {
    for (const change of [
      { onAssetPage: false },
      { slotIsFlag: false },
      { covered: true },
    ])
      assert.equal(flagTipShows({ ...anchor, ...change, seen: false }), false);
  });

  it("an unreadable entry counts as not seen", () => {
    const file = kv();
    file.set("flag-tip", "{not json");
    assert.equal(
      flagTipMemory(file, { server, personId: ME.id }).seen(),
      false,
    );
  });

  it("reads the approved tip copy", () => {
    assert.equal(flagCopy.flagNotInHum, "Flag equipment that isn’t in Hum");
    assert.equal(
      flagCopy.tipBody("Filler F-3", "Line 2"),
      "For example, a part of Filler F-3 that isn’t listed. The flag opens with Filler F-3 and Line 2 filled in.",
    );
    assert.ok(
      designMd.includes(
        "`For example, a part of <asset> that isn't listed. The flag opens with <asset> and <location> filled in.`",
      ),
    );
    assert.equal(flagCopy.view, "View");
  });
});
