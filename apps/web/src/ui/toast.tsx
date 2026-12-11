// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see https://github.com/BoardUI/boardui/blob/c87984b/LICENSE
import { t } from "@hum/i18n/web-ui";
import type { ReactNode } from "react";
import { useContext, useLayoutEffect, useRef, useState } from "react";
import type { ToastProps as AriaToastProps } from "react-aria-components";
import {
  Button as AriaButton,
  Text as AriaText,
  UNSTABLE_Toast as AriaToast,
  UNSTABLE_ToastContent as AriaToastContent,
  UNSTABLE_ToastQueue as AriaToastQueue,
  UNSTABLE_ToastRegion as AriaToastRegion,
  UNSTABLE_ToastStateContext as AriaToastStateContext,
} from "react-aria-components";
import { cx } from "./cx.ts";
import { Glyph } from "./glyph.tsx";

/**
 * Toast: a short notice from anywhere in the app, on React Aria's own toast
 * queue and region:
 *
 *   toast("Audit trail export is ready", {
 *     action: { label: "Download", onAction: download },
 *   });
 *   toast("Case Packer CP-04 set up", { done: true });
 *
 * Render one <Toaster /> near the root of the app.
 *
 * Hum's skin keeps the shell toast's look and words (`shell/Toast.tsx`): a
 * dark-scoped `--bg-dock` card with a hairline, `--radius-lg` and
 * `--shadow-float`, a check for something done, one action drawn as an
 * outlined button like Dismiss (the design lead's #881 review), and a Dismiss
 * button that becomes a `×` named Dismiss once there is an action.
 * One toast at a time: a new one replaces the last. It shows for 4 seconds,
 * or 10 with an action (long enough to reach it, as with Undo); a problem
 * (`problem: true`, a red alert icon) stays until it is dismissed, the design
 * lead's #881 target. React Aria pauses the countdown while the pointer or
 * focus is in the region. It rises 8px as it enters (`motion-toast`) and
 * leaves at once, as today.
 *
 * BoardUI's version draws its Notification card with status icons, a
 * countdown bar, a stack and an exit spring; Hum does not take that part, so
 * this is rebuilt on React Aria's toast API instead.
 */

/** The toast's one action, such as the ready export's Download. */
export interface ToastAction {
  label: string;
  onAction: () => void;
}

export interface ToastContent {
  text: ReactNode;
  /** Something finished: shows the check. */
  done?: boolean;
  /** Something went wrong: shows the alert and never times out. */
  problem?: boolean;
  /** One outlined action; the dismiss becomes `×`. */
  action?: ToastAction;
}

export interface ToastOptions extends Omit<ToastContent, "text"> {
  /**
   * Milliseconds on screen. Defaults to 4000, or 10000 with an action; a
   * problem stays until dismissed.
   */
  timeout?: number;
  onClose?: () => void;
}

const VISIBLE_MS = 4000;
// Long enough to reach the action, as with Undo (10 seconds).
const ACTION_MS = 10000;

const queue = new AriaToastQueue<ToastContent>({ maxVisibleToasts: 1 });

/** Shows a toast in place of any other. Returns its key for `toast.dismiss`. */
export function toast(text: ReactNode, options: ToastOptions = {}): string {
  const { timeout, onClose, ...content } = options;
  queue.clear();
  return queue.add(
    { text, ...content },
    {
      timeout:
        timeout ??
        (content.problem ? undefined : content.action ? ACTION_MS : VISIBLE_MS),
      onClose,
    },
  );
}

/** Closes the toast with this key, if it is still showing. */
toast.dismiss = (key: string) => queue.close(key);

// i18n-ignore: Tailwind classes, not words
const styles = {
  // Clear of a modal (z-100), its menus (z-110) and tooltips (z-120).
  region: [
    "pointer-events-none fixed inset-x-4 bottom-6 z-130 flex flex-col items-center gap-2",
    "outline-none",
  ].join(" "),
  card: [
    "pointer-events-auto box-border flex min-h-11 w-max max-w-[min(560px,100%)] items-center gap-3",
    "rounded-lg border border-solid border-hairline bg-dock py-2.5 ps-3.5 pe-2.5 shadow-float",
    "font-sans text-body leading-[1.35] font-medium text-text-primary",
    "outline-none motion-toast ui-focus:ui-focus-ring",
    // Phones: the full width between the margins, text from the top.
    "max-md:w-full max-md:items-start",
  ].join(" "),
  content: "flex min-w-0 flex-1 items-center gap-3 max-md:items-start",
  done: "text-signal-clear",
  problem: "text-signal-redline",
  text: "min-w-0 flex-1 wrap-anywhere",
  button: [
    "m-0 box-border inline-flex h-7 shrink-0 cursor-pointer items-center justify-center",
    "rounded-sm bg-transparent font-sans text-body leading-none font-semibold whitespace-nowrap",
    "outline-none button-press-motion ui-focus:ui-focus-ring",
  ].join(" "),
  // The action and Dismiss: one outlined button.
  outlined:
    "border border-solid border-strong px-2.5 text-text-primary ui-hover:bg-hairline",
  close: "w-7 p-0",
} as const;

/** The region every toast shows in. Render once near the app's root. */
export function Toaster({ className }: { className?: string }) {
  return (
    <AriaToastRegion queue={queue} className={cx(styles.region, className)}>
      {({ toast: queued }) => <ToastCard toast={queued} />}
    </AriaToastRegion>
  );
}

function ToastCard({
  toast: queued,
}: Pick<AriaToastProps<ToastContent>, "toast">) {
  const state = useContext(AriaToastStateContext);
  const ref = useRef<HTMLDivElement>(null);
  // React Aria's toasts enter with view transitions, not data-entering; set
  // it for the first frame so `motion-toast` rises from 8px.
  const [entering, setEntering] = useState(true);
  useLayoutEffect(() => {
    // Reading layout commits the start style, so removing it transitions.
    ref.current?.getBoundingClientRect();
    setEntering(false);
  }, []);
  const close = () => state?.close(queued.key);

  return (
    <AriaToast
      ref={ref}
      toast={queued}
      data-theme="dark"
      data-entering={entering || undefined}
      className={styles.card}
    >
      <ToastBody content={queued.content} onClose={close} />
    </AriaToast>
  );
}

function ToastBody({
  content,
  onClose,
}: {
  content: ToastContent;
  onClose?: () => void;
}) {
  const { text, done, problem, action } = content;
  return (
    <>
      {/* role="status" over React Aria's "alert": a toast is a polite notice. */}
      <AriaToastContent role="status" className={styles.content}>
        {problem ? (
          <Glyph id="alert" size={16} className={styles.problem} />
        ) : done ? (
          <Glyph id="check-circle" size={16} className={styles.done} />
        ) : null}
        <AriaText slot="title" className={styles.text}>
          {text}
        </AriaText>
      </AriaToastContent>
      {action ? (
        <>
          <AriaButton
            className={cx(styles.button, styles.outlined)}
            onPress={() => {
              action.onAction();
              onClose?.();
            }}
          >
            {action.label}
          </AriaButton>
          <AriaButton
            aria-label={t("web-ui.toast.dismiss")}
            className={cx(styles.button, styles.outlined, styles.close)}
            onPress={onClose}
          >
            {/* The shell toast's compact 14px ×. */}
            <Glyph id="close" size={14} />
          </AriaButton>
        </>
      ) : (
        <AriaButton
          className={cx(styles.button, styles.outlined)}
          onPress={onClose}
        >
          {t("web-ui.toast.dismiss")}
        </AriaButton>
      )}
    </>
  );
}

/**
 * One toast drawn in place, with no queue, region or timer: for the proof
 * page's still captures only. Screens call `toast()`.
 */
export function ToastStill({
  className,
  ...content
}: ToastContent & { className?: string }) {
  return (
    <div data-theme="dark" className={cx(styles.card, "max-w-full", className)}>
      <ToastBody content={content} />
    </div>
  );
}
