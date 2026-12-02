import type { ReactNode } from "react";
import type { IconId } from "../shell-model.ts";

// 24px line icons drawn for the shell: 1.5px strokes in currentColor.
const paths: Record<IconId, ReactNode> = {
  brand: (
    <>
      <path d="M6 10v4" />
      <path d="M10 6v12" />
      <path d="M14 8v8" />
      <path d="M18 10.5v3" />
    </>
  ),
  doc: (
    <>
      <rect x="5" y="3" width="14" height="18" rx="2" />
      <path d="M8.5 8h7M8.5 12h7M8.5 16h4" />
    </>
  ),
  calendar: (
    <>
      <rect x="4" y="5" width="16" height="15" rx="2" />
      <path d="M4 10h16M8.5 3v4M15.5 3v4" />
    </>
  ),
  motor: (
    <>
      <rect x="3" y="7" width="13" height="10" rx="2" />
      <path d="M7 7v10M10 7v10M13 7v10" />
      <path d="M16 12h3M19 10v4h1.5v-4z" />
      <path d="M6 17v2M13 17v2M4.5 19h10" />
    </>
  ),
  cube: (
    <>
      <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z" />
      <path d="M4 7.5l8 4.5 8-4.5M12 12v9" />
    </>
  ),
  bars: <path d="M5 20v-6M9.67 20V9M14.33 20v-5M19 20V7" />,
  gear: (
    <>
      <path d="M10.34 5.20 L10.66 3.10 L13.34 3.10 L13.66 5.20 L15.63 6.02 L17.34 4.76 L19.24 6.66 L17.98 8.37 L18.80 10.34 L20.90 10.66 L20.90 13.34 L18.80 13.66 L17.98 15.63 L19.24 17.34 L17.34 19.24 L15.63 17.98 L13.66 18.80 L13.34 20.90 L10.66 20.90 L10.34 18.80 L8.37 17.98 L6.66 19.24 L4.76 17.34 L6.02 15.63 L5.20 13.66 L3.10 13.34 L3.10 10.66 L5.20 10.34 L6.02 8.37 L4.76 6.66 L6.66 4.76 L8.37 6.02 Z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="6" />
      <path d="M15.5 15.5L20 20" />
    </>
  ),
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
};

export function Icon({ id, size = 18 }: { id: IconId; size?: number }) {
  return (
    <svg
      className="shell-icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={id === "brand" ? 2.25 : 1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {paths[id]}
    </svg>
  );
}
