// Adapted from shadcn/ui button-group (965285725a) for Hum.
// Copyright (c) 2023 shadcn. MIT, see SHADCN-LICENSE.md.
import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cx } from "./cx.ts";

const group = cva("hum-button-group", {
  variants: { variant: { joined: "is-joined", separate: "is-separate" } },
  defaultVariants: { variant: "joined" },
});

export function ButtonGroup({
  className,
  variant,
  ...props
}: ComponentProps<"fieldset"> & VariantProps<typeof group>) {
  return (
    <fieldset
      data-slot="button-group"
      className={cx(group({ variant }), className)}
      {...props}
    />
  );
}
