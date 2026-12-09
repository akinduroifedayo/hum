import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as tokens from "@hum/tokens";
import ts from "typescript";
import type { Node } from "yoga-layout";
import * as layout from "../src/shell/layout.ts";
import { type SyncPill, type SyncState, syncPill } from "../src/shell/sync.ts";
import * as backStep from "../src/sites/back-step.ts";
import { bar } from "../src/sites/copy.ts";
import { box, flat, type Style, stylesOf, text } from "./yoga-style.ts";

// Renders a bar component as shipped, hooks and all, and lays the elements it
// returns out in Yoga with the files' own stylesheets. Each component's
// source is compiled from `src/<file>`; React, React Native and the shell's
// hooks are small stand-ins. onLayout handlers get Yoga's widths, and the bar
// renders again with the state they set: frame 0 is what the phone draws
// before any onLayout, the last frame what it settles on.
//
// Leaves it can't draw: `Icon` is a square, and text is as wide as
// `advance` in yoga-style.ts makes it: glyph by glyph, not uniform, so a
// guess at a flat ratio can fall short where measured text can't.

const element = Symbol("element");
interface Element {
  [element]: true;
  type: unknown;
  props: Record<string, unknown> & { children?: unknown };
}

/** A JSX element, as `React.createElement` would make it. */
export const h = (type: unknown, props: Record<string, unknown> = {}) => ({
  [element]: true,
  type,
  props: { children: [], ...props },
});

const src = (file: string) =>
  readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");

const parsed = new Map<string, Map<string, ts.Node>>();

/** Module-level functions of `file`, by name; each file is parsed once. */
function functionsOf(file: string): Map<string, ts.Node> {
  const had = parsed.get(file);
  if (had) return had;
  const tree = ts.createSourceFile(
    file,
    src(file),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const found = new Map<string, ts.Node>();
  for (const statement of tree.statements)
    if (ts.isFunctionDeclaration(statement) && statement.name)
      found.set(statement.name.text, statement);
  parsed.set(file, found);
  return found;
}

const emitted = new Map<string, string>();
/** A function's source as plain JS; each is transpiled once. */
function transpiled(key: string, node: ts.Node) {
  let js = emitted.get(key);
  if (js === undefined) {
    js = ts
      .transpileModule(`(${node.getText().replace(/^export /, "")})`, {
        fileName: "bar.tsx",
        compilerOptions: {
          target: ts.ScriptTarget.ES2022,
          jsx: ts.JsxEmit.React,
        },
      })
      .outputText.replace(/^"use strict";/, "")
      .trim()
      .replace(/;$/, "");
    emitted.set(key, js);
  }
  return js;
}

const styled = new Map<string, Record<string, Style>>();
const stylesIn = (file: string) => {
  if (!styled.has(file)) styled.set(file, stylesOf(file));
  return styled.get(file) as Record<string, Style>;
};

export interface World {
  platform: "ios" | "android";
  fontScale: number;
  width: number;
  sync: SyncState;
  /** The pill's words in another language, in place of `sync`'s. */
  pill?: SyncPill;
  /** Where a screen reader's focus was moved to, in order. */
  focus?: unknown[];
}

/** One render's hooks: state kept across renders, in call order. */
class Hooks {
  states: unknown[] = [];
  at = 0;
  useState = (init: unknown) => {
    const k = this.at++;
    if (!(k in this.states))
      this.states[k] = typeof init === "function" ? init() : init;
    const set = (next: unknown) => {
      this.states[k] = typeof next === "function" ? next(this.states[k]) : next;
    };
    return [this.states[k], set];
  };
  /** Effects due after this render, run as it commits. */
  due: (() => void)[] = [];
  useEffect = (run: () => void, deps: unknown[]) => {
    const k = this.at++;
    const was = this.states[k] as unknown[] | undefined;
    if (was && deps.every((d, i) => Object.is(d, was[i]))) return;
    this.states[k] = deps;
    this.due.push(run);
  };
  useRef = (init: unknown) => {
    const k = this.at++;
    if (!(k in this.states)) this.states[k] = { current: init };
    return this.states[k];
  };
}

const files = [
  "sites/ui.tsx",
  "locations/AssetsTab.tsx",
  "shell/PhoneShell.tsx",
  "shell/parts.tsx",
];

function compiler(
  world: World,
  hooks: Hooks,
  extra: Record<string, unknown> = {},
) {
  const compiled = new Map<string, unknown>();
  const owner = new Map<string, string>();
  const sources = new Map<string, Map<string, ts.Node>>();
  for (const file of files) {
    const fns = functionsOf(file);
    sources.set(file, fns);
    for (const name of fns.keys()) if (!owner.has(name)) owner.set(name, file);
  }
  const shell = {
    colors: new Proxy({}, { get: () => "#000" }),
    platform: world.platform,
    fontScale: world.fontScale,
    scheme: "light",
  };
  const fakes: Record<string, unknown> = {
    ...tokens,
    ...layout,
    ...backStep,
    bar,
    syncPill: (state: SyncState) => world.pill ?? syncPill(state),
    showFullLabel: undefined,
    spokenText: (s: unknown) => s,
    useState: hooks.useState,
    useRef: hooks.useRef,
    useEffect: hooks.useEffect,
    findNodeHandle: (host: unknown) => host ?? null,
    AccessibilityInfo: {
      setAccessibilityFocus: (node: unknown) => world.focus?.push(node),
    },
    // Read live, so a mounted bar sees the text size change.
    useShell: () => ({ ...shell, fontScale: world.fontScale }),
    useShellStatus: () => ({ sync: world.sync }),
    useSafeWidth: () => world.width,
    useWindowDimensions: () => ({ width: world.width, height: 800 }),
    useTopInset: () => 0,
    assetCopy: { actions: "More" },
    View: "View",
    Press: "Press",
    Pressable: "Pressable",
    HumText: "HumText",
    Icon: "Icon",
    Inert: "Inert",
    StyleSheet: {
      absoluteFill: { position: "absolute", left: 0, top: 0 },
      hairlineWidth: 0.5,
    },
    ...extra,
  };
  const get = (file: string, name: string): unknown => {
    const key = `${file}#${name}`;
    if (compiled.has(key)) return compiled.get(key);
    // A screen's own file, compiled on demand; the bar files keep first claim
    // on a name.
    if (!sources.has(file)) sources.set(file, functionsOf(file));
    const node = sources.get(file)?.get(name);
    assert.ok(node, `${file}: no function ${name}`);
    const js = transpiled(key, node);
    const styles = stylesIn(file);
    const names = new Proxy(fakes, {
      has: (_, k) => typeof k === "string" && !(k in globalThis),
      get: (target, k) => {
        if (typeof k !== "string") return undefined;
        if (k === "React")
          return {
            createElement: (
              type: unknown,
              props: object | null,
              ...children: unknown[]
            ) => ({ [element]: true, type, props: { ...props, children } }),
          };
        if (k === "styles") return styles;
        if (k in target) return target[k];
        const home = sources.get(file)?.has(k) ? file : owner.get(k);
        if (home) return get(home, k);
        assert.fail(`render-bar: ${file} uses ${k}, which has no stand-in`);
      },
    });
    const fn = new Function("names", `with (names) { return ${js}; }`)(names);
    compiled.set(key, fn);
    return fn;
  };
  return get;
}

export interface Drawn {
  root: Node;
  /** Every element drawn, with its Yoga node, components included. */
  parts: {
    type: unknown;
    props: Record<string, unknown>;
    node: Node;
    /** The nodes drawn inside it. */
    kids: Node[];
    /**
     * Where React would find it: each ancestor's type and its key, or its
     * place among its siblings. React keeps an element's host instance (and
     * a screen reader's focus on it) only while this stays the same.
     */
    path: string;
  }[];
}

const flatStyle = (style: unknown): Style[] =>
  Array.isArray(style)
    ? style.flatMap(flatStyle)
    : style && typeof style === "object"
      ? [style as Style]
      : [];

const words = (children: unknown): string =>
  Array.isArray(children)
    ? children.map(words).join("")
    : typeof children === "string" || typeof children === "number"
      ? String(children)
      : "";

const typeName = (type: unknown) =>
  typeof type === "function" ? type.name : String(type);

function draw(
  world: World,
  el: unknown,
  parts: Drawn["parts"],
  at = "",
): Node[] {
  if (Array.isArray(el))
    return el.flatMap((e, i) => {
      const key =
        e && typeof e === "object" && element in e
          ? (e as Element).props.key
          : undefined;
      return draw(
        world,
        e,
        parts,
        `${at}[${key === undefined || key === null ? i : `key=${String(key)}`}]`,
      );
    });
  if (!el || typeof el !== "object" || !(element in el)) return [];
  const { type, props } = el as Element;
  const path = `${at}/${typeName(type)}`;
  let inside: Node[] = [];
  const kids = () => {
    inside = draw(world, props.children, parts, path);
    return inside;
  };
  // A context provider: no host view of its own.
  if (type === "Inert") return kids();
  let node: Node;
  if (typeof type === "function") {
    const out = draw(world, type(props), parts, `${path}>`);
    assert.equal(out.length, 1, "a component draws one root");
    node = out[0] as Node;
  } else if (type === "View" || type === "Press" || type === "Pressable")
    node = box(flat(...flatStyle(props.style)), kids());
  else if (type === "Icon") {
    const size = (props.size as number | undefined) ?? 24;
    node = box({ width: size, height: size });
  } else if (type === "HumText") {
    const role = props.type as keyof (typeof tokens.nativeType)["ios"];
    const max = (props.maxScale as number | undefined) ?? world.fontScale;
    node = text(flat(...flatStyle(props.style)), {
      said: words(props.children),
      mono: Boolean(props.mono),
      size: tokens.nativeType[world.platform][role].size,
      scale: Math.min(world.fontScale, max),
      ...(props.lines ? { lines: 1 as const } : {}),
    }).node;
  } else assert.fail(`render-bar: no drawing for ${String(type)}`);
  // A host element's ref: the drawn element stands in for its native view.
  const ref = props.ref as { current: unknown } | undefined;
  if (typeof type !== "function" && ref && typeof ref === "object")
    ref.current = { host: path };
  parts.push({ type, props, node, kids: inside, path });
  return [node];
}

/**
 * Mounts `name` from `file` in a `world.width` wide screen. Each `show`
 * draws it with `props`, runs its effects, hands its onLayout handlers
 * Yoga's layout and draws again until the state stops changing, and returns
 * every frame: [0] before any onLayout. The mount keeps its state across
 * shows, as a component kept on screen while its props change does. As on
 * Fabric, a view gets onLayout when it first lays out and then only when its
 * layout changes (BaseViewEventEmitter drops an equal one). `extra` stands
 * in for names the drawn file imports that the bar files don't.
 */
export function mount(
  world: World,
  file: string,
  name: string,
  extra: Record<string, unknown> = {},
) {
  const hooks = new Hooks();
  const get = compiler(world, hooks, extra);
  const named = (n: string) =>
    get(files.find((f) => functionsOf(f).has(n)) ?? file, n);
  const sent = new Map<string, string>();
  return {
    show(
      props: (component: (name: string) => unknown) => Record<string, unknown>,
    ): Drawn[] {
      const frames: Drawn[] = [];
      for (let pass = 0; pass < 8; pass++) {
        hooks.at = 0;
        const parts: Drawn["parts"] = [];
        const [top] = draw(world, h(get(file, name), props(named)), parts);
        const root = box({ width: world.width }, [top as Node]);
        root.calculateLayout(world.width, undefined);
        frames.push({ root, parts });
        const before = JSON.stringify(hooks.states);
        for (const run of hooks.due.splice(0)) run();
        for (const part of parts) {
          const onLayout = part.props.onLayout;
          if (typeof onLayout !== "function") continue;
          const l = part.node.getComputedLayout();
          const layout = {
            x: l.left,
            y: l.top,
            width: l.width,
            height: l.height,
          };
          const said = JSON.stringify(layout);
          if (sent.get(part.path) === said) continue;
          sent.set(part.path, said);
          onLayout({ nativeEvent: { layout } });
        }
        if (JSON.stringify(hooks.states) === before) return frames;
      }
      assert.fail(`${name}: onLayout never settled`);
    },
  };
}

/** `mount` and one `show`. */
export const render = (
  world: World,
  file: string,
  name: string,
  props: (component: (name: string) => unknown) => Record<string, unknown>,
): Drawn[] => mount(world, file, name).show(props);
