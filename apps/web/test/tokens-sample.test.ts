import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buttonVariants,
  colorTokenNames,
  controlStates,
  primitives,
  radius,
  spacing,
  webType,
} from "@hum/tokens";
import { buildSample, pageForPath } from "../src/tokens-sample.ts";

describe("design token sample page", () => {
  const sample = buildSample();

  it("shows every colour, type style, radius and spacing step", () => {
    assert.deepEqual(
      sample.primitives.map((p) => p.name),
      Object.keys(primitives),
    );
    assert.deepEqual(
      sample.colors.map((c) => c.name),
      colorTokenNames,
    );
    assert.deepEqual(
      sample.type.map((t) => t.role),
      Object.keys(webType),
    );
    assert.deepEqual(
      sample.radii.map((r) => r.name),
      Object.keys(radius),
    );
    assert.deepEqual(
      sample.spacing.map((s) => s.name),
      Object.keys(spacing),
    );
  });

  it("shows every button variant in every state, and every input state", () => {
    assert.deepEqual(
      sample.buttons.map((b) => b.variant),
      [...buttonVariants],
    );
    for (const b of sample.buttons) {
      assert.deepEqual(b.states, controlStates.button);
    }
    assert.deepEqual(sample.inputs, controlStates.input);
  });

  it("lives at /tokens, beside the shell at / and the health check", () => {
    assert.equal(pageForPath("/tokens"), "tokens");
    assert.equal(pageForPath("/tokens/"), "tokens");
    assert.equal(pageForPath("/health"), "health");
    assert.equal(pageForPath("/"), "shell");
    assert.equal(pageForPath(""), "shell");
  });
});
