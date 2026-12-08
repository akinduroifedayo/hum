// Hum's JSX runtime (#547): React's, with every element's props passed
// through `withSpoken` so ·-joined lines read well to screen readers.
// vite.config.ts and tsconfig.json point `jsxImportSource` here.
import * as runtime from "react/jsx-runtime";
import { withSpoken } from "./spoken.ts";

export type { JSX } from "react/jsx-runtime";
export const Fragment = runtime.Fragment;

export const jsx: typeof runtime.jsx = (type, props, key) =>
  runtime.jsx(type, withSpoken(type, props as Record<string, unknown>), key);

export const jsxs: typeof runtime.jsxs = (type, props, key) =>
  runtime.jsxs(type, withSpoken(type, props as Record<string, unknown>), key);
