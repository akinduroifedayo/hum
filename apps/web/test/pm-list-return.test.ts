import assert from "node:assert/strict";
import { it, type TestContext } from "node:test";
import { sampleSession, withRole } from "@hum/session";
import { act, useState } from "react";
import { type Pms, usePms } from "../src/pms/usePms.ts";
import { mount } from "./client-root.ts";
import { PM_ID, pmDetail, pmRow, SITE } from "./pm-state-samples.ts";
import { ROUTE, routeAnswer, routePm } from "./routes-522-samples.ts";

async function register(t: TestContext) {
  const reads: string[] = [];
  let refused = false;
  let hold: Promise<void> | undefined;
  t.mock.method(globalThis, "fetch", async (path: string) => {
    const name = path.split("/").at(-1);
    const denied = refused;
    if (name === "pms" || name === "routes") {
      reads.push(name);
      await hold;
    }
    if (denied) return Response.json({ error: "not_found" }, { status: 404 });
    if (name === ROUTE) return Response.json(routeAnswer({ site_id: SITE }));
    if (name === PM_ID) return Response.json(pmDetail());
    if (name === "pm-tolerance")
      return Response.json({ pm_tolerance_share: 10 });
    return Response.json({
      pms: [pmRow()],
      routes: [routePm({ site_id: SITE })],
    });
  });
  const lookup = {
    list: async () =>
      ({ ok: false, error: { error: "no_connection" } }) as const,
  };
  const props = {
    session: withRole(sampleSession, "Planner"),
    siteId: SITE,
    assetsApi: lookup,
    locationsApi: lookup,
    onSignedOut: () => {},
  };
  let pms: Pms;
  let visit: (active: boolean) => void;
  let connect: (online: boolean) => void;
  const root = await mount(() => {
    const [active, setActive] = useState(true);
    const [online, setOnline] = useState(true);
    visit = setActive;
    connect = setOnline;
    pms = usePms({ ...props, active, online });
    return null;
  });
  t.after(async () => {
    await act(async () => root.unmount());
  });
  return {
    current: () => pms,
    reads,
    open: (id = PM_ID) => act(async () => pms.openPm(id)),
    back: () => act(async () => pms.openList()),
    visit: (active: boolean) => act(async () => visit(active)),
    offline: () => act(async () => connect(false)),
    refuse: () => {
      hold = undefined;
      refused = true;
    },
    delay: () => {
      let release!: () => void;
      hold = new Promise<void>((resolve) => {
        release = resolve;
      });
      return () => act(async () => release());
    },
  };
}

it("forgets both lists when access is lost on a record, even after late replies and offline Back", async (t) => {
  const page = await register(t);
  assert.equal(page.current().list.saved?.value.length, 1);
  assert.equal(page.current().routes.saved?.value.length, 1);
  await page.open();
  const release = page.delay();
  await act(async () => page.current().list.reload());
  await page.visit(false);
  page.refuse();
  await page.visit(true);
  assert.equal(page.current().detail.failed, "not_found");
  await release();
  await page.offline();
  await page.back();
  for (const read of [page.current().list, page.current().routes]) {
    assert.equal(read.saved, undefined);
    assert.equal(read.failed, "not_found");
  }
});

it("refreshes both lists once per online return and keeps authorized offline copies", async (t) => {
  const page = await register(t);
  for (const id of [PM_ID, ROUTE]) {
    page.reads.length = 0;
    await page.open(id);
    assert.ok(
      id === ROUTE ? page.current().route : page.current().detail.saved,
    );
    assert.deepEqual(page.reads, []);
    await page.back();
    assert.deepEqual(page.reads.sort(), ["pms", "routes"]);
  }
  await page.open();
  await page.visit(false);
  await page.offline();
  await page.visit(true);
  await page.back();
  assert.equal(page.current().list.saved?.value.length, 1);
  assert.equal(page.current().routes.saved?.value.length, 1);
});

it("does not show a saved register if the record was refused before either list answered", async (t) => {
  const page = await register(t);
  await page.open(ROUTE);
  await page.visit(false);
  page.refuse();
  const release = page.delay();
  await page.visit(true);
  assert.equal(page.current().detail.failed, "not_found");
  await page.offline();
  await page.back();
  await release();
  assert.equal(page.current().list.saved, undefined);
  assert.equal(page.current().routes.saved, undefined);
});

it("ignores earlier list successes arriving after a record refusal in the same visit", async (t) => {
  const page = await register(t);
  const release = page.delay();
  await act(async () => page.current().list.reload());
  page.refuse();
  await page.open();
  assert.equal(page.current().detail.failed, "not_found");
  await release();
  await page.offline();
  await page.back();
  assert.equal(page.current().list.saved, undefined);
  assert.equal(page.current().routes.saved, undefined);
});
