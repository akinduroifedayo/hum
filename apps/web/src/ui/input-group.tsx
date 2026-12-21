// Adapted from shadcn/ui input-group (a457945603) for Hum.
// Copyright (c) 2023 shadcn. MIT, see SHADCN-LICENSE.md.
import type { ComponentProps } from "react";
import { cx } from "./cx.ts";

export function InputGroup({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="input-group"
      className={cx("hum-input-group", className)}
      {...props}
    />
  );
}

export function InputGroupAddon({
  align = "inline-start",
  ...props
}: ComponentProps<"span"> & { align?: "inline-start" | "inline-end" }) {
  return <span data-slot="input-group-addon" data-align={align} {...props} />;
}

export function InputGroupInput({
  className,
  ...props
}: ComponentProps<"input">) {
  return (
    <input
      data-slot="input-group-control"
      className={cx("hum-input", className)}
      {...props}
    />
  );
}
