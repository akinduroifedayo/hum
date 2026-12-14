import type { ReactNode } from "react";
import { Menu, MenuTrigger } from "@/menu.tsx";
import { Icon } from "../shell/Icon.tsx";

/** A row's bordered `⋯` and its menu, which opens above a dialog too. */
export function RowMore({
  label,
  children,
  ...data
}: {
  label: string;
  children: ReactNode;
  [data: `data-${string}`]: string;
}) {
  return (
    <MenuTrigger>
      <button
        type="button"
        className="hum-btn hum-btn--secondary dpm-more"
        aria-label={label}
        {...data}
      >
        <Icon id="more" size={14} />
      </button>
      <Menu placement="bottom end" aria-label={label}>
        {children}
      </Menu>
    </MenuTrigger>
  );
}
