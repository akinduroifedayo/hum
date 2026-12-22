import assert from "node:assert/strict";
import { it } from "node:test";
import {
  type HomeLayoutNames,
  type HomeStart,
  openHome,
  openHomeLayout,
} from "../src/index.ts";

const NIGHTS = "60000000-0000-4000-8000-000000000001";
const DAYS = "60000000-0000-4000-8000-000000000002";
const GONE = "60000000-0000-4000-8000-000000000009";
const names: HomeLayoutNames = {
  layouts: [
    { id: DAYS, revision: 1, name: "Days" },
    { id: NIGHTS, revision: 1, name: "Nights" },
  ],
  starting: NIGHTS,
  phone_starting: null,
};
const separate = { ...names, phone_starting: { layout_id: DAYS } };
const team: HomeStart = {
  kind: "default",
  default: {
    id: "30000000-0000-4000-8000-000000000001",
    revision: 1,
    name: "Weekday start",
    summary: "Backlog first",
    audience: { level: "site" },
  },
};
const own = (id: string | null) => ({ kind: "own", view: openHomeLayout(id) });

it("opens the shared start on both surfaces", () => {
  for (const surface of ["web", "phone"] as const) {
    assert.deepEqual(openHome(team, names, null, surface), team);
    assert.deepEqual(openHome({ kind: "role" }, names, null, surface), {
      kind: "role",
    });
    assert.deepEqual(
      openHome({ kind: "own" }, names, null, surface),
      own(NIGHTS),
    );
  }
});

it("opens a phone's separate start over a default, and leaves web on it", () => {
  assert.deepEqual(openHome(team, separate, null, "phone"), own(DAYS));
  assert.deepEqual(openHome(team, separate, null, "web"), team);
  const original = { ...names, phone_starting: { layout_id: null } };
  assert.deepEqual(openHome(team, original, null, "phone"), own(null));
});

it("returns to the view left open, unless its layout is gone", () => {
  const left = { ...openHomeLayout(NIGHTS), folded: { [DAYS]: true } };
  for (const surface of ["web", "phone"] as const)
    assert.deepEqual(openHome(team, separate, left, surface), {
      kind: "own",
      view: left,
    });
  const gone = openHomeLayout(GONE);
  assert.deepEqual(openHome(team, separate, gone, "web"), team);
  assert.deepEqual(openHome(team, separate, gone, "phone"), own(DAYS));
});
