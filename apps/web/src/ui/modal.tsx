// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see https://github.com/BoardUI/boardui/blob/c87984b/LICENSE
import type { ReactNode } from "react";
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type {
  DialogRenderProps,
  DialogTriggerProps,
  ModalOverlayProps,
} from "react-aria-components";
import {
  Dialog as AriaDialog,
  DialogTrigger as AriaDialogTrigger,
  Heading as AriaHeading,
  Modal as AriaModal,
  ModalOverlay as AriaModalOverlay,
  OverlayTriggerStateContext,
} from "react-aria-components";
import { CloseButton } from "./close-button.tsx";
import { cx } from "./cx.ts";
import { busyDialog, useBusyFocus } from "./dialog-busy.ts";
import { useDirection } from "./direction.tsx";
import {
  SheetDrag,
  sheetDragStyles,
  useSheetDrag,
} from "./sheet-drag-slot.tsx";

/**
 * Modal: Hum's shared dialog frame (DESIGN.md › Dialogs (web)), built on
 * React Aria's ModalOverlay / Modal / Dialog.
 *
 *   <ModalTrigger>
 *     <Button>Put on hold</Button>
 *     <Modal>
 *       {({ close }) => (
 *         <>
 *           <ModalHeader title="Put WO-1048 on hold" description="…" />
 *           <ModalBody>…</ModalBody>
 *           <ModalFooter note={…}>
 *             <Button variant="secondary" onPress={close}>Cancel</Button>
 *             <Button onPress={…}>Put on hold</Button>
 *           </ModalFooter>
 *         </>
 *       )}
 *     </Modal>
 *   </ModalTrigger>
 *
 * Or control it from your own state with `isOpen` / `onOpenChange`.
 *
 * The 654, 656 and 679 checks, by source:
 * - React Aria: focus is trapped (Tab and Shift+Tab stay inside), the page
 *   behind is inert and stops scrolling, Esc closes it, a menu or popover
 *   inside closes first on Esc (it is the top layer), focus returns to the
 *   opener on close, the title labels the dialog. A press on the scrim
 *   leaves it open (P5, #881): `isDismissable` is off unless a section
 *   names it.
 * - This file: focus on open goes to the first field, else the ×, never the
 *   primary; an element with its own `autoFocus` (a section's named target)
 *   keeps it. The intro is wired as the description.
 * - Props: `size` (480px default, or a width a section names), `isBusy`
 *   (× and Esc do nothing and the × is disabled; the caller disables its
 *   dismiss button), `variant` ("confirmation" turns into a bottom sheet
 *   below 768px), `role` ("alertdialog" for an in-dialog confirmation,
 *   Exception 1).
 *
 * Surface and motion: `20px` padding, `--radius-sheet`, `--bg-sheet`, a
 * hairline and `--shadow-modal` over the scrim; the dialog morphs in
 * (`motion-morph`), the scrim fades (`motion-scrim`), and a confirmation
 * sheet slides up (`motion-sheet motion-sheet-up`). Below 768px that sheet
 * can be dragged down to close it (`SheetDrag`, Motion use 1).
 */

/** Hum's dialog widths: 480 by default, the others when a section names them. */
export type ModalSize =
  | 400
  | 440
  | 480
  | 500
  | 520
  | 540
  | 560
  | 580
  | 640
  | 1010;

export type ModalVariant = "default" | "confirmation";

/** Below Tailwind's `md`: where a confirmation is a bottom sheet. */
const NARROW = "(width < 48rem)";

// i18n-ignore: Tailwind classes, not words
const styles = {
  overlay:
    "fixed inset-x-0 top-0 z-100 box-border flex h-(--visual-viewport-height) items-center justify-center p-4",
  scrim: "absolute inset-0 bg-scrim motion-scrim",
  modal: "relative box-border flex max-h-full w-full flex-col outline-none",
  // overflow-clip, not hidden: a hidden box can still be scrolled by focus,
  // so a field clipped by the body's scroller would scroll the whole panel.
  frame:
    "box-border flex max-h-full min-h-0 flex-col overflow-clip font-sans text-body text-text-primary outline-none wrap-anywhere",
  /** The dialog's skin; Drawer passes its own instead of merging over this. */
  skin: "rounded-sheet border border-solid border-hairline bg-sheet shadow-modal",
  size: {
    400: "max-w-[400px]",
    440: "max-w-[440px]",
    480: "max-w-[480px]",
    500: "max-w-[500px]",
    520: "max-w-[520px]",
    540: "max-w-[540px]",
    560: "max-w-[560px]",
    580: "max-w-[580px]",
    640: "max-w-[640px]",
    1010: "max-w-[1010px]",
  },
  variant: {
    default: {
      overlay: "",
      modal: "motion-morph",
      surface: "",
      footer: "",
      note: "",
      actions: "",
    },
    // Below 768px a confirmation is a content-height bottom sheet: full
    // width, top corners only, at most the window height minus 32px.
    confirmation: {
      overlay: "max-md:items-end max-md:p-0 max-md:pt-8",
      modal:
        "md:motion-morph max-md:max-w-full max-md:motion-sheet max-md:motion-sheet-up",
      surface: "max-md:rounded-b-none max-md:border-x-0 max-md:border-b-0",
      footer:
        "max-md:flex-col max-md:items-stretch max-md:px-4 max-md:pt-3 max-md:pb-[calc(var(--space-md)+env(safe-area-inset-bottom))]",
      note: "max-md:empty:hidden",
      // Full-width 44px buttons, the action on top.
      actions:
        "max-md:flex-col-reverse max-md:items-stretch max-md:*:h-11 max-md:*:w-full",
    },
  },
  header:
    "flex shrink-0 items-start gap-4 border-b border-hairline px-5 pt-5 pb-4",
  title: "m-0 font-sans text-title-section text-text-primary",
  description: "m-0 mt-1 font-sans text-body text-text-secondary",
  close: "-mt-1 -me-1 shrink-0",
  body: "box-border grid min-h-0 flex-1 content-start gap-4 overflow-y-auto overscroll-contain px-5 py-5 text-body",
  footer: [
    "box-border flex shrink-0 items-center gap-2 border-t border-hairline bg-elevated px-5 py-3.5",
    // Straight from the header to the footer: the header's hairline is enough.
    "[[data-modal-header]+&]:border-t-0",
  ].join(" "),
  note: "m-0 min-w-0 flex-1 font-sans text-help text-text-secondary",
  actions: "flex shrink-0 items-center gap-2 whitespace-nowrap",
} as const;

/* ------------------------------------------------------------------ context */

interface ModalContextValue {
  descriptionId: string;
  setDescribed: (described: boolean) => void;
  isBusy: boolean;
  variant: ModalVariant;
}

const ModalContext = createContext<ModalContextValue | null>(null);

/** Closes the surrounding Modal or Drawer. */
export function useModalClose() {
  const state = useContext(OverlayTriggerStateContext);
  return () => state?.close();
}

/* ------------------------------------------------------------------ trigger */

export interface ModalTriggerProps
  extends Omit<DialogTriggerProps, "children"> {
  /**
   * The trigger, then the Modal. Hum's Button and IconButton are React Aria
   * Buttons, so they open it directly; BoardUI's Pressable wrapper is gone.
   */
  children: ReactNode;
}

export function ModalTrigger({ children, ...props }: ModalTriggerProps) {
  return <AriaDialogTrigger {...props}>{children}</AriaDialogTrigger>;
}

/* -------------------------------------------------------------------- modal */

export interface ModalProps
  extends Omit<
    ModalOverlayProps,
    "children" | "className" | "style" | "isKeyboardDismissDisabled"
  > {
  /** Panel width in px: 480 (default), or the width a section names. */
  size?: ModalSize;
  /** "confirmation": a dialog with no input; a bottom sheet below 768px. */
  variant?: ModalVariant;
  /** While a request runs: × and Esc do nothing. */
  isBusy?: boolean;
  /** "alertdialog" for a confirmation inside another task (Exception 1). */
  role?: "dialog" | "alertdialog";
  /** Accessible name when the content has no ModalHeader title. */
  "aria-label"?: string;
  /** Classes on the panel surface (the dialog). */
  className?: string;
  /** Classes on the full-screen overlay. */
  overlayClassName?: string;
  children: ReactNode | ((renderProps: DialogRenderProps) => ReactNode);
}

export function Modal({
  size = 480,
  variant = "default",
  isBusy = false,
  role,
  "aria-label": ariaLabel,
  className,
  overlayClassName,
  isDismissable = false,
  children,
  ...props
}: ModalProps) {
  const direction = useDirection();
  const look = styles.variant[variant];
  const dialog = (
    <ModalDialog
      role={role}
      aria-label={ariaLabel}
      isBusy={isBusy}
      variant={variant}
      className={cx(look.surface, className)}
    >
      {children}
    </ModalDialog>
  );

  return (
    <AriaModalOverlay
      {...props}
      dir={direction}
      isDismissable={isDismissable && !isBusy}
      isKeyboardDismissDisabled={isBusy}
      className={cx(styles.overlay, look.overlay, overlayClassName)}
    >
      {({ isEntering, isExiting }) => (
        <>
          <ModalScrim isEntering={isEntering} isExiting={isExiting} />
          <AriaModal
            className={cx(styles.modal, styles.size[size], look.modal)}
          >
            {variant === "confirmation" ? (
              <SheetDrag when={NARROW} isBusy={isBusy}>
                {dialog}
              </SheetDrag>
            ) : (
              dialog
            )}
          </AriaModal>
        </>
      )}
    </AriaModalOverlay>
  );
}

/** The scrim, fading with the overlay. Shared with Drawer. */
export function ModalScrim({
  isEntering,
  isExiting,
}: {
  isEntering: boolean;
  isExiting: boolean;
}) {
  return (
    <div
      aria-hidden="true"
      data-entering={isEntering || undefined}
      data-exiting={isExiting || undefined}
      className={styles.scrim}
    />
  );
}

export interface ModalDialogProps {
  role?: "dialog" | "alertdialog";
  /** Radius, border, fill and shadow. Defaults to the dialog's. */
  skin?: string;
  "aria-label"?: string;
  isBusy?: boolean;
  variant?: ModalVariant;
  /** Classes merged onto the panel surface. */
  className?: string;
  children: ReactNode | ((renderProps: DialogRenderProps) => ReactNode);
}

/**
 * The panel surface and dialog element shared by Modal and Drawer: the
 * ModalHeader title names it and the description is wired to
 * aria-describedby. Render it inside a React Aria Modal.
 */
export function ModalDialog({
  role,
  skin = styles.skin,
  "aria-label": ariaLabel,
  isBusy = false,
  variant = "default",
  className,
  children,
}: ModalDialogProps) {
  const descriptionId = useId();
  const [described, setDescribed] = useState(false);
  const drag = useSheetDrag();
  const dialogRef = useRef<HTMLElement>(null);

  useBusyFocus(dialogRef, isBusy);

  return (
    <AriaDialog
      ref={dialogRef}
      role={role}
      aria-label={ariaLabel}
      aria-describedby={described ? descriptionId : undefined}
      render={busyDialog(isBusy)}
      className={cx(styles.frame, skin, className)}
    >
      {(renderProps) => (
        <ModalContext.Provider
          value={{ descriptionId, setDescribed, isBusy, variant }}
        >
          <FocusFirst />
          {drag.enabled ? (
            <span
              aria-hidden="true"
              data-sheet-grabber=""
              className={sheetDragStyles.grabber}
              onPointerDown={drag.grab}
            />
          ) : null}
          {typeof children === "function" ? children(renderProps) : children}
        </ModalContext.Provider>
      )}
    </AriaDialog>
  );
}

const FIRST_FIELD = [
  "input:not([type=hidden]):not(:disabled)",
  "select:not(:disabled)",
  "textarea:not(:disabled)",
  '[contenteditable="true"]',
].join(",");

/**
 * Focus on open: the first field, else the ×. React Aria would focus the
 * dialog itself; it skips that when focus is already inside, and this child
 * effect runs first. A control with its own `autoFocus` keeps focus.
 */
function FocusFirst() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const dialog = ref.current?.closest<HTMLElement>(
      "[role=dialog],[role=alertdialog]",
    );
    if (!dialog) return;
    const active = document.activeElement;
    if (active && active !== dialog && dialog.contains(active)) return;
    const target =
      dialog.querySelector<HTMLElement>(FIRST_FIELD) ??
      dialog.querySelector<HTMLElement>("[data-modal-close]");
    target?.focus();
  }, []);
  return <span ref={ref} hidden />;
}

/* ------------------------------------------------------------------ content */

export interface ModalHeaderProps {
  title: ReactNode;
  /** The intro under the title; announced as the dialog's description. */
  description?: ReactNode;
  /** Show the × in the top corner. Default true. */
  showCloseButton?: boolean;
  /** Defaults to "Close". */
  closeLabel?: string;
  className?: string;
  /** Extra content under the intro, e.g. tabs or a step indicator. */
  children?: ReactNode;
}

export function ModalHeader({
  title,
  description,
  showCloseButton = true,
  closeLabel,
  className,
  children,
}: ModalHeaderProps) {
  const context = useContext(ModalContext);
  const close = useModalClose();
  const drag = useSheetDrag();
  const setDescribed = context?.setDescribed;
  const hasDescription = description != null && description !== false;

  useLayoutEffect(() => {
    if (!hasDescription || !setDescribed) return;
    setDescribed(true);
    return () => setDescribed(false);
  }, [hasDescription, setDescribed]);

  return (
    <div
      data-modal-header=""
      className={cx(
        styles.header,
        drag.enabled && sheetDragStyles.area,
        className,
      )}
      onPointerDown={drag.grab}
    >
      <div className="flex min-w-0 flex-1 flex-col">
        <AriaHeading slot="title" className={styles.title}>
          {title}
        </AriaHeading>
        {hasDescription ? (
          <p id={context?.descriptionId} className={styles.description}>
            {description}
          </p>
        ) : null}
        {children}
      </div>
      {showCloseButton ? (
        <CloseButton
          data-modal-close=""
          aria-label={closeLabel}
          isDisabled={context?.isBusy}
          onPress={close}
          className={styles.close}
        />
      ) : null}
    </div>
  );
}

export interface ModalBodyProps {
  /** Classes on the scrolling region. */
  className?: string;
  children: ReactNode;
}

/**
 * The content between the header and the footer: fields 16px apart. It
 * scrolls on its own when the panel reaches the window's height, with the
 * header and footer held in place. BoardUI's scroll fade is dropped; the
 * body scrolls plainly.
 */
export function ModalBody({ className, children }: ModalBodyProps) {
  return <div className={cx(styles.body, className)}>{children}</div>;
}

export interface ModalFooterProps {
  /**
   * The note on the left: the No connection note, a server error, or the
   * section's footer note. The only part that wraps; read out when it changes.
   */
  note?: ReactNode;
  className?: string;
  /** The buttons, dismiss first and primary last. */
  children: ReactNode;
}

export function ModalFooter({ note, className, children }: ModalFooterProps) {
  const context = useContext(ModalContext);
  const look = styles.variant[context?.variant ?? "default"];
  return (
    <div className={cx(styles.footer, look.footer, className)}>
      <p aria-live="polite" className={cx(styles.note, look.note)}>
        {note}
      </p>
      <div className={cx(styles.actions, look.actions)}>{children}</div>
    </div>
  );
}

/* -------------------------------------------------------------------- still */

export interface ModalStillProps {
  size?: ModalSize;
  /** Radius, border, fill and shadow. Defaults to the dialog's. */
  skin?: string;
  variant?: ModalVariant;
  isBusy?: boolean;
  className?: string;
  children: ReactNode;
}

/**
 * The open panel drawn in place, with no portal, scrim or focus trap: for the
 * proof page's still captures only. Screens use Modal.
 */
export function ModalStill({
  size = 480,
  skin = styles.skin,
  variant = "default",
  isBusy = false,
  className,
  children,
}: ModalStillProps) {
  const descriptionId = useId();
  return (
    <ModalContext.Provider
      value={{ descriptionId, setDescribed: noop, isBusy, variant }}
    >
      <div
        aria-busy={isBusy || undefined}
        className={cx(
          styles.frame,
          skin,
          "w-full",
          styles.size[size],
          styles.variant[variant].surface,
          className,
        )}
      >
        {children}
      </div>
    </ModalContext.Provider>
  );
}

function noop() {}

/** Style maps, exported for Drawer. */
export const modalStyles = styles;
