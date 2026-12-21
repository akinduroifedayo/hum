// Adapted from shadcn/ui item (22bc2521ad) for Hum.
// Copyright (c) 2023 shadcn. MIT, see SHADCN-LICENSE.md.
import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cx } from "./cx.ts";

export function ItemGroup({ className, ...props }: ComponentProps<"ul">) {
  return (
    <ul
      data-slot="item-group"
      className={cx("hum-item-group", className)}
      {...props}
    />
  );
}
const item = cva("hum-item", {
  variants: { size: { default: "", sm: "is-compact" } },
  defaultVariants: { size: "default" },
});

export function Item({
  className,
  size,
  ...props
}: ComponentProps<"li"> & VariantProps<typeof item>) {
  return (
    <li data-slot="item" className={cx(item({ size }), className)} {...props} />
  );
}

export function ItemContent({ className, ...props }: ComponentProps<"span">) {
  return (
    <span
      data-slot="item-content"
      className={cx("hum-item-content", className)}
      {...props}
    />
  );
}

export function ItemTitle({ className, ...props }: ComponentProps<"span">) {
  return (
    <span
      data-slot="item-title"
      className={cx("hum-item-title", className)}
      {...props}
    />
  );
}

export function ItemDescription({
  className,
  ...props
}: ComponentProps<"span">) {
  return (
    <span
      data-slot="item-description"
      className={cx("hum-item-description", className)}
      {...props}
    />
  );
}

export function ItemActions({ className, ...props }: ComponentProps<"span">) {
  return (
    <span
      data-slot="item-actions"
      className={cx("hum-item-actions", className)}
      {...props}
    />
  );
}
