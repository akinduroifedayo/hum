import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

/** One shell control a page lends its action to. */
export interface ChromeAction {
  label: string;
  run: () => void;
}

/**
 * Shell controls a page fills on web narrow (DESIGN.md › Layout › Web narrow):
 * `back` turns the top bar's site button into Back on a pushed record;
 * `create` shows the `+` plate beside the tab bar, only where the page has a
 * primary create action.
 */
export interface Chrome {
  back: ChromeAction | null;
  create: ChromeAction | null;
}

type Slot = keyof Chrome;
type SetSlot = (slot: Slot, action: ChromeAction | null) => void;

const SlotContext = createContext<SetSlot>(() => {});

export function useChrome(): [Chrome, (children: ReactNode) => ReactNode] {
  const [chrome, setChrome] = useState<Chrome>({ back: null, create: null });
  const set = useMemo<SetSlot>(
    () => (slot, action) =>
      setChrome((was) =>
        was[slot] === action ? was : { ...was, [slot]: action },
      ),
    [],
  );
  return [
    chrome,
    (children) => (
      <SlotContext.Provider value={set}>{children}</SlotContext.Provider>
    ),
  ];
}

/**
 * Lends `action` to a shell slot while the calling page shows it. Only the
 * label and presence re-register; the latest `run` is always the one called.
 */
export function useChromeSlot(slot: Slot, action: ChromeAction | null): void {
  const set = useContext(SlotContext);
  const run = useRef(action?.run);
  useLayoutEffect(() => {
    run.current = action?.run;
  });
  const label = action?.label ?? null;
  useEffect(() => {
    if (label === null) return;
    const lent: ChromeAction = { label, run: () => run.current?.() };
    set(slot, lent);
    return () => set(slot, null);
  }, [set, slot, label]);
}
