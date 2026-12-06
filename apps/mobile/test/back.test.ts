import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createBackStack } from "../src/shell/back.ts";

/** Records which screen took each Back. */
function screens() {
  const pressed: string[] = [];
  return { pressed, onBack: (name: string) => () => pressed.push(name) };
}

describe("Android Back", () => {
  it("goes to the system when no screen answers it", () => {
    assert.equal(createBackStack().back(), false);
  });

  it("stays with a child when its parent adds its handler again (#192)", () => {
    const stack = createBackStack();
    const { pressed, onBack } = screens();
    const sites = stack.place();
    const form = stack.place();
    const removeSites = stack.open(sites, onBack("sites"));
    const removeForm = stack.open(form, onBack("form"));
    // The parent's effect ran again with a new callback, after the child's.
    removeSites();
    stack.open(sites, onBack("sites again"));

    assert.equal(stack.back(), true);
    assert.deepEqual(pressed, ["form"]);

    removeForm();
    assert.equal(stack.back(), true);
    assert.deepEqual(pressed, ["form", "sites again"]);
  });

  it("stays with a child whose handler was added before its parent's (#246)", () => {
    // A parent and child that open together: React runs the child's effect
    // first, but the parent rendered first and took the lower place.
    const stack = createBackStack();
    const { pressed, onBack } = screens();
    const types = stack.place();
    const type = stack.place();
    stack.open(type, onBack("type"));
    stack.open(types, onBack("types"));

    stack.back();
    assert.deepEqual(pressed, ["type"]);
  });

  it("keeps a screen opened over the asset page on top as the page re-renders", () => {
    const stack = createBackStack();
    const { pressed, onBack } = screens();
    const assets = stack.place();
    let removeAssets = stack.open(assets, onBack("assets"));
    const sites = stack.place();
    stack.open(sites, onBack("sites"));
    for (let render = 0; render < 3; render++) {
      removeAssets();
      removeAssets = stack.open(assets, onBack("assets"));
    }

    stack.back();
    assert.deepEqual(pressed, ["sites"]);
  });

  it("returns Back to the system once every screen closed", () => {
    const stack = createBackStack();
    const { pressed, onBack } = screens();
    const remove = stack.open(stack.place(), onBack("scan"));
    remove();
    assert.equal(stack.back(), false);
    assert.deepEqual(pressed, []);
  });
});
