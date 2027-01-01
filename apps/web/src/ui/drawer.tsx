// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see https://github.com/BoardUI/boardui/blob/c87984b/LICENSE
import type { ReactNode } from "react";
import type {
  DialogRenderProps,
  ModalOverlayProps,
} from "react-aria-components";
import {
  Modal as AriaModal,
  ModalOverlay as AriaModalOverlay,
} from "react-aria-components";
import { cx } from "./cx.ts";
import { useDirection } from "./direction.tsx";
import {
  ModalBody,
  ModalDialog,
  ModalFooter,
  ModalHeader,
  ModalScrim,
  ModalTrigger,
  modalStyles,
} from "./modal.tsx";
import { SheetDrag } from "./sheet-drag-slot.tsx";

/**
 * Drawer: Hum's 440px side sheet with a scrim (Schedule changes, Proposal;
 * DESIGN.md › Dialogs (web)). It is Modal's sibling on the same React Aria
 * ModalOverlay, so focus is trapped and returns to the trigger, the page
 * behind is inert, and Esc closes it (not while `isBusy`). A press on the
 * scrim leaves it open (P5, #881). The header, body, footer and trigger are
 * Modal's, re-exported under Drawer names, so focus on open and the close
 * follow the dialog defaults.
 *
 *   <DrawerTrigger>
 *     <Button>Schedule changes</Button>
 *     <Drawer>
 *       {({ close }) => (
 *         <>
 *           <DrawerHeader title="Schedule changes" />
 *           <DrawerBody>…</DrawerBody>
 *           <DrawerFooter>…</DrawerFooter>
 *         </>
 *       )}
 *     </Drawer>
 *   </DrawerTrigger>
 *
 * `end` is flush to the trailing edge, full height, `--bg-sheet` with a
 * hairline on its inner edge and `--shadow-sheet`, no radius; it slides in
 * with `motion-sheet`, from the left in RTL. `bottom` is a full-width sheet
 * with `--radius-sheet` top corners and the safe-area inset, sliding up with
 * `motion-sheet motion-sheet-up`, and it can be dragged down to close it
 * (`SheetDrag`, Motion use 1). The side sheet has no drag.
 */

/** BoardUI's `start` and `top` edges are dropped: Hum has no such sheet. */
export type DrawerPlacement = "end" | "bottom";

// i18n-ignore: Tailwind classes, not words
const styles = {
  overlay: "p-0",
  placement: {
    end: {
      overlay: "items-stretch justify-end",
      modal: "h-full max-h-full w-[440px] max-w-full motion-sheet",
      skin: "border-s border-hairline bg-sheet shadow-sheet",
      surface: "flex-1",
    },
    bottom: {
      overlay: "items-end pt-8",
      modal: "max-h-full w-full motion-sheet motion-sheet-up",
      skin: "rounded-t-sheet border-t border-hairline bg-sheet shadow-sheet",
      surface: "pb-[env(safe-area-inset-bottom)]",
    },
  },
} as const;

export interface DrawerProps
  extends Omit<
    ModalOverlayProps,
    "children" | "className" | "style" | "isKeyboardDismissDisabled"
  > {
  /** The edge the sheet comes from. `end` follows the reading direction. */
  placement?: DrawerPlacement;
  /** While a request runs: × and Esc do nothing. */
  isBusy?: boolean;
  /** Accessible name when the content has no DrawerHeader title. */
  "aria-label"?: string;
  /** Classes on the panel surface. */
  className?: string;
  /** Classes on the full-screen overlay. */
  overlayClassName?: string;
  children: ReactNode | ((renderProps: DialogRenderProps) => ReactNode);
}

// BoardUI's sm/md/lg widths are dropped: Hum's side sheets are 440px.
export function Drawer({
  placement = "end",
  isBusy = false,
  "aria-label": ariaLabel,
  className,
  overlayClassName,
  isDismissable = false,
  children,
  ...props
}: DrawerProps) {
  const direction = useDirection();
  const edge = styles.placement[placement];
  const dialog = (
    <ModalDialog
      aria-label={ariaLabel}
      isBusy={isBusy}
      skin={edge.skin}
      className={cx(edge.surface, className)}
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
      className={cx(
        modalStyles.overlay,
        styles.overlay,
        edge.overlay,
        overlayClassName,
      )}
    >
      {({ isEntering, isExiting }) => (
        <>
          <ModalScrim isEntering={isEntering} isExiting={isExiting} />
          <AriaModal className={cx(modalStyles.modal, edge.modal)}>
            {placement === "bottom" ? (
              <SheetDrag isBusy={isBusy}>{dialog}</SheetDrag>
            ) : (
              dialog
            )}
          </AriaModal>
        </>
      )}
    </AriaModalOverlay>
  );
}

/** Style maps, exported for the proof page's still capture. */
export const drawerStyles = styles;

export type {
  ModalBodyProps as DrawerBodyProps,
  ModalFooterProps as DrawerFooterProps,
  ModalHeaderProps as DrawerHeaderProps,
  ModalTriggerProps as DrawerTriggerProps,
} from "./modal.tsx";
export {
  ModalBody as DrawerBody,
  ModalFooter as DrawerFooter,
  ModalHeader as DrawerHeader,
  ModalTrigger as DrawerTrigger,
};
