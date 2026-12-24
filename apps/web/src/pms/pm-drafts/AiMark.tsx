import type { ReactNode } from "react";
import { Badge } from "@/badge.tsx";

/** What Hum drafted and nobody has checked yet: the AI icon and its word. */
export function AiMark({
  hidden = false,
  children,
}: {
  /** The control or field around it already says it to a reader. */
  hidden?: boolean;
  children: ReactNode;
}) {
  return (
    <Badge color="focus" icon="sparkles" aria-hidden={hidden || undefined}>
      {children}
    </Badge>
  );
}
