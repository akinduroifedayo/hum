import { existsSync, readFileSync } from "node:fs";
import { posix } from "node:path";
import type { leaveOpenForms } from "../src/sites/leave-form.ts";
import type { Look } from "./draw-part.ts";
import { dimmed, isPress, saidBy } from "./phone-requests-1358-draw.ts";
import { asked, opened, TextInput } from "./phone-settings-1361-draw.ts";
import { createContext, type Drawn, h, standInHooks } from "./render-bar.ts";

// Every way out of a phone form: its Cancel or Close, a tap outside it, what
// its window calls for a swipe down or Android Back, `useBack`, and a pressed
// notification.

export type Screen = ReturnType<typeof opened>;
export interface FormCase {
  file: string;
  name: string;
  /** Its props, with `closed` for the one that closes it. */
  props: (closed: () => void) => Record<string, unknown>;
  /** Props it opens with in place of its own. */
  given?: Record<string, unknown> | undefined;
  /** What Hum answers a page that asks as it opens. */
  before?: () => void;
  /** Opens the form from the page it is on. */
  start?: (screen: Screen) => Promise<unknown>;
  /** What only the open form says, where leaving it leaves its page open. */
  field?: string;
  /** What a person changes in it. */
  change: (screen: Screen) => Promise<unknown>;
  /** Changes it, then puts back what it opened with. */
  undo?: (screen: Screen) => Promise<unknown>;
  /** Sends it to a server that never answers. */
  send?: (screen: Screen) => Promise<unknown>;
  /** What the question says is lost. */
  body: string;
  /** What the page it is on asks a pressed notification, whatever was typed. */
  page?: string;
  /** Its props once someone else changed the record it opened with. */
  elsewhere?: Record<string, unknown>;
  /** A save Hum never answers, on top of `change`. */
  unanswered?: {
    /** Its props where Hum doesn't answer. */
    props?: Record<string, unknown>;
    send: (screen: Screen) => Promise<unknown>;
    /** What a person changes after it, where the form still takes a change. */
    again?: (screen: Screen) => Promise<unknown>;
    /** What the question then says is lost. */
    body?: string;
  };
  /** Its props where a save Hum never answered is then refused. */
  refused?: () => Record<string, unknown>;
  /** Names its files import that nothing here answers. */
  names?: Record<string, unknown>;
  /** How a button that closes it starts, other than Cancel or Close. */
  cancel?: string;
}

const Modal = ({ visible = true, ...props }: Record<string, unknown>) =>
  visible ? h("View", { ...props, testID: "window" }) : null;
/** An iPhone says when a window has gone. */
const IosModal = ({
  onDismiss,
  ...props
}: Record<string, unknown> & { onDismiss?: () => void }) => {
  const { visible = true } = props;
  const shown = standInHooks.useRef(visible) as { current: unknown };
  standInHooks.useEffect(() => {
    if (shown.current && !visible) onDismiss?.();
    shown.current = visible;
  }, [visible]);
  return Modal(props);
};

Object.assign(TextInput, { State: { currentlyFocusedInput: () => null } });
const useReducer = <S, A>(
  reduce: (state: S, action: A) => S,
  from: unknown,
  init?: (from: unknown) => S,
) => {
  const [state, set] = standInHooks.useState(() =>
    init ? init(from) : from,
  ) as [S, (next: (old: S) => S) => void];
  return [state, (action: A) => set((old) => reduce(old, action))];
};

const read = (file: string) =>
  readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
/** The files a form is drawn from, nearest first: its own imports, then theirs. */
const filesOf = (file: string) => {
  const found = [file];
  for (const one of found)
    for (const [, path = ""] of read(one).matchAll(/from "(\.[^"]+)"/g)) {
      const full = posix.join(posix.dirname(one), path);
      const real = [full, `${full}.tsx`, `${full}.ts`].find(
        (each) =>
          /\.tsx?$/.test(each) &&
          existsSync(new URL(`../src/${each}`, import.meta.url)),
      );
      if (real && !found.includes(real)) found.push(real);
    }
  return found.slice(1);
};
const usesPhone = (file: string) =>
  /from "(react|react-native|expo[^"]*|@react-native[^"]*|@shopify[^"]*)"/.test(
    read(file),
  );
const setups = new Map<string, Promise<{ more: string[]; names: object }>>();
/** Its plain modules as they are, and the rest to be drawn from source. */
const setupOf = (file: string) => {
  const load = async () => {
    const more: string[] = [];
    const names: Record<string, unknown> = {};
    for (const each of filesOf(file)) {
      const module = usesPhone(each)
        ? null
        : await import(`../src/${each}`).catch(() => null);
      if (module) Object.assign(names, { ...module, ...names });
      else more.push(each);
    }
    return { more, names };
  };
  const had = setups.get(file) ?? load();
  setups.set(file, had);
  return had;
};

/** The form open on a phone, and what each way out of it runs now. */
export async function openForm(form: FormCase, look: Look) {
  const { more, names } = await setupOf(form.file);
  // The app's own window, as `AppInsets` hands it on, and what a form reads.
  const insets = { top: 0, bottom: 0, left: 0, right: 0 };
  const SafeAreaInsetsContext = createContext(insets);
  form.before?.();
  asked.length = 0;
  let backs: (() => void)[] = [];
  let closes = 0;
  const openForms = new Set();
  const press = { now: null as typeof leaveOpenForms | null };
  opened(
    "../test/form-press-probe.tsx",
    "PressForms",
    look,
    { press },
    { openForms },
  ).drawn();
  const screen = opened(
    form.file,
    form.name,
    { ...look, more },
    {
      ...form.props(() => {
        closes += 1;
      }),
      ...form.given,
    },
    {
      ...names,
      Modal: look.platform === "ios" ? IosModal : Modal,
      SheetInsets: ({ children }: { children: unknown }) => children,
      AppBars: createContext(insets),
      SafeAreaInsetsContext,
      useSafeAreaInsets: () => SafeAreaInsetsContext.current,
      useReducer,
      selectionAsync: async () => {},
      Keyboard: {
        dismiss: () => {},
        isVisible: () => false,
        metrics: () => undefined,
        addListener: () => ({ remove: () => {} }),
      },
      useBack: (onBack: () => void, enabled = true) => {
        if (enabled) backs.push(onBack);
      },
      openForms,
      ...form.names,
    },
  );
  await screen.with({});
  await form.start?.(screen);
  const closed = () => {
    const { field } = form;
    if (closes === 1 || field === undefined) return closes === 1;
    return !screen.drawn().parts.some((p) => p.props.label === field);
  };
  const exits = (): Record<string, () => void> => {
    backs = [];
    const { parts }: Drawn = screen.drawn();
    const leaves = (label: string) =>
      label === "Cancel" ||
      label === "Close" ||
      (form.cancel !== undefined && label.startsWith(form.cancel));
    const buttons = parts.filter(
      (p) =>
        isPress(p) &&
        !dimmed(p) &&
        leaves(
          String(p.props.label ?? p.props.accessibilityLabel ?? saidBy(p)),
        ),
    );
    // A window in a window is the one on top.
    const window = parts
      .filter((p) => p.props.testID === "window")
      .sort((one, other) => other.path.length - one.path.length)[0];
    const outside = parts.find(
      (p) => p.type === "Pressable" && p.props.accessible === false,
    );
    const ways = {
      ...Object.fromEntries(
        buttons.map((p, i) => [`button ${i + 1}`, p.props.onPress]),
      ),
      "a tap outside": outside?.props.onPress,
      "a swipe down or Back in its window": window?.props.onRequestClose,
      "Android Back": look.platform === "android" ? backs.at(-1) : undefined,
      "a pressed notification": () =>
        press.now?.(
          () => {
            closes += 1;
          },
          () => {},
        ),
    };
    return Object.fromEntries(
      Object.entries(ways).filter(([, way]) => way !== undefined),
    ) as Record<string, () => void>;
  };
  return { screen, exits, closed };
}
