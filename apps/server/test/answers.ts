import assert from "node:assert/strict";

export const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The error a refused call named. Fails the test when the body isn't a refusal. */
export function refusalOf(body: unknown): string {
  assert.ok(
    isObject(body) && typeof body.error === "string",
    `not a refusal: ${JSON.stringify(body)}`,
  );
  return body.error;
}
