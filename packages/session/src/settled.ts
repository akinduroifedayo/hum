import { isObject } from "./parse.ts";

/** The same text for the same value, whatever order its keys were stored in. */
export const settled = (value: unknown): string | undefined =>
  JSON.stringify(value, (_key, each: unknown) =>
    isObject(each)
      ? Object.fromEntries(
          Object.entries(each).sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : each,
  );
