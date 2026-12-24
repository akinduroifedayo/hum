import { type FocusEvent, useLayoutEffect, useRef } from "react";
import { conflictsCopy } from "../conflicts-copy.ts";
import type { Hold } from "../conflicts-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { InToastRegion } from "../shell/ToastRegion.tsx";

type OnHold = (hold: Hold, on: boolean) => void;

/** Hover and keyboard focus inside the element each hold its Undo time. */
export function holdHandlers(onHold: OnHold) {
  const leaving = (e: FocusEvent<HTMLElement>) =>
    !(
      e.relatedTarget instanceof Node &&
      e.currentTarget.contains(e.relatedTarget)
    );
  return {
    onMouseEnter: () => onHold("hover", true),
    onMouseLeave: () => onHold("hover", false),
    onFocus: () => onHold("focus", true),
    onBlur: (e: FocusEvent<HTMLElement>) => {
      if (leaving(e)) onHold("focus", false);
    },
  };
}

interface UndoToastProps {
  text: string;
  onUndo: () => void;
  onHold: OnHold;
}

/** The Inbox's toast for a choice just made: `Confirmed 3 changes to WO-1042` + `Undo`. */
export function UndoToast(props: UndoToastProps) {
  return (
    <InToastRegion>
      <UndoCard {...props} />
    </InToastRegion>
  );
}

export function UndoCard({ text, onUndo, onHold }: UndoToastProps) {
  // The card is drawn again when a dialog opens or closes, and the one that
  // goes away never hears the pointer or the focus leave it.
  const hold = useRef(onHold);
  hold.current = onHold;
  useLayoutEffect(
    () => () => {
      hold.current("hover", false);
      hold.current("focus", false);
    },
    [],
  );
  return (
    <div className="shell-toast" data-theme="dark" {...holdHandlers(onHold)}>
      <Icon id="check-circle" size={16} />
      <span>{text}</span>
      <button type="button" className="shell-toast-action" onClick={onUndo}>
        {conflictsCopy.undo}
      </button>
    </div>
  );
}
