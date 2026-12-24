import type { ComponentProps, ReactNode } from "react";
import { FormSheet } from "../asset-types/ui";
import { useShell } from "../shell/ui";

/**
 * A form sheet with the camera over it, so what was filled in stays. An iPhone
 * shows a page only over the page in front, so there the camera is inside the
 * sheet; Android's sheet leaves the system bars' height out of what it holds,
 * so there it stands beside it.
 */
export function ScanSheet({
  camera,
  children,
  ...sheet
}: Omit<ComponentProps<typeof FormSheet>, "androidSystemInsets"> & {
  /** The open `ScanScreen`, or nothing. */
  camera: ReactNode;
}) {
  const ios = useShell().platform === "ios";
  return (
    <>
      <FormSheet androidSystemInsets {...sheet}>
        {children}
        {ios ? camera : null}
      </FormSheet>
      {ios ? null : camera}
    </>
  );
}
