import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { creditedWords } from "@hum/session";
import * as tokens from "@hum/tokens";
import ts from "typescript";
import type { Node } from "yoga-layout";
import { fieldBox, fieldPadding } from "../src/auth/look.ts";
import { pmCopy } from "../src/pms/copy.ts";
import * as primitives from "../src/primitives.ts";
import * as layout from "../src/shell/layout.ts";
import * as pinnedBarSurface from "../src/shell/pinned-bar-surface.ts";
import {
  type SyncPill,
  type SyncState,
  shellSyncPill,
  syncPill,
} from "../src/shell/sync.ts";
import * as backStep from "../src/sites/back-step.ts";
import { bar, discard } from "../src/sites/copy.ts";
import { statusLook } from "../src/work-orders/status-color.ts";
import * as stepModel from "../src/work-orders/step-model.ts";
import { box, flat, frame, type Style, stylesOf, text } from "./yoga-style.ts";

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

/** An `extra` that draws a name as its own file ships it, over a stand-in. */
export const asShipped = Symbol("as shipped");

/** A context whose value reaches only what its provider draws, as in React. */
export const createContext = (current: unknown) => {
  const context = {
    current,
    Provider: {
      within: (value: unknown) => {
        const was = context.current;
        context.current = value;
        return () => {
          context.current = was;
        };
      },
    },
  };
  return context;
};

const src = (file: string) =>
  readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");

const parsed = new Map<string, Map<string, ts.Node>>();
/** What a file calls `x` in `import { x as y }`, by `y`. */
const aliases = new Map<string, Map<string, string>>();
/** The values of a file's module-level `const`s, by name. */
const constants = new Map<string, Map<string, ts.Expression>>();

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
  const renamed = new Map<string, string>();
  const values = new Map<string, ts.Expression>();
  for (const statement of tree.statements)
    if (ts.isFunctionDeclaration(statement) && statement.name)
      found.set(statement.name.text, statement);
    else if (ts.isImportDeclaration(statement)) {
      const names = statement.importClause?.namedBindings;
      if (names && ts.isNamedImports(names))
        for (const { name, propertyName } of names.elements)
          if (propertyName) renamed.set(name.text, propertyName.text);
    } else if (ts.isVariableStatement(statement))
      for (const { name, initializer } of statement.declarationList
        .declarations)
        if (initializer) values.set(name.getText(), initializer);
  parsed.set(file, found);
  aliases.set(file, renamed);
  constants.set(file, values);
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
  // A file with no `styles` (a hook's, say) draws nothing styled.
  if (!styled.has(file))
    styled.set(
      file,
      /\bstyles = StyleSheet\.create\(/.test(src(file)) ? stylesOf(file) : {},
    );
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
  /** The screen may draw nothing for now: its data isn't here yet, say. */
  mayBeEmpty?: boolean;
}

/** One component instance's hooks: state kept across renders, in call order. */
class Hooks {
  states: unknown[] = [];
  at = 0;
  /** Cleanups of this instance's effects, by hook slot. */
  cleanups: (() => void)[] = [];
  tree: Tree;
  constructor(tree: Tree) {
    this.tree = tree;
  }
  useState = (init: unknown) => {
    const k = this.at++;
    if (!(k in this.states))
      this.states[k] = typeof init === "function" ? init() : init;
    const set = (next: unknown) => {
      this.states[k] = typeof next === "function" ? next(this.states[k]) : next;
    };
    return [this.states[k], set];
  };
  useEffect = (run: () => (() => void) | undefined, deps?: unknown[]) => {
    const k = this.at++;
    const was = this.states[k] as unknown[] | undefined;
    if (deps && was && deps.every((d, i) => Object.is(d, was[i]))) return;
    this.states[k] = deps ?? [Symbol()];
    this.tree.due.push(() => {
      this.cleanups[k]?.();
      const cleanup = run();
      if (typeof cleanup === "function") this.cleanups[k] = cleanup;
      else delete this.cleanups[k];
    });
  };
  useRef = (init: unknown) => {
    const k = this.at++;
    if (!(k in this.states)) this.states[k] = { current: init };
    return this.states[k];
  };
  useMemo = (make: () => unknown, deps?: unknown[]) => {
    const k = this.at++;
    const was = this.states[k] as
      | { deps: unknown[]; value: unknown }
      | undefined;
    if (deps && was && deps.every((d, i) => Object.is(d, was.deps[i])))
      return was.value;
    const value = make();
    this.states[k] = { deps: deps ?? [], value };
    return value;
  };
  useCallback = (fn: unknown, deps?: unknown[]) => this.useMemo(() => fn, deps);
}

/**
 * Every mounted component instance, by its path: as in React, a component
 * keeps its state while its path (types and keys) stays the same, and loses
 * it, running its effects' cleanups, when the path goes.
 */
class Tree {
  instances = new Map<string, Hooks>();
  current: Hooks | null = null;
  seen = new Set<string>();
  /** Effects due after this render, run as it commits. */
  due: (() => void)[] = [];
  enter(path: string) {
    const was = this.current;
    let hooks = this.instances.get(path);
    if (!hooks) {
      hooks = new Hooks(this);
      this.instances.set(path, hooks);
    }
    hooks.at = 0;
    this.seen.add(path);
    this.current = hooks;
    return () => {
      this.current = was;
    };
  }
  /** Host refs set by this render, and by the one before. */
  refs = new Set<{ current: unknown }>();
  wasRefs = new Set<{ current: unknown }>();
  /** Unmounts every instance this render didn't draw, and, as React does,
   * empties the refs of host elements it no longer draws. */
  sweep() {
    for (const ref of this.wasRefs) if (!this.refs.has(ref)) ref.current = null;
    this.wasRefs = this.refs;
    this.refs = new Set();
    for (const [path, hooks] of this.instances)
      if (!this.seen.has(path)) {
        for (const cleanup of hooks.cleanups) cleanup?.();
        this.instances.delete(path);
      }
    this.seen.clear();
  }
  snapshot() {
    return JSON.stringify(
      [...this.instances].map(([p, h]) => [p, h.states]),
      // A timer kept in a ref draws nothing, and points back at itself.
      (_, v) => (v?.constructor?.name === "Timeout" ? undefined : v),
    );
  }
  private hooks() {
    assert.ok(this.current, "render-bar: a hook outside a component");
    return this.current;
  }
  useState = (init: unknown) => this.hooks().useState(init);
  useEffect = (run: () => (() => void) | undefined, deps?: unknown[]) =>
    this.hooks().useEffect(run, deps);
  useRef = (init: unknown) => this.hooks().useRef(init);
  useCallback = (fn: unknown, deps?: unknown[]) =>
    this.hooks().useCallback(fn, deps);
  useMemo = (make: () => unknown, deps?: unknown[]) =>
    this.hooks().useMemo(make, deps);
}

const files = [
  "sites/ui.tsx",
  "locations/AssetsTab.tsx",
  "shell/PhoneShell.tsx",
  "shell/parts.tsx",
  "shell/ui.tsx",
  "sites/ask-discard.ts",
  "sites/leave-form.ts",
];

/** The shared pieces screens draw. A screen's own files keep first claim on a name. */
const shared = [
  "shell/action-button.tsx",
  "work-orders/blocks.tsx",
  "work-orders/step-blocks.tsx",
  "work-orders/PartCards.tsx",
  "home/HomeParts.tsx",
  "work-orders/WorkOrderRow.tsx",
  "shell/window-leave.ts",
];

/** React's list helpers: a flat array, with nothing for null and false. */
const Children = {
  toArray: (c: unknown): unknown[] =>
    Array.isArray(c) ? c.flatMap(Children.toArray) : c ? [c] : [],
};

/** Whether a sheet has slid away and is closing: too late to ask anything. */
export const sheetLeaving = { now: false };

/**
 * A sheet is up as soon as it is drawn, and gone as soon as it is closed:
 * `sheet-motion.test.ts` has the slide itself.
 */
const stillSheet = {
  useSheetMotion: () => ({
    modal: { animationType: "fade" },
    leave: (then: () => void) => {
      sheetLeaving.now = true;
      try {
        then();
      } finally {
        sheetLeaving.now = false;
      }
    },
  }),
  SheetScrim: ({ label, onPress }: { label?: string; onPress?: unknown }) =>
    label
      ? h("Press", { label, onPress })
      : onPress
        ? h("Pressable", { accessible: false, onPress })
        : null,
  SheetCard: ({ motion: _, below: __, ...card }: Record<string, unknown>) =>
    h("View", { accessibilityViewIsModal: true, ...card }),
};

function compiler(
  world: World,
  hooks: Tree,
  extra: Record<string, unknown> = {},
  more: string[] = [],
) {
  const compiled = new Map<string, unknown>();
  const owner = new Map<string, string>();
  const sources = new Map<string, Map<string, ts.Node>>();
  for (const file of [...files, ...more, ...shared]) {
    const fns = functionsOf(file);
    sources.set(file, fns);
    for (const name of fns.keys()) if (!owner.has(name)) owner.set(name, file);
  }
  const shell = {
    colors: new Proxy({}, { get: () => "#000" }),
    platform: world.platform,
    fontScale: world.fontScale,
    scheme: "light",
    motion: tokens.motionFor(false),
  };
  const fakes: Record<string, unknown> = {
    ...tokens,
    ...layout,
    ...primitives,
    ...stepModel,
    fieldBox,
    fieldPadding,
    statusLook,
    Children,
    isValidElement: (c: unknown) => typeof c === "object" && c !== null,
    Fragment: "Fragment",
    TextScaleCap: { Provider: (p: { children: unknown }) => p.children },
    ...pinnedBarSurface,
    ...backStep,
    bar,
    discard,
    pmCopy,
    Keyboard: { dismiss: () => {} },
    syncPill: (state: SyncState) => world.pill ?? syncPill(state),
    shellSyncPill: (state: SyncState) => world.pill ?? shellSyncPill(state),
    showFullLabel: undefined,
    spokenText: (s: unknown) => s,
    findNodeHandle: (host: unknown) => host ?? null,
    // A field tells its page when it is in use: here no page listens.
    RevealField: {
      current: () => {},
      Provider: (p: { children: unknown }) => p.children,
    },
    BarInPlaceOfTabs: { current: () => {} },
    systemWindows: new Set(),
    inSystemWindow: (open: () => unknown) => open(),
    createContext,
    useContext: (context: { current: unknown }) => context.current,
    AccessibilityInfo: {
      setAccessibilityFocus: (node: unknown) => world.focus?.push(node),
    },
    useState: hooks.useState,
    useRef: hooks.useRef,
    useEffect: hooks.useEffect,
    // Effects run as the render commits, so a layout effect is one too.
    useLayoutEffect: hooks.useEffect,
    useImperativeHandle: (
      ref: { current: unknown } | undefined,
      make: () => unknown,
    ) =>
      hooks.useEffect(() => {
        if (!ref) return;
        ref.current = make();
        return () => {
          ref.current = null;
        };
      }),
    useCallback: hooks.useCallback,
    useMemo: hooks.useMemo,
    useReducer: <S, A>(reduce: (state: S, action: A) => S, init: S) => {
      const [state, set] = hooks.useState(init) as [
        S,
        (next: (old: S) => S) => void,
      ];
      return [state, (action: A) => set((old) => reduce(old, action))];
    },
    // Read live, so a mounted bar sees the text size or platform change.
    useShell: () => ({
      ...shell,
      platform: world.platform,
      type: tokens.phoneType[world.platform],
      fontScale: world.fontScale,
    }),
    useDisclosure: (open: boolean) => (open ? 1 : 0),
    useShellStatus: () => ({ sync: world.sync }),
    ...stillSheet,
    AppState: {
      currentState: "active",
      addEventListener: () => ({ remove() {} }),
    },
    // What is drawn is on the screen at once.
    // As with frames, what is drawn is on the screen at once.
    whenShown: (run: () => void) => {
      run();
      return () => {};
    },
    requestAnimationFrame: (run: () => void) => {
      run();
      return 0;
    },
    cancelAnimationFrame: () => {},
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
    ActivityIndicator: () => h("View", { style: { width: 20, height: 20 } }),
    StyleSheet: {
      absoluteFill: { position: "absolute", left: 0, top: 0 },
      hairlineWidth: 0.5,
      flatten: flat,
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
            ) => ({
              [element]: true,
              type,
              // As React passes them: one child as itself, not in an array.
              props: {
                ...props,
                ...(children.length === 0
                  ? {}
                  : {
                      children: children.length === 1 ? children[0] : children,
                    }),
              },
            }),
            Fragment: "Fragment",
          };
        if (k === "styles") return styles;
        if (k in target && target[k] !== asShipped) return target[k];
        const own = sources.get(file)?.has(k);
        // A name the file gave an import is that import, whoever else has a
        // part called the same.
        const real = own ? undefined : aliases.get(file)?.get(k);
        if (real && real in target) return target[real];
        const from = real && owner.get(real);
        if (from) return get(from, real);
        const home = own ? file : owner.get(k);
        if (home) return get(home, k);
        // Last, a value written at the top of the file itself.
        const value = constants.get(file)?.get(k);
        if (value) {
          const held = `${file}#${k}`;
          if (!compiled.has(held))
            compiled.set(
              held,
              new Function(
                "names",
                `with (names) { return ${transpiled(held, value)}; }`,
              )(names),
            );
          return compiled.get(held);
        }
        // The shell's own marks draw as shipped on any screen that uses them.
        if (k === "TickBox" || k === "ChosenMark")
          return get("shell/SiteSheet.tsx", k);
        // The keyboard is down, and a sheet's body scrolls as any other, in a
        // scene that draws neither file and says nothing else. What covers a
        // sheet draws what it holds.
        if (k === "useKeyboardShown") return () => false;
        if (k === "OverSheet")
          return ({ children }: { children: unknown }) => children;
        // Neither draws anything: they only hand insets on.
        if (k === "AppInsets" || k === "OwnInsets")
          return ({ children }: { children: unknown }) => children;
        if (k === "SheetScrollView" && "ScrollView" in target)
          return target.ScrollView;
        // The real one: it only joins text.
        if (k === "creditedWords") return creditedWords;
        // Nothing follows a person's words. A scene with a program's draws the file.
        if (k === "WordsBy")
          return ({ by }: { by: unknown }) => {
            assert.equal(by, undefined, "draw agents/WordsBy.tsx here");
            return null;
          };
        // A report by someone without staff access looks for nothing. A staff
        // member's scene draws the file.
        if (k === "useDraftMatches")
          return (access: unknown) => {
            assert.equal(
              access,
              undefined,
              "draw requests/SimilarRequests.tsx",
            );
            return { found: false, stretch: null, again: () => {} };
          };
        if (k === "SimilarHelp")
          return ({ access }: { access: unknown }) => {
            assert.equal(
              access,
              undefined,
              "draw requests/SimilarRequests.tsx",
            );
            return null;
          };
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
      : children && typeof children === "object" && element in children
        ? // Text nested in text: one run, as both platforms set it.
          words((children as Element).props.children)
        : "";

const typeName = (type: unknown) =>
  typeof type === "function" ? type.name : String(type);

/** Fabric's measure: a host's place in its parent, its size and its place. */
const measureOf =
  (node: Node) => (done: (...of: [number, number, number, number]) => void) => {
    const box = node.getComputedLayout();
    done(box.left, box.top, box.width, box.height);
  };

/**
 * Fabric's measureLayout: a host's frame from an ancestor host's top left.
 * Like LayoutableShadowNode::computeRelativeLayoutMetrics, a host that isn't
 * an ancestor (a sibling, say) gets only `fail` (#824 G1).
 */
const measureLayoutOf =
  (node: Node) =>
  (
    relative: { node: Node },
    done: (x: number, y: number, width: number, height: number) => void,
    fail?: () => void,
  ) => {
    // getParent answers a new wrapper each time; isAliasOf compares nodes.
    const same = (a: Node, b: Node) =>
      (a as Node & { isAliasOf(other: Node): boolean }).isAliasOf(b);
    let up: Node | null = node;
    while (up && !same(up, relative.node)) up = up.getParent();
    if (!up) {
      fail?.();
      return;
    }
    const from = frame(relative.node);
    const own = frame(node);
    done(own.x - from.x, own.y - from.y, own.width, own.height);
  };

/** The mount being drawn, whose instances the components' hooks use. */
let drawing: Tree | null = null;

const drawn = () => {
  assert.ok(drawing, "render-bar: a stand-in hook outside a mount");
  return drawing;
};

/** Hooks for a stand-in component a test passes in `extra`: React's, kept
 * on the mount being drawn like the shipped components' own. */
export const standInHooks = {
  useState: (init: unknown) => drawn().useState(init),
  useEffect: (run: () => (() => void) | undefined, deps?: unknown[]) =>
    drawn().useEffect(run, deps),
  useRef: (init: unknown) => drawn().useRef(init),
};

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
  if (type && typeof type === "object" && "within" in type) {
    const leave = (type as { within: (value: unknown) => () => void }).within(
      props.value,
    );
    try {
      return kids();
    } finally {
      leave();
    }
  }
  // Nor is a fragment: its children lay out in what holds it.
  if (type === "Fragment") return kids();
  let node: Node;
  if (typeof type === "function") {
    const leave = drawing?.enter(path);
    let drawn: unknown;
    try {
      drawn = type(props);
    } finally {
      leave?.();
    }
    const out = draw(world, drawn, parts, `${path}>`);
    // One that has nothing to say draws nothing, as in React.
    if (out.length === 0) return [];
    // Several roots lay out as a column here, whatever holds the component.
    node = out.length === 1 ? (out[0] as Node) : box({}, out);
  } else if (type === "View" || type === "Press" || type === "Pressable")
    node = box(flat(...flatStyle(props.style)), kids());
  else if (type === "Icon") {
    const size = (props.size as number | undefined) ?? 24;
    node = box({ width: size, height: size });
  } else if (type === "HumText") {
    const role = props.type as keyof (typeof tokens.nativeType)["ios"];
    // HumText's own cap: the caller's and a Barlow title's, the tighter one.
    const max =
      layout.capScale(
        props.maxScale as number | undefined,
        tokens.nativeTitleMaxScale(world.platform, role),
      ) ?? world.fontScale;
    // As HumText does: `text` is the size and weight, and `style` goes over it.
    node = text(flat(...flatStyle([props.text, props.style])), {
      said: words(props.children),
      mono: Boolean(props.mono),
      size:
        (props.text as tokens.PhoneTextStyle | undefined)?.fontSize ??
        tokens.nativeType[world.platform][role].size,
      scale: Math.min(world.fontScale, max),
      // A clamp holds its line; `"wrap"` at this size wraps (`linesAt`).
      ...(layout.linesAt(
        props.lines as layout.Lines | undefined,
        world.fontScale,
      ) !== undefined
        ? { lines: 1 as const }
        : {}),
    }).node;
  } else assert.fail(`render-bar: no drawing for ${String(type)}`);
  // A host element's ref: the drawn element stands in for its native view,
  // and carries its Yoga node, unlisted, so a stand-in can measure it. Its
  // measureLayout answers its frame from another host's, as Fabric's does.
  // The same view stays the same host from one draw to the next.
  const ref = props.ref as { current: unknown } | undefined;
  if (typeof type !== "function" && ref && typeof ref === "object") {
    const was = ref.current as { host?: string } | null;
    ref.current = Object.defineProperties(
      was?.host === path ? was : { host: path },
      {
        node: { value: node, configurable: true },
        measure: { value: measureOf(node), configurable: true },
        focus: { value: () => {}, configurable: true },
        measureLayout: { value: measureLayoutOf(node), configurable: true },
      },
    );
    drawing?.refs.add(ref);
  }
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
  /** More source files whose functions are drawn as shipped, after the bar
   * files: a screen's own hooks, say. */
  more: string[] = [],
) {
  const hooks = new Tree();
  const get = compiler(world, hooks, extra, more);
  const named = (n: string) =>
    get(
      [...files, file, ...more].find((f) => functionsOf(f).has(n)) ?? file,
      n,
    );
  const sent = new Map<string, string>();
  return {
    unmount: () => hooks.sweep(),
    show(
      props: (component: (name: string) => unknown) => Record<string, unknown>,
    ): Drawn[] {
      const frames: Drawn[] = [];
      for (let pass = 0; pass < 8; pass++) {
        const parts: Drawn["parts"] = [];
        drawing = hooks;
        let top: Node | undefined;
        try {
          [top] = draw(world, h(get(file, name), props(named)), parts);
        } finally {
          drawing = null;
        }
        hooks.sweep();
        assert.ok(top || world.mayBeEmpty, "the screen draws nothing");
        const root = box({ width: world.width }, top ? [top] : []);
        root.calculateLayout(world.width, undefined);
        frames.push({ root, parts });
        everyFrame.see?.({ root, parts });
        const before = hooks.snapshot();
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
          // To a hundredth of a point: a scene draws a scroll as a new top of
          // the content, and Yoga's rounding then differs in the last digits.
          // On a phone a scroll lays nothing out.
          const said = JSON.stringify(layout, (_, v) =>
            typeof v === "number" ? Math.round(v * 100) / 100 : v,
          );
          if (sent.get(part.path) === said) continue;
          sent.set(part.path, said);
          onLayout({ nativeEvent: { layout } });
        }
        if (hooks.snapshot() === before) return frames;
      }
      assert.fail(`${name}: onLayout never settled`);
    },
  };
}

/** Told each frame as a phone could paint it: laid out, before its onLayout. */
export const everyFrame: { see: ((frame: Drawn) => void) | null } = {
  see: null,
};

/** `mount` and one `show`. */
export const render = (
  world: World,
  file: string,
  name: string,
  props: (component: (name: string) => unknown) => Record<string, unknown>,
): Drawn[] => mount(world, file, name).show(props);

/** Keep the native dismissal callback while the closing sheet is no longer interactive. */
export function testModal(props: Record<string, unknown>) {
  return h(
    "View",
    props.visible === false ? { ...props, children: null } : props,
  );
}
