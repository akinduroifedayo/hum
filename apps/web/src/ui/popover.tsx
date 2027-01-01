// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see https://github.com/BoardUI/boardui/blob/c87984b/LICENSE
import type { ReactElement, ReactNode, RefObject } from "react";
import {
  Children,
  createContext,
  isValidElement,
  useContext,
  useRef,
  useState,
} from "react";
import type {
  PopoverProps as AriaPopoverProps,
  DialogRenderProps,
} from "react-aria-components";
import {
  Dialog as AriaDialog,
  DialogTrigger as AriaDialogTrigger,
  Heading as AriaHeading,
  Popover as AriaPopover,
  Pressable,
} from "react-aria-components";
import { cx } from "./cx.ts";
import { useDirection } from "./direction.tsx";
import { dialogAround, popMotion, themeAround } from "./menu.tsx";
import {
  useDismissOnOutsidePress,
  useTriggerToggle,
} from "./use-dismiss-on-outside-press.ts";

/**
 * Popover: free-form content anchored to a trigger: an asset's details, a
 * short form, an explanation behind an info icon. Built on React Aria's
 * DialogTrigger, Popover and Dialog, so it positions and flips itself,
 * Escape closes it, and focus returns to the trigger.
 *
 *   <PopoverTrigger>
 *     <Button variant="secondary">Details</Button>
 *     <Popover>
 *       <PopoverHeader title="Case Packer CP-04" description="…" />
 *       …content…
 *     </Popover>
 *   </PopoverTrigger>
 *
 * Like Select and Menu it is non-modal (DESIGN.md › Dialogs (web): non-modal
 * popovers sit outside the dialog frame): React Aria's modal popovers lock
 * page scroll. Outside-press dismissal is restored with
 * useDismissOnOutsidePress, and pressing the trigger again closes it.
 *
 * Surface: Hum's floating surface, `--bg-elevated`, a hairline,
 * `--shadow-float` on `--radius-lg` (DESIGN.md › Component sources), 320px
 * wide by default. It pops from the trigger with `motion-pop`.
 */

// i18n-ignore: Tailwind classes, not words
const styles = {
  surface: [
    // Over a modal (z-100), level with menus.
    "z-110 box-border w-80 max-w-[calc(100vw-32px)]",
    "rounded-lg border border-solid border-hairline bg-elevated shadow-float",
    "font-sans text-body text-text-primary outline-none motion-pop",
  ].join(" "),
  dialog: "box-border flex flex-col gap-3 p-4 outline-none",
  header: "flex flex-col gap-1",
  title: "m-0 font-sans text-row-title text-text-primary",
  description: "m-0 font-sans text-body text-text-secondary",
  footer: "flex items-center justify-end gap-2",
} as const;

interface PopoverContextValue {
  isOpen: boolean;
  triggerRef: RefObject<HTMLElement | null>;
  popoverRef: RefObject<HTMLElement | null>;
}

const PopoverContext = createContext<PopoverContextValue | null>(null);

export interface PopoverTriggerProps {
  isOpen?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (isOpen: boolean) => void;
  /**
   * The trigger, then the Popover. Hum's Button and IconButton are React Aria
   * Buttons, so they open it directly. A plain `<button>` gets BoardUI's
   * Pressable wrapper, as in MenuTrigger, or React Aria can't press it.
   */
  children: ReactNode;
}

export function PopoverTrigger({
  isOpen: controlledOpen,
  defaultOpen = false,
  onOpenChange,
  children,
}: PopoverTriggerProps) {
  const triggerRef = useRef<HTMLSpanElement>(null);
  const popoverRef = useRef<HTMLElement>(null);
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen);
  const isOpen = controlledOpen ?? uncontrolledOpen;
  const setOpen = (next: boolean) => {
    setUncontrolledOpen(next);
    onOpenChange?.(next);
  };

  useDismissOnOutsidePress(isOpen, () => setOpen(false), [
    triggerRef,
    popoverRef,
  ]);
  // Pressing the trigger while open closes the popover instead of reopening it.
  const allowOpenChange = useTriggerToggle(isOpen, triggerRef);

  const [trigger, ...rest] = Children.toArray(children);
  return (
    <PopoverContext.Provider value={{ isOpen, triggerRef, popoverRef }}>
      <AriaDialogTrigger
        isOpen={isOpen}
        onOpenChange={(next) => allowOpenChange(next) && setOpen(next)}
      >
        {/* A layout-free box, so outside presses can tell the trigger apart. */}
        <span ref={triggerRef} className="contents">
          {isValidElement(trigger) && trigger.type === "button" ? (
            <Pressable>{trigger as ReactElement<object, string>}</Pressable>
          ) : (
            trigger
          )}
        </span>
        {rest}
      </AriaDialogTrigger>
    </PopoverContext.Provider>
  );
}

export interface PopoverProps
  extends Pick<
    AriaPopoverProps,
    | "placement"
    | "offset"
    | "crossOffset"
    | "shouldFlip"
    | "containerPadding"
    | "triggerRef"
    | "isOpen"
    | "onOpenChange"
  > {
  /** Accessible name when the content has no PopoverHeader title. */
  "aria-label"?: string;
  /** Classes on the surface, e.g. a width (default 320px). */
  className?: string;
  /** Classes on the inner dialog; `p-0` suits rows that pad themselves. */
  dialogClassName?: string;
  children: ReactNode | ((renderProps: DialogRenderProps) => ReactNode);
}

// BoardUI's caret (`showArrow`) is dropped: its drop shadow is a colour
// literal and Hum's floating surfaces have no arrows.
export function Popover({
  placement = "bottom",
  offset = 8,
  "aria-label": ariaLabel,
  className,
  dialogClassName,
  children,
  ...props
}: PopoverProps) {
  const context = useContext(PopoverContext);
  const direction = useDirection();

  return (
    <AriaPopover
      {...props}
      ref={context?.popoverRef}
      dir={direction}
      // Standalone (triggerRef + isOpen) popovers keep React Aria's own
      // dismissal; inside PopoverTrigger the trigger restores it.
      isNonModal={context != null}
      placement={placement}
      offset={offset}
      UNSTABLE_portalContainer={
        context?.isOpen ? dialogAround(context.triggerRef.current) : undefined
      }
      data-theme={
        context?.isOpen ? themeAround(context.triggerRef.current) : undefined
      }
      className={() => cx(styles.surface, popMotion(), className)}
    >
      <AriaDialog
        aria-label={ariaLabel}
        className={cx(styles.dialog, dialogClassName)}
      >
        {children}
      </AriaDialog>
    </AriaPopover>
  );
}

export interface PopoverHeaderProps {
  title: ReactNode;
  description?: ReactNode;
  className?: string;
}

/** Title and supporting copy; the title names the popover's dialog. */
export function PopoverHeader({
  title,
  description,
  className,
}: PopoverHeaderProps) {
  return (
    <div className={cx(styles.header, className)}>
      <AriaHeading slot="title" className={styles.title}>
        {title}
      </AriaHeading>
      {description ? <p className={styles.description}>{description}</p> : null}
    </div>
  );
}

/** A trailing row of actions. */
export function PopoverFooter({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return <div className={cx(styles.footer, className)}>{children}</div>;
}

/**
 * The open popover drawn in place, with no trigger or positioning: for the
 * proof page's still captures only. Screens use Popover.
 */
export function PopoverStill({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cx(styles.surface, "max-w-full", className)}>
      <div className={styles.dialog}>{children}</div>
    </div>
  );
}
