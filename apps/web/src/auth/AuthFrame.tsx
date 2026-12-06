import type { ReactNode } from "react";
import { authCopy } from "../auth-copy.ts";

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
      <header className="shell-top">
        <div className="top-site" role="img" aria-label={authCopy.hum}>
          <span className="top-mark" />
        </div>
      </header>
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
