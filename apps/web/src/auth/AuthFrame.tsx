import type { ReactNode } from "react";
import { authCopy } from "../auth-copy.ts";
import { HumMark } from "../shell/HumMark.tsx";

/**
 * The signed-out L-frame: the dock with only the mark, the status bar, the
 * canvas. Below 768px `auth.css` lays the same dock out as a top bar and
 * hides the status bar.
 */
export function AuthFrame({
  status = null,
  leaving = false,
  children,
}: {
  /** The state at the bar's right, such as `No connection`; `Hum` sits left. */
  status?: string | null;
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
          <HumMark height={20} />
        </div>
      </div>
      <main className="auth-canvas">{children}</main>
      <footer className="shell-status" data-theme="dark">
        <span>{authCopy.hum}</span>
        <span className="status-sync" role="status">
          {status}
        </span>
      </footer>
    </div>
  );
}
