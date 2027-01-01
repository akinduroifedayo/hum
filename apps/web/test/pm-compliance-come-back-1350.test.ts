import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { mount, type Props, unmountAll } from "./drive-component.ts";

const { usePmCompliance, placeAsk } = await import(
  "../src/reports/usePmCompliance.ts"
);

const totals = {
  due: 0,
  left_out: 0,
  rate: null,
  counts: {
    on_time: 0,
    early: 0,
    late: 0,
    overdue: 0,
    skipped: 0,
    paused: 0,
    switched_off: 0,
  },
  shares: {
    on_time: null,
    early: null,
    late: null,
    overdue: null,
    skipped: null,
  },
};
const answer = {
  range: { from: "2026-11-13", to: "2026-12-12", today: "2026-12-12" },
  site: {
    ...totals,
    target: null,
    state: "no_data",
    more_on_time_needed: null,
  },
  crews: [],
  assets: [],
  switched_off: { pms: 0, cycles: 0, list: [] },
  assets_with_cycles: 0,
  definition: { metric: "", target: null, route: "" },
};
const cycles = {
  range: answer.range,
  number: "due",
  target: null,
  definition: answer.definition,
  cycles: [],
};
const scope = { number: "due", group: { kind: "site" } } as const;
const left = { list: null, cycles: { scope, count: 4 } };

/** The report's state while the page is on another page, then back on it. */
async function report() {
  let site = "s1";
  let active = true;
  let pmc = {} as ReturnType<typeof usePmCompliance>;
  const onSignedOut = () => {};
  const drawn = mount(() => {
    pmc = usePmCompliance({
      may: true,
      siteId: site,
      personId: "p1",
      accessKey: "me",
      mayExcept: true,
      active,
      online: true,
      onSignedOut,
    });
    return null;
  }, {});
  const settle = async () => {
    for (let turn = 0; turn < 5; turn++) {
      drawn.tree();
      await new Promise((done) => setTimeout(done));
    }
    drawn.tree();
  };
  const to = async (next: Props) => {
    site = next.site ?? site;
    active = next.active ?? active;
    drawn.update({});
    await settle();
  };
  await settle();
  assert.ok(pmc.report, "the numbers arrived");
  pmc.place.current = {
    ...pmc.place.current,
    ask: placeAsk(pmc.report),
    sheet: { state: left, opener: null, cycle: null },
  };
  await to({ active: false });
  return {
    to,
    async back() {
      await to({ active: true });
      pmc.comeBack();
      drawn.tree();
      return pmc.sheet;
    },
    async choose(days: 90) {
      pmc.choose({ kind: "days", days });
      await settle();
    },
  };
}

describe("coming back to the cycle list a record opened from (#1350)", () => {
  const { fetch } = globalThis;
  beforeEach(() => {
    globalThis.fetch = async (path) =>
      Response.json(
        String(path).includes("/pm-compliance/cycles") ? cycles : answer,
      );
  });
  afterEach(() => {
    unmountAll();
    globalThis.fetch = fetch;
  });

  it("opens it again on the same report", async () => {
    const sheet = await (await report()).back();
    assert.deepEqual(sheet?.cycles?.scope, scope);
    assert.equal(sheet?.cycles?.count, 4);
  });

  it("does not open it on another site's report", async () => {
    const pmc = await report();
    await pmc.to({ site: "s2" });
    assert.equal(await pmc.back(), null);
  });

  it("does not open it on other dates", async () => {
    const pmc = await report();
    await pmc.to({ active: true });
    await pmc.choose(90);
    assert.equal(await pmc.back(), null);
  });
});
