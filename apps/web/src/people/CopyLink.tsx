import { iconSize } from "@hum/tokens";
import { useEffect, useState } from "react";
import { peopleCopy } from "../people-copy.ts";
import { Icon } from "../shell/Icon.tsx";

const COPIED_MS = 2000;

/**
 * Copies text that may still be on its way from the server. Safari keeps the
 * click's permission only through a ClipboardItem made during the click.
 */
export async function copyText(text: Promise<string>): Promise<boolean> {
  try {
    if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/plain": text.then((t) => new Blob([t], { type: "text/plain" })),
        }),
      ]);
    } else {
      await navigator.clipboard.writeText(await text);
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * `Copy invite link` / `Copy password reset link`: swaps to `Copied` with a check for
 * about two seconds (DESIGN.md "Copy link confirmation").
 */
export function CopyButton({
  label,
  name,
  primary = false,
  text = false,
  busy = false,
  onCopy,
}: {
  label: string;
  /** The label with whose link it is, where several buttons share a label. */
  name?: string;
  primary?: boolean;
  text?: boolean;
  busy?: boolean;
  /** Resolves true once the text is on the clipboard. */
  onCopy: () => Promise<boolean>;
}) {
  const [copied, setCopied] = useState(0);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(0), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);

  return (
    <>
      <button
        type="button"
        className={`${text ? "req-text-link" : primary ? "hum-btn hum-btn--primary" : "hum-btn hum-btn--secondary"} copy-button`}
        aria-label={name}
        aria-busy={busy}
        onClick={() => {
          if (busy) return;
          onCopy().then((done) => {
            if (done) setCopied((n) => n + 1);
          });
        }}
      >
        <span key={copied ? "copied" : "copy"} className="copy-label">
          <Icon id={copied ? "check" : "copy"} size={iconSize.compact} />
          {copied ? peopleCopy.copied : label}
        </span>
      </button>
      <span className="sr-only" role="status">
        {copied ? peopleCopy.copied : ""}
      </span>
    </>
  );
}

/** The link in mono, selectable, wrapping anywhere. */
export function LinkField({ url }: { url: string }) {
  return <output className="link-field">{url}</output>;
}
