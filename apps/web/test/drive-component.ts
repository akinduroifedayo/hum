import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import ts from "typescript";

// Runs one component's own hooks without a browser, so a test can press a
// button it drew and read what it draws next. Import this before any .tsx.

const src = new URL("../src/", import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("@hum/web-jsx/"))
      return next(
        new URL(`jsx/${specifier.slice("@hum/web-jsx/".length)}.ts`, src).href,
        context,
      );
    if (specifier.startsWith("@/"))
      return next(new URL(`ui/${specifier.slice(2)}`, src).href, context);
    return next(specifier, context);
  },
  load(url, context, next) {
    if (/\.(css|png|svg|jpg|webp)(\?.*)?$/.test(url))
      return {
        format: "module",
        source: "export default '';",
        shortCircuit: true,
      };
    if (!url.endsWith(".tsx")) return next(url, context);
    const { outputText } = ts.transpileModule(
      readFileSync(new URL(url), "utf8"),
      {
        fileName: url,
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
          jsx: ts.JsxEmit.ReactJSX,
          jsxImportSource: "@hum/web-jsx",
        },
      },
    );
    return { format: "module", source: outputText, shortCircuit: true };
  },
});

// biome-ignore lint/suspicious/noExplicitAny: a drawn element of any component
export type Props = Record<string, any>;
export type Drawn = {
  type: string | ((props: Props) => unknown);
  props: Props;
};
type Choice = { value: string; words: string; off: boolean; under?: string };
type Slot = {
  value?: unknown;
  deps?: readonly unknown[];
  stop?: unknown;
  set?: (next: unknown) => void;
};

const internals = createRequire(import.meta.url)(
  "react",
).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;

const same = (a?: readonly unknown[], b?: readonly unknown[]) =>
  !!a && !!b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));

export interface Mounted {
  /** What it draws now, with every state change so far applied. */
  tree: () => unknown;
  /** The next render gets these props. */
  update: (props: Props) => void;
  /** Takes it off the page: its effects stop, but what it sent still answers. */
  unmount: () => void;
}

const mounted = new Set<Slot[]>();
function stop(slots: Slot[]) {
  mounted.delete(slots);
  for (const s of slots) if (typeof s.stop === "function") s.stop();
}
/** The page a component listens to for presses, where a test made none. */
let page: EventTarget | undefined;
/** Runs every effect's cleanup, so no timer outlives its test. */
export function unmountAll() {
  for (const slots of mounted) stop(slots);
  if (page) Reflect.deleteProperty(globalThis, "document");
  page = undefined;
}

/** `nodeOf` stands in for the DOM: the node an element's ref gets. It also
 * sees all that render drew, and whether the render changed its own state,
 * which React discards before the page shows it. */
export function mount(
  type: Drawn["type"],
  first: Props,
  nodeOf?: (element: Drawn, drawn: unknown, discarded: boolean) => unknown,
): Mounted {
  let props = first;
  let stale = true;
  let drawn: unknown;
  let at = 0;
  let pending: (() => void)[] = [];
  const slots: Slot[] = [];
  mounted.add(slots);
  if (!("document" in globalThis)) {
    // A closing dialog looks here for what had the focus before it.
    page = Object.assign(new EventTarget(), {
      querySelector: () => null,
      querySelectorAll: () => [],
      // What React asks of the place a portal draws into.
      body: { nodeType: 1 },
    });
    Object.assign(globalThis, { document: page });
  }
  const slot = (make: () => unknown): Slot => {
    const i = at++;
    slots[i] ??= { value: make() };
    return slots[i];
  };
  const state = (initial: unknown) => {
    const s = slot(() => (typeof initial === "function" ? initial() : initial));
    // One setter for good, as React gives.
    s.set ??= (next: unknown) => {
      const value = typeof next === "function" ? next(s.value) : next;
      if (Object.is(value, s.value)) return;
      s.value = value;
      stale = true;
    };
    return [s.value, s.set];
  };
  const memo = (make: () => unknown, deps?: readonly unknown[]) => {
    const s = slot(() => undefined);
    if (!same(s.deps, deps)) {
      s.value = make();
      s.deps = deps;
    }
    return s.value;
  };
  const effect = (run: () => unknown, deps?: readonly unknown[]) => {
    const s = slot(() => undefined);
    if (same(s.deps, deps)) return;
    s.deps = deps;
    pending.push(() => {
      if (typeof s.stop === "function") s.stop();
      s.stop = run();
    });
  };
  const reducer = (
    reduce: (was: unknown, action: unknown) => unknown,
    initial: unknown,
    init?: (initial: unknown) => unknown,
  ) => {
    const [value, set] = state(() => (init ? init(initial) : initial));
    const change = set as (next: (was: unknown) => unknown) => void;
    return [
      value,
      memo(() => (action: unknown) => change((was) => reduce(was, action)), []),
    ];
  };
  const hooks = {
    useState: state,
    useReducer: reducer,
    useRef: (value: unknown) => slot(() => ({ current: value })).value,
    useMemo: memo,
    useCallback: (f: unknown, deps?: readonly unknown[]) => memo(() => f, deps),
    useEffect: effect,
    useLayoutEffect: effect,
    useImperativeHandle: () => {},
    // What it calls always sees the last render.
    useEffectEvent: (run: (...args: unknown[]) => unknown) => {
      const s = slot(() => undefined);
      s.value = run;
      return (...args: unknown[]) => (s.value as typeof run)(...args);
    },
    useId: () => "id",
    useContext: (context: { _currentValue: unknown }) => context._currentValue,
    useSyncExternalStore: (_: unknown, get: () => unknown) => get(),
  };
  return {
    tree() {
      for (let turn = 0; stale; turn++) {
        if (turn > 50) throw new Error("the component never settles");
        stale = false;
        at = 0;
        pending = [];
        const was = internals.H;
        internals.H = hooks;
        try {
          drawn = (type as (props: Props) => unknown)(props);
        } finally {
          internals.H = was;
        }
        if (nodeOf)
          for (const element of elements(drawn))
            if (element.props.ref)
              element.props.ref.current = nodeOf(element, drawn, stale);
        for (const run of pending) run();
      }
      return drawn;
    },
    update(next) {
      props = next;
      stale = true;
    },
    unmount: () => stop(slots),
  };
}

type Portal = { children: unknown; containerInfo: unknown };
const isPortal = (node: object): node is Portal => "containerInfo" in node;

/** What is drawn somewhere else on the page (`createPortal`), and where. */
export function portals(tree: unknown): { into: unknown; drawn: Drawn[] }[] {
  if (Array.isArray(tree)) return tree.flatMap(portals);
  if (!tree || typeof tree !== "object") return [];
  if (isPortal(tree))
    return [{ into: tree.containerInfo, drawn: elements(tree.children) }];
  return "props" in tree ? portals((tree as Drawn).props.children) : [];
}

/** Every element drawn, through any prop that holds one, in reading order. */
export function elements(tree: unknown): Drawn[] {
  if (Array.isArray(tree)) return tree.flatMap(elements);
  if (!tree || typeof tree !== "object") return [];
  if (isPortal(tree)) return elements(tree.children);
  if (!("props" in tree)) return [];
  const element = tree as Drawn;
  const { children } = element.props;
  return [
    element,
    // A form's row draws its field through a function.
    ...(nameOf(element) === "Row" && typeof children === "function"
      ? elements(children({ id: "row" }))
      : []),
    ...Object.values(element.props).flatMap((value) =>
      Array.isArray(value) || (value && typeof value === "object")
        ? elements(value)
        : [],
    ),
  ];
}

export const nameOf = (element: Drawn) =>
  typeof element.type === "string" ? element.type : element.type.name;

/** The one element of this name, or a failure that says what was drawn. */
export function one(tree: unknown, name: string): Drawn {
  const drawn = elements(tree);
  const [found, more] = drawn.filter((element) => nameOf(element) === name);
  if (!found || more)
    throw new Error(
      `${more ? "more than one" : "no"} ${name} in ${drawn.map(nameOf)}`,
    );
  return found;
}

/** The button that holds exactly this text. */
export function button(tree: unknown, text: string): Drawn {
  const found = elements(tree).find(
    (element) => element.type === "button" && element.props.children === text,
  );
  if (!found) throw new Error(`no ${text} button`);
  return found;
}

/** Hum's shared fields and overlays: a test reads what they were given. */
const PARTS = [
  "Checkbox",
  "ComboBox",
  "DateField",
  "DateTimeField",
  "Menu",
  "Popover",
  "Radio",
  "RadioGroup",
  "SegmentedControl",
  "Select",
  "Switch",
  "TimeField",
  "Tooltip",
  "TooltipTrigger",
];

/** Everything a screen draws, down through the components it is made of. */
export function deep(type: (props: never) => unknown, props: Props): Drawn[] {
  const into = (tree: unknown): Drawn[] => {
    if (Array.isArray(tree)) return tree.flatMap(into);
    if (!tree || typeof tree !== "object" || !("props" in tree)) return [];
    const element = tree as Drawn;
    return typeof element.type === "function" &&
      !PARTS.includes(nameOf(element))
      ? [element, ...into(mount(element.type, element.props).tree())]
      : [element, ...Object.values(element.props).flatMap(into)];
  };
  return into(mount(type as Drawn["type"], props).tree());
}

/** What the list of this name offers: values and words, by their heading. */
export function choices(drawn: Drawn[], label: string) {
  const named = drawn.find(
    ({ type, props }) =>
      typeof type === "function" &&
      (props.label === label || props["aria-label"] === label),
  );
  const select =
    named && nameOf(named) !== "Select"
      ? deep(named.type as (props: Props) => unknown, named.props).find(
          (e) => nameOf(e) === "Select",
        )
      : named;
  if (!select) throw new Error(`no list named ${label}`);
  const read = (tree: unknown, under?: string): Choice[] =>
    (Array.isArray(tree) ? tree : [tree]).flatMap((node) => {
      if (Array.isArray(node)) return read(node, under);
      if (!node || typeof node !== "object" || !("props" in node)) return [];
      const { type, props } = node as Drawn;
      if (type !== "option") return read(props.children, props.label ?? under);
      const words = [props.children].flat(9).filter((w) => w || w === 0);
      return [
        {
          value: String(props.value),
          words: words.join(""),
          off: Boolean(props.disabled),
          under,
        },
      ];
    });
  return read(select.props.children);
}
