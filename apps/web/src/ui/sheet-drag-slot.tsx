import {
  type ComponentType,
  createContext,
  type PointerEvent,
  type ReactNode,
  useContext,
} from "react";

/**
 * Where Modal and Drawer take a bottom sheet's drag from. The drag itself
 * (sheet-drag.tsx) needs the motion package, which no shipped screen loads, so
 * it comes in from outside: without a `SheetDragSource` around it a bottom
 * sheet has no grabber and closes by its × and Esc. The proof page gives one.
 */

interface SheetDragValue {
  /** The sheet can be dragged at this width: draw the grabber. */
  enabled: boolean;
  /** Starts a drag from a press in the drag area; unset while busy. */
  grab?: (event: PointerEvent<HTMLElement>) => void;
}

export const SheetDragContext = createContext<SheetDragValue>({
  enabled: false,
});

/** The drag for the grabber and header, when the sheet around them has one. */
export const useSheetDrag = () => useContext(SheetDragContext);

// i18n-ignore: Tailwind classes, not words
export const sheetDragStyles = {
  // Passes the panel's column and height limit through to the dialog.
  sheet: "box-border flex max-h-full min-h-0 w-full flex-col",
  // 36 × 4, 2px radius, --border-strong, centred, 8px under the top edge.
  grabber:
    "mx-auto mt-2 block h-1 w-9 shrink-0 rounded-[2px] bg-strong touch-none",
  // The header is the rest of the drag area.
  area: "touch-none select-none",
} as const;

export interface SheetDragProps {
  /** A media query the drag needs (the confirmation sheet's width); none for always. */
  when?: string;
  isBusy?: boolean;
  children: ReactNode;
}

/** The drag to use, from a page that loads the motion package. */
export const SheetDragSource =
  createContext<ComponentType<SheetDragProps> | null>(null);

/** Wraps a bottom sheet's dialog in the drag, where the page has one. */
export function SheetDrag(props: SheetDragProps) {
  const Drag = useContext(SheetDragSource);
  return Drag ? <Drag {...props} /> : props.children;
}
