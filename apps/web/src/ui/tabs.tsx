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
import { segmentedControlStyles } from "./segmented-control.tsx";

/**
 * Tabs, in Hum's look: Hum's web tabs are segmented tabs (the close-out
 * settings tabs, view switchers; DESIGN.md › Inputs & Segmented Controls), so
 * the tab list is the SegmentedControl's tray and the selected tab sits on
 * its raised thumb.
 *   tab    12px across, `--radius-sm`, Geist 13px / 600, `--text-secondary`;
 *          selected `--text-primary` on the thumb
 *   icon   optional 16px leading Hum glyph, takes the label colour
 *   count  optional trailing count in mono, `--text-muted`
 *
 * BoardUI's blue underline is out (selected is Ink, never a blue accent, and
 * Hum names no underline tab), as are its tinted count pill and colour fades.
 * The thumb is React Aria's SelectionIndicator, moving by `translate` on
 * `motion-thumb` timing; it takes the new tab's size at once.
 *
 * Built on React Aria Tabs: roving-tabindex arrow-key navigation, automatic
 * activation, and TabList/TabPanel association.
 */

const styles = {
  tabs: "flex w-full flex-col gap-4 data-[orientation=vertical]:flex-row",

  list: cx(
    segmentedControlStyles.track,
    "self-start data-[orientation=vertical]:h-auto data-[orientation=vertical]:flex-col",
    "data-[orientation=vertical]:*:h-(--height-btn-secondary)",
  ),

  tab: cx(segmentedControlStyles.segment, "gap-1.5"),

  count: "relative shrink-0 font-mono text-meta text-text-tertiary",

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
      <SelectionIndicator className={segmentedControlStyles.thumb} />
      {icon ? <Glyph id={icon} size={16} className="relative" /> : null}
      <span className={segmentedControlStyles.label}>{children}</span>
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
