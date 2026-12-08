// The development build's JSX runtime, with the same props pass as
// `./jsx-runtime.ts` (#547).
import * as runtime from "react/jsx-dev-runtime";
import { withSpoken } from "./spoken.ts";

export type { JSX } from "react/jsx-dev-runtime";
export const Fragment = runtime.Fragment;

export const jsxDEV: typeof runtime.jsxDEV = (
  type,
  props,
  key,
  isStatic,
  source,
  self,
) =>
  runtime.jsxDEV(
    type,
    withSpoken(type, props as Record<string, unknown>),
    key,
    isStatic,
    source,
    self,
  );
