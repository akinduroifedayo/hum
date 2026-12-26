// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see https://github.com/BoardUI/boardui/blob/c87984b/LICENSE
import type { ReactNode, Ref } from "react";
import {
  Tab as AriaTab,
  TabList as AriaTabList,
  type TabListProps as AriaTabListProps,
  TabPanel as AriaTabPanel,
  type TabPanelProps as AriaTabPanelProps,
  type TabProps as AriaTabProps,
  Tabs as AriaTabs,
  type TabsProps as AriaTabsProps,
  SelectionIndicator,
} from "react-aria-components";
import { cx } from "./cx.ts";
import { Glyph, type GlyphId } from "./glyph.tsx";

/**
 * Tabs, in Hum's look (DESIGN.md, Records › Tabs): a row of words on the
 * ground, 48px high, over one line. The open one is 600 with a 2px blue line
 * under it. No box, no fill.
 *   tab    14/20, `--text-secondary`; open `--text-primary`
 *   icon   optional 16px leading Hum glyph, takes the label colour
 *   count  optional trailing count, quiet
 *   disabled  the 0.45 fade
 *
 * When the tabs don't fit they scroll sideways in their own row.
 *
 * BoardUI's tinted count pill and colour fades are out. The underline is
 * React Aria's SelectionIndicator, moving by `translate` on `motion-thumb`
 * timing; it takes the new tab's width at once.
 *
 * Built on React Aria Tabs: roving-tabindex arrow-key navigation, automatic
 * activation, and TabList/TabPanel association.
 */

// i18n-ignore: Tailwind classes, not words
const styles = {
  tabs: "flex w-full flex-col gap-4",

  // Scrolls sideways in its own row, with no scroll bar drawn over the line.
  list: [
    "relative flex max-w-full min-w-0 items-stretch gap-5 overflow-x-auto overscroll-x-contain",
    "border-0 border-b border-solid border-hairline [scrollbar-width:none]",
  ].join(" "),

  tab: [
    "relative m-0 box-border inline-flex h-12 min-w-0 shrink-0 items-center gap-1.5 px-0.5",
    "font-sans text-[14px] leading-5 font-medium whitespace-nowrap text-text-secondary",
    "cursor-pointer select-none outline-none",
    "ui-hover:text-text-primary data-selected:font-semibold data-selected:text-text-primary",
    // Important, because the page's own focus rule puts the ring outside, where the row cuts it.
    "rounded-xs ui-focus:ui-focus-ring-inset! ui-disabled",
  ].join(" "),

  underline:
    "pointer-events-none absolute inset-x-0 bottom-0 h-0.5 bg-link motion-thumb",

  label: "min-w-0 truncate",

  count: "shrink-0 font-normal text-text-secondary tabular-nums",

  panel: "rounded-sm outline-none ui-focus:ui-focus-ring",
} as const;

export interface TabsProps extends Omit<AriaTabsProps, "className"> {
  className?: string;
  ref?: Ref<HTMLDivElement>;
}

export function Tabs({ className, ref, ...props }: TabsProps) {
  return (
    <AriaTabs ref={ref} {...props} className={cx(styles.tabs, className)} />
  );
}

export interface TabListProps<T extends object>
  extends Omit<AriaTabListProps<T>, "className"> {
  className?: string;
  ref?: Ref<HTMLDivElement>;
}

export function TabList<T extends object>({
  className,
  ref,
  ...props
}: TabListProps<T>) {
  return (
    <AriaTabList ref={ref} {...props} className={cx(styles.list, className)} />
  );
}

export interface TabProps extends Omit<AriaTabProps, "children" | "className"> {
  children?: ReactNode;
  /** Optional leading Hum glyph (16px). Takes the label colour. */
  icon?: GlyphId;
  /** Optional trailing count. */
  count?: ReactNode;
  className?: string;
  ref?: Ref<HTMLDivElement>;
}

export function Tab({
  className,
  children,
  icon,
  count,
  ref,
  ...props
}: TabProps) {
  return (
    <AriaTab ref={ref} {...props} className={cx(styles.tab, className)}>
      <SelectionIndicator className={styles.underline} />
      {icon ? <Glyph id={icon} size={16} /> : null}
      <span className={styles.label}>{children}</span>
      {count !== undefined && count !== null ? (
        <span className={styles.count}>{count}</span>
      ) : null}
    </AriaTab>
  );
}

export interface TabPanelProps extends Omit<AriaTabPanelProps, "className"> {
  className?: string;
  ref?: Ref<HTMLDivElement>;
}

export function TabPanel({ className, ref, ...props }: TabPanelProps) {
  return (
    <AriaTabPanel
      ref={ref}
      {...props}
      className={cx(styles.panel, className)}
    />
  );
}
