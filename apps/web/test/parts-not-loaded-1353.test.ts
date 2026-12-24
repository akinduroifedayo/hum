import assert from "node:assert/strict";
import { after, afterEach, before, describe, it } from "node:test";
import { sampleSession } from "@hum/session";
import { partsCopy as words } from "../src/parts-copy.ts";
import { type Drawn, elements, mount, unmountAll } from "./drive-component.ts";

const { PartsPage } = await import("../src/parts/PartsPage.tsx");

const noop = () => {};
const settle = () => new Promise((done) => setImmediate(done));

const page = globalThis as { matchMedia?: unknown };
before(() => {
  page.matchMedia = () => ({ matches: false });
});
afterEach(unmountAll);
after(() => {
  delete page.matchMedia;
});

/** The headings Parts draws once the list has answered. */
async function headings(answer: unknown) {
  const never = () => new Promise(noop);
  const site = sampleSession.sites.find(
    (site) => site.code === sampleSession.currentSiteCode,
  );
  const mounted = mount(PartsPage as Drawn["type"], {
    siteId: site?.id,
    siteName: site?.name,
    session: sampleSession,
    api: {
      listParts: async () => answer,
      detail: never,
      listStorerooms: never,
    },
    online: true,
    notify: noop,
    onSignedOut: noop,
  });
  mounted.tree();
  await settle();
  return elements(mounted.tree())
    .filter((element) => element.type === "h2")
    .map((element) => element.props.children);
}

describe("Parts with no list to choose from (#1353)", () => {
  it("says the list failed once, with no prompt to choose from it", async () => {
    assert.deepEqual(
      await headings({ ok: false, error: { error: "internal" } }),
      [words.loadFailedTitle],
    );
  });

  it("has no prompt when the site has no parts", async () => {
    const drawn = await headings({ ok: true, value: { parts: [] } });
    assert.ok(!drawn.includes(words.selectPromptTitle));
  });
});
