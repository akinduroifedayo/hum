// Adapted from shadcn/ui empty (bfd524fb20) for Hum.
// Copyright (c) 2023 shadcn. MIT, see SHADCN-LICENSE.md.
import type { ComponentProps } from "react";
import { cx } from "./cx.ts";

export function Empty({ className, ...props }: ComponentProps<"div">) {
  return (
    <div data-slot="empty" className={cx("hum-empty", className)} {...props} />
  );
}

export function EmptyTitle({ className, ...props }: ComponentProps<"h3">) {
  return (
    <h3
      data-slot="empty-title"
      className={cx("hum-type-title-section", className)}
      {...props}
    />
  );
}

export function EmptyDescription(props: ComponentProps<"p">) {
  return <p data-slot="empty-description" {...props} />;
}

export function EmptyContent(props: ComponentProps<"div">) {
  return <div data-slot="empty-content" {...props} />;
}
