// Adapted from shadcn/ui kbd (8089ad74a1) for Hum.
// Copyright (c) 2023 shadcn. MIT, see SHADCN-LICENSE.md.
import type { ComponentProps } from "react";
import { cx } from "./cx.ts";

export function Kbd({ className, ...props }: ComponentProps<"kbd">) {
  return (
    <kbd data-slot="kbd" className={cx("hum-key", className)} {...props} />
  );
}
