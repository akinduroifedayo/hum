// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see https://github.com/BoardUI/boardui/blob/c87984b/LICENSE
import { t } from "@hum/i18n/web-ui";
import {
  createContext,
  type KeyboardEvent,
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type {
  MenuItemProps as AriaMenuItemProps,
  Key,
} from "react-aria-components";
import {
  Autocomplete as AriaAutocomplete,
  Button as AriaButton,
  Header as AriaHeader,
  Input as AriaInput,
  Menu as AriaMenu,
  MenuItem as AriaMenuItem,
  MenuSection as AriaMenuSection,
  SearchField as AriaSearchField,
} from "react-aria-components";
import { useModalDialog } from "../modal-dialog.ts";
import { cx } from "./cx.ts";
import { useDirection } from "./direction.tsx";
import { Glyph, type GlyphId } from "./glyph.tsx";
import { openedByKeyboard } from "./menu.tsx";

/**
 * Command palette: a searchable list of destinations, opened with ⌘K or
 * Ctrl+K. Mount it to open it; it calls `onClose` when it has shut.
 *
 *   <CommandPalette aria-label="Command menu" … onAction={run} onClose={…}>
 *     <CommandPaletteSection title="Go to">
 *       <CommandPaletteItem id="assets" icon="asset">Assets</CommandPaletteItem>
 *     </CommandPaletteSection>
 *   </CommandPalette>
 *
 * React Aria's Autocomplete around a SearchField and a Menu, as in BoardUI:
 * focus stays in the field while the arrows move the menu's active row,
 * Enter runs it. Hum's dialogs are native `<dialog>`s opened by
 * `useModalDialog`, so the frame is one (DESIGN.md › Command menu › Input,
 * focus and motion): one modal, the page inert behind it, the scrim its
 * backdrop, focus back to the opener when it unmounts. The caller filters the
 * rows itself and keeps their order. Escape closes at once, query or not.
 *
 * Hum's skin (DESIGN.md › Command menu › Frame and layout): `--bg-sheet`,
 * the hairline, `--radius-sheet` and `--shadow-float` over `--scrim`, 520px
 * wide 12% down; `narrow` (below 768px or at 200% text) is full width at the
 * top with 44px rows and no key hints. BoardUI's gliding highlight, blur,
 * scroll fade, clear button and Remix icons are out. A pointer open pops
 * with `motion-pop` from the edge nearest `trigger`; a keyboard open or close
 * moves nothing.
 */

const NarrowContext = createContext(false);

// i18n-ignore: Tailwind classes, not words
const styles = {
  // The dialog is the whole visible viewport; its backdrop is the scrim.
  frame: [
    "fixed top-0 left-0 m-0 box-border h-[var(--command-viewport,100dvh)] max-h-none w-full max-w-none overflow-y-auto overscroll-contain border-0 bg-transparent p-0 font-sans text-text-primary outline-none",
    "backdrop:bg-scrim backdrop:transition-opacity backdrop:duration-(--duration-popover) backdrop:ease-out",
    "data-entering:backdrop:opacity-0 data-exiting:backdrop:opacity-0 data-exiting:backdrop:duration-(--duration-popover-exit) ui-reduce:backdrop:duration-150",
  ].join(" "),
  frameWide:
    "flex items-start justify-center px-4 pt-[max(16px,calc(var(--command-viewport,100dvh)*0.12))] pb-6",
  frameNarrow: "block",
  panel:
    "box-border flex max-h-full min-h-0 flex-col overflow-y-auto overscroll-contain scroll-pt-24 scroll-pb-10 border-solid border-hairline bg-sheet shadow-float outline-none motion-pop",
  panelWide: "w-[520px] max-w-full rounded-sheet border",
  panelNarrow:
    "w-full border-0 border-b pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]",
  header:
    "sticky top-0 z-10 shrink-0 bg-sheet border-0 border-b border-solid border-hairline",
  searchRow: "flex min-h-11 items-center gap-2 ps-4 pe-1",
  field: "flex min-w-0 flex-1",
  // The active row carries the focus outline; `!` beats the shell's own ring.
  input:
    "min-w-0 flex-1 border-0 bg-transparent p-0 font-sans text-text-primary outline-none! placeholder:text-text-tertiary [&::-webkit-search-cancel-button]:hidden",
  close:
    "flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-sm border-0 bg-transparent p-0 text-text-secondary outline-none ui-hover:bg-tray data-focus-visible:ui-focus-ring",
  scope: "m-0 px-4 pb-2 text-help text-text-secondary wrap-break-word",
  list: "m-0 flex min-h-24 shrink-0 flex-col gap-0.5 p-2 outline-none",
  empty:
    "flex flex-col items-center gap-1 px-4 py-6 text-center text-body text-text-secondary",
  hints:
    "sticky bottom-0 z-10 bg-elevated flex min-h-9 shrink-0 flex-wrap items-center gap-x-4 border-0 border-t border-solid border-hairline px-4 text-help text-text-secondary",
  row: [
    "box-border flex w-full shrink-0 cursor-pointer items-center gap-2 rounded-sm px-2 py-2 text-start font-sans text-row-title text-text-primary no-underline outline-none",
    "data-focused:bg-signal-focus-bg data-focused:ui-focus-ring-inset",
  ].join(" "),
  icon: "flex size-6 shrink-0 items-center justify-center text-text-secondary",
  section: "m-0 flex flex-col gap-0.5 p-0 [&:not(:first-child)]:pt-2",
  sectionTitle:
    "px-2 pt-1 pb-1 font-sans text-meta font-semibold text-text-secondary",
} as const;

export interface CommandPaletteProps {
  /** The dialog's and the menu's name. */
  "aria-label": string;
  /** The search field's name. */
  searchLabel: string;
  placeholder: string;
  /** A line under the field: what the commands are for. */
  scope?: ReactNode;
  inputValue: string;
  onInputChange: (value: string) => void;
  /** A row was chosen. The palette stays open until the caller unmounts it. */
  onAction: (key: Key) => void;
  /** Escape, Close or the scrim shut it; unmount it now. */
  onClose: () => void;
  /** Shown in the list when it has no rows: a message, then a hint. */
  emptyState: readonly string[];
  /** The polite live status: the empty and no-match messages. */
  status: ReactNode;
  /** Below 768px or at 200% text. */
  narrow?: boolean;
  /** The button that opened it, for a pointer open's origin. */
  trigger?: HTMLElement | null;
  children: ReactNode;
}

type Phase = "entering" | "open" | "exiting";

export function CommandPalette({
  "aria-label": label,
  searchLabel,
  placeholder,
  scope,
  inputValue,
  onInputChange,
  onAction,
  onClose,
  emptyState,
  status,
  narrow = false,
  trigger,
  children,
}: CommandPaletteProps) {
  const direction = useDirection();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  // Opens the dialog as the header attaches, before the field's autoFocus.
  const openRef = useModalDialog(dialogRef);
  // A keyboard open shows at once; a pointer open pops in.
  const [phase, setPhase] = useState<Phase>(() =>
    openedByKeyboard() ? "open" : "entering",
  );
  const closed = useRef(false);
  const close = useRef(onClose);
  close.current = onClose;
  const shut = () => {
    if (closed.current) return;
    closed.current = true;
    close.current();
  };

  // A pointer open: lay out the entering state in the open dialog, then let
  // it go, popping from the trigger's middle.
  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (phase !== "entering" || !panel) return;
    if (trigger) {
      const from = trigger.getBoundingClientRect();
      const to = panel.getBoundingClientRect();
      panel.style.setProperty(
        "--trigger-anchor-point",
        `${from.left + from.width / 2 - to.left}px 0px`,
      );
    }
    void panel.offsetHeight;
    const frame = requestAnimationFrame(() => setPhase("open"));
    return () => cancelAnimationFrame(frame);
  }, [phase, trigger]);

  // Fit the visible viewport, above an on-screen keyboard.
  useEffect(() => {
    const viewport = window.visualViewport;
    const dialog = dialogRef.current;
    if (!viewport || !dialog) return;
    const fit = () =>
      dialog.style.setProperty("--command-viewport", `${viewport.height}px`);
    fit();
    viewport.addEventListener("resize", fit);
    return () => viewport.removeEventListener("resize", fit);
  }, []);

  // A pointer close pops out, then the palette unmounts.
  useEffect(() => {
    const panel = panelRef.current;
    if (phase !== "exiting" || !panel) return;
    const done = (e: TransitionEvent) => {
      if (e.target === panel) shut();
    };
    panel.addEventListener("transitionend", done);
    const fallback = setTimeout(shut, 400);
    return () => {
      panel.removeEventListener("transitionend", done);
      clearTimeout(fallback);
    };
  });

  const dismiss = (byPointer: boolean) => {
    if (byPointer) setPhase("exiting");
    else shut();
  };

  const onKeyDownCapture = (e: KeyboardEvent<HTMLDialogElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Escape") {
      // Before the field, which would clear its text instead.
      e.preventDefault();
      e.stopPropagation();
      dismiss(false);
    } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
      // Already open: back to the field, its text kept.
      e.preventDefault();
      e.stopPropagation();
      inputRef.current?.focus();
    }
  };

  const motion = {
    "data-entering": phase === "entering" || undefined,
    "data-exiting": phase === "exiting" || undefined,
  };

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the scrim is a pointer target; Escape and Close are its keys.
    <dialog
      ref={dialogRef}
      aria-label={label}
      dir={direction}
      {...motion}
      onKeyDownCapture={onKeyDownCapture}
      onCancel={(e) => {
        e.preventDefault();
        dismiss(false);
      }}
      onClick={(e) => {
        // The wide scrim; narrow keeps the space under the panel inert.
        if (e.target === e.currentTarget && !narrow) dismiss(true);
      }}
      className={cx(
        styles.frame,
        narrow ? styles.frameNarrow : styles.frameWide,
      )}
    >
      <div
        ref={panelRef}
        {...motion}
        className={cx(
          styles.panel,
          narrow ? styles.panelNarrow : styles.panelWide,
        )}
      >
        <NarrowContext.Provider value={narrow}>
          <AriaAutocomplete
            inputValue={inputValue}
            onInputChange={onInputChange}
          >
            <div ref={openRef} className={styles.header}>
              <div className={styles.searchRow}>
                <Glyph id="search" className="text-text-secondary" />
                <AriaSearchField
                  aria-label={searchLabel}
                  autoFocus
                  className={styles.field}
                >
                  <AriaInput
                    ref={inputRef}
                    placeholder={placeholder}
                    className={cx(
                      styles.input,
                      narrow ? "text-[16px]" : "text-body",
                    )}
                  />
                </AriaSearchField>
                <AriaButton
                  aria-label={t("web-ui.command-palette.close")}
                  onPress={(e) =>
                    dismiss(
                      e.pointerType !== "keyboard" &&
                        e.pointerType !== "virtual",
                    )
                  }
                  className={styles.close}
                >
                  <Glyph id="close" />
                </AriaButton>
              </div>
              {scope ? <p className={styles.scope}>{scope}</p> : null}
            </div>
            <AriaMenu
              aria-label={label}
              autoFocus="first"
              // Up and Down stop at the ends.
              shouldFocusWrap={false}
              onAction={onAction}
              renderEmptyState={() => (
                <div className={styles.empty}>
                  {emptyState.map((line, i) => (
                    <p key={line} className={cx("m-0", i > 0 && "text-help")}>
                      {line}
                    </p>
                  ))}
                </div>
              )}
              className={styles.list}
            >
              {children}
            </AriaMenu>
          </AriaAutocomplete>
          {narrow ? null : (
            <div aria-hidden="true" className={styles.hints}>
              <Hint keys="↑ ↓">{t("web-ui.command-palette.move")}</Hint>
              <Hint keys="↵">{t("web-ui.command-palette.open")}</Hint>
              <Hint keys={t("web-ui.command-palette.escapeKey")}>
                {t("web-ui.command-palette.close")}
              </Hint>
            </div>
          )}
        </NarrowContext.Provider>
      </div>
      <div role="status" className="sr-only">
        {status}
      </div>
    </dialog>
  );
}

function Hint({ keys, children }: { keys: string; children: ReactNode }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className="text-text-tertiary">{keys}</span>
      {children}
    </span>
  );
}

export interface CommandPaletteItemProps
  extends Omit<AriaMenuItemProps, "children" | "className"> {
  /** A 16px Hum icon in the leading 24px slot. */
  icon?: GlyphId;
  children: ReactNode;
}

export function CommandPaletteItem({
  icon,
  textValue,
  children,
  ...props
}: CommandPaletteItemProps) {
  const narrow = useContext(NarrowContext);
  return (
    <AriaMenuItem
      {...props}
      textValue={
        textValue ?? (typeof children === "string" ? children : undefined)
      }
      className={cx(styles.row, narrow ? "min-h-11" : "min-h-10")}
    >
      {({ isFocused }) => (
        <>
          {icon ? (
            <span className={styles.icon}>
              <Glyph id={icon} />
            </span>
          ) : null}
          <span className="min-w-0 flex-1 wrap-break-word">{children}</span>
          {isFocused && !narrow ? (
            <span
              aria-hidden="true"
              className="shrink-0 text-help text-text-tertiary"
            >
              ↵
            </span>
          ) : null}
        </>
      )}
    </AriaMenuItem>
  );
}

export interface CommandPaletteSectionProps {
  /** The group's heading. */
  title: ReactNode;
  children: ReactNode;
}

export function CommandPaletteSection({
  title,
  children,
}: CommandPaletteSectionProps) {
  return (
    <AriaMenuSection className={styles.section}>
      <AriaHeader className={styles.sectionTitle}>{title}</AriaHeader>
      {children}
    </AriaMenuSection>
  );
}
