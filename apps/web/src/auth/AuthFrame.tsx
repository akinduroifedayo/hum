import type { ReactNode } from "react";
import { authCopy } from "../auth-copy.ts";
import { Icon } from "../shell/Icon.tsx";

/** The signed-out L-frame: the dock with only the mark, the status bar, the canvas. */
export function AuthFrame({
  status,
  leaving = false,
  children,
}: {
  status: string;
  /** The copy that fades out over the shell in the signed-in moment. */
  leaving?: boolean;
  children?: ReactNode;
}) {
  return (
    <div
      className={`shell auth-frame${leaving ? " is-leaving" : ""}`}
      inert={leaving}
      aria-hidden={leaving || undefined}
    >
      <div className="shell-dock" data-theme="dark">
        <div className="dock-brand" role="img" aria-label={authCopy.hum}>
          <Icon id="brand" size={20} />
        </div>
      </div>
      <main className="auth-canvas">{children}</main>
      <footer className="shell-status" data-theme="dark">
        <span role="status">{status}</span>
      </footer>
    </div>
  );
}
