// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see https://github.com/BoardUI/boardui/blob/c87984b/LICENSE
import type { ReactNode } from "react";
import { createContext, useContext } from "react";
import {
  Button as AriaButton,
  Tag as AriaTag,
  TagGroup as AriaTagGroup,
  type TagGroupProps as AriaTagGroupProps,
  TagList as AriaTagList,
  type TagProps as AriaTagProps,
} from "react-aria-components";
import { cx } from "./cx.ts";
import { Glyph, type GlyphId } from "./glyph.tsx";
import { HintText } from "./hint-text.tsx";
import { Label } from "./label.tsx";

/**
 * Tag group: a set of tags to filter by, pick from, or prune: crews,
 * skills, people on a work order, labels on an asset.
 *
 *   <TagGroup label="Crews" selectionMode="multiple" defaultSelectedKeys={["a"]}>
 *     <Tag id="a">Crew A</Tag>
 *     <Tag id="b">Crew B</Tag>
 *   </TagGroup>
 *
 *   <TagGroup label="Skills" items={skills} onRemove={(keys) => drop(keys)}>
 *     {(skill) => <Tag>{skill.name}</Tag>}
 *   </TagGroup>
 *
 * Hum's look (DESIGN.md › Shapes, inline chips; the `at-chip` style): a
 * `--bg-elevated` tag with a `--border-strong` line on `--radius-sm` (6px),
 * 12px / 600 ink, 28px tall (Hum's small control), or 22px with
 * `size="small"` (Hum's chip height). With a `selectionMode`, tags toggle,
 * hover lays the hairline overlay, and a selected tag is an ink fill with
 * sheet-coloured text (the theme map's Ink for selected, not BoardUI's
 * accent blue). With `onRemove`, each tag gets a small `close` button and
 * Backspace or Delete removes the focused tag. BoardUI's ten Chip colours
 * are out: a tag is neutral, and a status goes in a Badge with its icon.
 *
 * Field anatomy follows DESIGN.md › Field labels (web): label, the tags,
 * the error, then the help line, 6px apart.
 *
 * Built on React Aria's TagGroup, a grid: Tab enters it once, arrows move
 * between tags, Space and Enter toggle selection, and screen readers hear
 * the tag count, each label and whether it is selected.
 */

export type TagSize = "medium" | "small";

const SizeContext = createContext<TagSize>("medium");

export interface TagGroupProps<T extends object>
  extends Omit<AriaTagGroupProps, "className" | "children"> {
  label?: ReactNode;
  /** Adds `(optional)` after the label. */
  isOptional?: boolean;
  hint?: ReactNode;
  /** Shows `errorMessage` under the tags, before the hint. */
  isInvalid?: boolean;
  errorMessage?: ReactNode;
  /** Shown in place of the tags when there are none. */
  emptyState?: ReactNode;
  /** 28px tags (default) or 22px. */
  size?: TagSize;
  /** Tags from data; render each with the children function. */
  items?: Iterable<T>;
  children: ReactNode | ((item: T) => ReactNode);
  className?: string;
}

export function TagGroup<T extends object>({
  label,
  isOptional,
  hint,
  isInvalid = false,
  errorMessage,
  emptyState,
  size = "medium",
  items,
  children,
  className,
  ...props
}: TagGroupProps<T>) {
  return (
    <AriaTagGroup
      {...props}
      className={cx("flex min-w-0 flex-col items-start gap-1.5", className)}
    >
      {label ? <Label isOptional={isOptional}>{label}</Label> : null}
      <SizeContext.Provider value={size}>
        <AriaTagList
          items={items}
          renderEmptyState={
            emptyState
              ? () => (
                  <span className="py-1 font-sans text-body text-text-tertiary">
                    {emptyState}
                  </span>
                )
              : undefined
          }
          className="flex max-w-full min-w-0 flex-wrap gap-1.5 outline-none"
          render={(gridProps, { state }) => {
            const allDisabled =
              state.collection.size > 0 &&
              [...state.collection].every(({ key }) =>
                state.selectionManager.isDisabled(key),
              );
            return (
              <div
                {...gridProps}
                tabIndex={allDisabled ? -1 : gridProps.tabIndex}
              />
            );
          }}
        >
          {children}
        </AriaTagList>
      </SizeContext.Provider>
      {isInvalid && errorMessage ? (
        <HintText isInvalid>{errorMessage}</HintText>
      ) : null}
      {hint ? <HintText>{hint}</HintText> : null}
    </AriaTagGroup>
  );
}

export interface TagProps extends Omit<AriaTagProps, "className" | "children"> {
  /** A 14px icon before the label (12px small). */
  icon?: GlyphId;
  className?: string;
  children: ReactNode;
}

const styles = {
  tag: [
    "box-border inline-flex max-w-full min-w-0 items-center gap-1",
    "rounded-sm border border-solid border-strong bg-elevated",
    "font-sans text-pill text-text-primary outline-none",
    "data-selected:border-transparent data-selected:bg-text-primary data-selected:text-sheet",
    "ui-focus:ui-focus-ring ui-disabled",
  ].join(" "),
  size: {
    medium: "h-7 px-2",
    small: "h-5.5 px-1.5",
  },
  removable: { medium: "pe-1", small: "pe-0.5" },
  hover:
    "not-data-selected:ui-hover:shadow-[inset_0_0_0_999px_var(--border-hairline)]",
  remove: [
    "m-0 flex shrink-0 cursor-pointer items-center justify-center rounded-xs border-0 bg-transparent p-0",
    "text-current opacity-60 outline-none",
    "ui-hover:opacity-100 ui-hover:shadow-[inset_0_0_0_999px_var(--border-hairline)]",
    // Hum's ring when the × holds keyboard focus (#881 F-B), drawn inside its
    // edge: an outer ring and gap would crowd the 22px tag.
    "data-focus-visible:opacity-100 data-focus-visible:ui-focus-ring-inset",
  ].join(" "),
  removeSize: { medium: "size-5", small: "size-4" },
  icon: { medium: 14, small: 12 },
} as const;

export function Tag({ icon, className, children, ...props }: TagProps) {
  const size = useContext(SizeContext);

  return (
    <AriaTag
      {...props}
      textValue={
        props.textValue ?? (typeof children === "string" ? children : undefined)
      }
      className={({ selectionMode, allowsRemoving }) => {
        const allowsSelection = selectionMode !== "none";
        return cx(
          styles.tag,
          styles.size[size],
          allowsRemoving && styles.removable[size],
          allowsSelection ? "cursor-pointer" : "cursor-default",
          allowsSelection && styles.hover,
          className,
        );
      }}
    >
      {({ allowsRemoving }) => (
        <>
          {icon ? <Glyph id={icon} size={styles.icon[size]} /> : null}
          <span className="min-w-0 truncate">{children}</span>
          {allowsRemoving ? (
            <AriaButton
              slot="remove"
              className={cx(styles.remove, styles.removeSize[size])}
            >
              <Glyph id="close" size={styles.icon[size]} />
            </AriaButton>
          ) : null}
        </>
      )}
    </AriaTag>
  );
}
