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
 * Tabs, in Hum's look (design lead's #881 target, board 01): a row of words
 * on a hairline, the open one in ink with a 2px violet underline.
 *   tab    Geist 13px / 600, `--text-secondary`; open `--text-primary`;
 *          20px apart, no fill
 *   underline  2px `--tab-current-fg`, the tab underline the Violet Rule
 *          names (DESIGN.md, Pass 2 look); the label stays ink
 *   icon   optional 16px leading Hum glyph, takes the label colour
 *   count  optional trailing count in mono, `--text-muted`
 *   disabled  the 0.45 fade
 *
 * BoardUI's underline stays, in Hum's violet, never a blue accent. Its
 * tinted count pill and colour fades are out. The underline is React Aria's
 * SelectionIndicator, moving by `translate` on `motion-thumb` timing; it
 * takes the new tab's width at once.
 *
 * Built on React Aria Tabs: roving-tabindex arrow-key navigation, automatic
 * activation, and TabList/TabPanel association.
 */

// i18n-ignore: Tailwind classes, not words
const styles = {
  tabs: "flex w-full flex-col gap-4",

  list: "relative flex max-w-full min-w-0 items-stretch gap-5 border-0 border-b border-solid border-hairline",

  tab: [
    "relative m-0 box-border inline-flex h-9 min-w-0 shrink-0 items-center gap-1.5 px-0",
    "font-sans text-body font-semibold whitespace-nowrap text-text-secondary",
    "cursor-pointer select-none outline-none",
    "ui-hover:text-text-primary data-selected:text-text-primary",
    "rounded-xs ui-focus:ui-focus-ring ui-disabled",
  ].join(" "),

  // Sits on the list's hairline, so the open tab's line replaces it.
  underline:
    "pointer-events-none absolute inset-x-0 -bottom-px h-0.5 bg-tab-current motion-thumb",

  label: "min-w-0 truncate",

  count: "shrink-0 font-mono text-meta text-text-tertiary",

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
