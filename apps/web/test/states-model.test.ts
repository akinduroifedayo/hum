import assert from "node:assert/strict";
import { describe, it } from "node:test";

// DESIGN.md Empty, Loading, Error and Offline (#664, #661, #677): which
// body a load failure gives, and what a first load shows.

type Model = {
  loadFailureBody: (
    online: boolean,
    failure?: { error: string },
  ) => "server" | "offline";
  firstLoadView: (input: {
    loaded: boolean;
    failed: boolean;
    online: boolean;
  }) => "skeleton" | "failed" | "ready";
};

async function model(): Promise<Model> {
  const module = (await import("../src/states-model.ts").catch(
    () => ({}),
  )) as Partial<Model>;
  assert.equal(
    typeof module.loadFailureBody,
    "function",
    "exports loadFailureBody",
  );
  assert.equal(
    typeof module.firstLoadView,
    "function",
    "exports firstLoadView",
  );
  return module as Model;
}

describe("load failure body (#664, #677)", () => {
  it("says the server failed when Hum answered with an error", async () => {
    const { loadFailureBody } = await model();
    assert.equal(loadFailureBody(true), "server");
  });

  it("says to connect only while the device is offline", async () => {
    const { loadFailureBody } = await model();
    assert.equal(loadFailureBody(false), "offline");
  });

  it("takes the connection, not the last failure, so an online no_connection keeps Try again", async () => {
    const { loadFailureBody } = await model();
    // Offline hides Try again and waits for the online event, which never
    // comes while the browser is already online (#722 verifier).
    assert.equal(loadFailureBody.length, 1);
  });
});

describe("first load view (#661)", () => {
  it("shows the skeleton only while the first load runs online", async () => {
    const { firstLoadView } = await model();
    assert.equal(
      firstLoadView({ loaded: false, failed: false, online: true }),
      "skeleton",
    );
    assert.equal(
      firstLoadView({ loaded: true, failed: false, online: true }),
      "ready",
    );
    assert.equal(
      firstLoadView({ loaded: true, failed: false, online: false }),
      "ready",
    );
  });

  it("never shows a skeleton offline: nothing loaded offline is the load error view", async () => {
    const { firstLoadView } = await model();
    assert.equal(
      firstLoadView({ loaded: false, failed: false, online: false }),
      "failed",
    );
    assert.equal(
      firstLoadView({ loaded: false, failed: true, online: true }),
      "failed",
    );
  });
});
