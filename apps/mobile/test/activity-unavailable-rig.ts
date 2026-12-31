import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// Runs a phone screen's shipped hooks without a screen (#1701): React's own
// state is stood in for, and what a .tsx draws with is left out.

type Slot = { value?: unknown; deps?: readonly unknown[]; stop?: unknown };
const real = createRequire(import.meta.url);
const internals =
  real("react").__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
export const settle = () =>
  new Promise<void>((resolve) => setImmediate(resolve));

/** Runs a hook as React would, a few turns at a time. */
export function running<Given>(hook: (given: Given) => void) {
  const slots: Slot[] = [];
  let at = 0;
  let due: (() => void)[] = [];
  const slot = (value: () => unknown): Slot => {
    const i = at++;
    slots[i] ??= { value: value() };
    return slots[i];
  };
  const same = (s: Slot, deps: readonly unknown[]) =>
    s.deps?.every((dep, i) => Object.is(dep, deps[i])) === true;
  const hooks = {
    useRef: (value: unknown) => slot(() => ({ current: value })).value,
    useState(initial: unknown) {
      const s = slot(() =>
        typeof initial === "function" ? initial() : initial,
      );
      return [
        s.value,
        (next: unknown) => {
          s.value = typeof next === "function" ? next(s.value) : next;
        },
      ];
    },
    useMemo(make: () => unknown, deps: readonly unknown[]) {
      const s = slot(() => undefined);
      if (!same(s, deps)) {
        s.value = make();
        s.deps = deps;
      }
      return s.value;
    },
    // Each turn runs the hook often enough to see a change.
    useSyncExternalStore: (_: unknown, get: () => unknown) => get(),
    useContext: (context: { _currentValue: unknown }) => context._currentValue,
    useEffect(run: () => unknown, deps: readonly unknown[]) {
      const s = slot(() => undefined);
      if (same(s, deps)) return;
      s.deps = deps;
      due.push(() => {
        if (typeof s.stop === "function") s.stop();
        s.stop = run();
      });
    },
  };
  const turn = async (given: Given) => {
    for (let turns = 0; turns < 4; turns++) {
      at = 0;
      due = [];
      const was = internals.H;
      internals.H = hooks;
      try {
        hook(given);
      } finally {
        internals.H = was;
      }
      for (const run of due) run();
      await settle();
      await settle();
    }
  };
  /** Its screen closed: every effect cleans up. */
  turn.close = () => {
    for (const s of slots) if (typeof s.stop === "function") s.stop();
  };
  return turn;
}

/** Stands in for whatever only draws: any name of it, called or read. */
const drawing: unknown = new Proxy(() => drawing, {
  get: (_, name) =>
    name === "__esModule" ? true : name === "then" ? undefined : drawing,
});
const loaded = new Map<string, object>();
/** A .tsx file's exports, with the .tsx files in `also` as shipped too. */
export function shipped(
  file: string,
  also: readonly string[] = [],
): Record<string, unknown> {
  const url = new URL(`../src/${file}`, import.meta.url);
  const had = loaded.get(url.href);
  if (had) return had as Record<string, unknown>;
  const module = { exports: {} as Record<string, unknown> };
  loaded.set(url.href, module.exports);
  const { outputText } = ts.transpileModule(readFileSync(url, "utf8"), {
    fileName: fileURLToPath(url),
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  });
  const from = createRequire(url);
  const load = (name: string): unknown => {
    if (name === "react" || name.startsWith("@hum/")) return from(name);
    if (!name.startsWith(".")) return drawing;
    if (name.endsWith(".ts"))
      try {
        return from(name);
      } catch {
        // It needs the phone itself (React Native), so it only draws.
        return drawing;
      }
    const path = new URL(`${name}.tsx`, url).href.split("/src/")[1] ?? "";
    return also.includes(path) ? shipped(path, also) : drawing;
  };
  new Function("require", "exports", "module", outputText)(
    load,
    module.exports,
    module,
  );
  return module.exports;
}
