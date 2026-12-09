import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as tokens from "@hum/tokens";
import ts from "typescript";
import type { Node } from "yoga-layout";
import * as layout from "../src/shell/layout.ts";
import { type SyncState, syncPill } from "../src/shell/sync.ts";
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
// Leaves it can't draw: `Icon` is a square, `BarPill` is `syncPillWidth`
// wide (the width the layout code budgets for it), text is 0.5em a glyph.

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

/** Module-level functions of `file`, by name. */
function functionsOf(file: string): Map<string, ts.Node> {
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
  return found;
}

export interface World {
  platform: "ios" | "android";
  fontScale: number;
  width: number;
  sync: SyncState;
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
}

const files = [
  "sites/ui.tsx",
  "locations/AssetsTab.tsx",
  "shell/PhoneShell.tsx",
];

function compiler(world: World, hooks: Hooks) {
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
    syncPill,
    spokenText: (s: unknown) => s,
    useState: hooks.useState,
    useShell: () => shell,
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
    BarPill: "BarPill",
    StyleSheet: { absoluteFill: {}, hairlineWidth: 0.5 },
  };
  const get = (file: string, name: string): unknown => {
    const key = `${file}#${name}`;
    if (compiled.has(key)) return compiled.get(key);
    const node = sources.get(file)?.get(name);
    assert.ok(node, `${file}: no function ${name}`);
    const js = ts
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
    const styles = stylesOf(file);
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

function draw(world: World, el: unknown, parts: Drawn["parts"]): Node[] {
  if (Array.isArray(el)) return el.flatMap((e) => draw(world, e, parts));
  if (!el || typeof el !== "object" || !(element in el)) return [];
  const { type, props } = el as Element;
  let inside: Node[] = [];
  const kids = () => {
    inside = draw(world, props.children, parts);
    return inside;
  };
  let node: Node;
  if (typeof type === "function") {
    const out = draw(world, type(props), parts);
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
      chars: words(props.children).length,
      size: tokens.nativeType[world.platform][role].size,
      scale: Math.min(world.fontScale, max),
      ...(props.lines ? { lines: 1 as const } : {}),
    }).node;
  } else if (type === "BarPill") {
    const p =
      (props.pill as ReturnType<typeof syncPill> | undefined) ??
      syncPill(world.sync);
    node = box({
      width: layout.syncPillWidth(
        world.platform,
        world.fontScale,
        props.fit === "full" ? p.label : p.word,
      ),
      height: layout.pill.height,
      flexShrink: 0,
    });
  } else assert.fail(`render-bar: no drawing for ${String(type)}`);
  parts.push({ type, props, node, kids: inside });
  return [node];
}

/**
 * Draws `name` from `file` with `props` in a `world.width` wide screen, then
 * hands its onLayout handlers Yoga's widths and draws again, until the state
 * stops changing. Returns every frame: [0] before any onLayout.
 */
export function render(
  world: World,
  file: string,
  name: string,
  props: (component: (name: string) => unknown) => Record<string, unknown>,
): Drawn[] {
  const hooks = new Hooks();
  const get = compiler(world, hooks);
  const frames: Drawn[] = [];
  for (let pass = 0; pass < 6; pass++) {
    hooks.at = 0;
    const parts: Drawn["parts"] = [];
    const named = (n: string) =>
      get(files.find((f) => functionsOf(f).has(n)) ?? file, n);
    const [top] = draw(world, h(get(file, name), props(named)), parts);
    const root = box({ width: world.width }, [top as Node]);
    root.calculateLayout(world.width, undefined);
    frames.push({ root, parts });
    const before = JSON.stringify(hooks.states);
    for (const part of parts) {
      const onLayout = part.props.onLayout;
      if (typeof onLayout !== "function") continue;
      const l = part.node.getComputedLayout();
      onLayout({
        nativeEvent: {
          layout: { x: l.left, y: l.top, width: l.width, height: l.height },
        },
      });
    }
    if (JSON.stringify(hooks.states) === before) return frames;
  }
  assert.fail(`${name}: onLayout never settled`);
}
