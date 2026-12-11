// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see https://github.com/BoardUI/boardui/blob/c87984b/LICENSE
import type { HTMLAttributes, ReactNode } from "react";
import { I18nProvider, useLocale } from "react-aria-components";
import { cx } from "./cx.ts";

export type Direction = "ltr" | "rtl";

export interface DirectionProviderProps
  extends Omit<HTMLAttributes<HTMLDivElement>, "dir" | "lang" | "children"> {
  /** BCP 47 language tag. Arabic and Hebrew resolve to RTL. */
  locale: string;
  children: ReactNode;
}

/**
 * Keeps CSS direction, React Aria keyboard behaviour and portalled menus in
 * step. The `display: contents` boundary keeps the surrounding layout.
 */
export function DirectionProvider({
  locale,
  ...props
}: DirectionProviderProps) {
  return (
    <I18nProvider locale={locale}>
      <DirectionBoundary {...props} />
    </I18nProvider>
  );
}

function DirectionBoundary({
  children,
  className,
  ...props
}: Omit<DirectionProviderProps, "locale">) {
  const { locale, direction } = useLocale();
  return (
    <div
      {...props}
      lang={locale}
      dir={direction}
      className={cx("contents", className)}
    >
      {children}
    </div>
  );
}

/** Also works inside a React Aria I18nProvider. */
export function useDirection(): Direction {
  return useLocale().direction;
}
