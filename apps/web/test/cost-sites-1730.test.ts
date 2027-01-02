import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { type CostPlace, openingCostPlace } from "@hum/session/cost-page";
import {
  type CostReportRead,
  useCostReport,
} from "../src/reports/cost/useCostReport.ts";
import { mount, unmountAll } from "./drive-component.ts";

// The shell stays while the site changes, and the Cost page's choices with it.

const FIRST = "0c000000-0000-4000-8000-000000000001";
const SECOND = "0c000000-0000-4000-8000-000000000002";
const PUMP = "0d000000-0000-4000-8000-000000000001";
const FAN = "0d000000-0000-4000-8000-000000000002";
const onPump: Partial<CostPlace> = {
  asset: PUMP,
  location: FAN,
  view: "change",
  open: { by: "asset", key: PUMP },
  earlier: true,
};

function shellAt(
  siteId: string,
  opening: { siteId: string; place: CostPlace } | null = null,
) {
  let cost: CostReportRead | undefined;
  const page = mount(
    (at) => {
      cost = useCostReport({
        may: true,
        siteId: at.siteId,
        accessKey: "reader",
        seesLabour: true,
        active: false,
        online: false,
        opening,
        onSignedOut() {},
      });
      return null;
    },
    { siteId },
  );
  const now = () => {
    page.tree();
    assert.ok(cost);
    return cost;
  };
  return {
    now,
    open: (next: string) => {
      page.update({ siteId: next });
      return now();
    },
  };
}

describe("the Cost page when the site changes (#1730)", () => {
  afterEach(unmountAll);

  it("takes no filter, open row or way back to the next site", () => {
    const shell = shellAt(FIRST);
    shell.now().choose(onPump);
    shell.now().back.current = { record: PUMP, top: 300 };
    assert.equal(shell.now().place.asset, PUMP);

    const next = shell.open(SECOND);
    assert.deepEqual(next.place, openingCostPlace);
    assert.equal(next.back.current, null);
    assert.match(next.address, new RegExp(SECOND));
    assert.doesNotMatch(next.address, new RegExp(`${PUMP}|${FAN}|open=`));

    next.choose({ compare: false });
    assert.deepEqual(shell.now().place, {
      ...openingCostPlace,
      compare: false,
    });
  });

  it("keeps a link's choices for the site it names", () => {
    const place = { ...openingCostPlace, ...onPump };
    const shell = shellAt(FIRST, { siteId: SECOND, place });
    assert.deepEqual(shell.now().place, openingCostPlace);
    assert.deepEqual(shell.open(SECOND).place, place);
  });

  it("holds an arrival at another site until that site opens", () => {
    const shell = shellAt(FIRST);
    const place = { ...openingCostPlace, ...onPump };
    shell.now().arrive({ siteId: SECOND, place });
    assert.deepEqual(shell.now().place, openingCostPlace);
    assert.deepEqual(shell.open(SECOND).place, place);
  });
});
