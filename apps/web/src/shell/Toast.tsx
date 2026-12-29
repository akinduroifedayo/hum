import { iconSize } from "@hum/tokens";
import { useEffect, useRef, useState } from "react";
import { copy } from "../shell-model.ts";
import { Icon } from "./Icon.tsx";
import { InToastRegion } from "./ToastRegion.tsx";

/** The toast's one action, such as the ready export's `Download`. */
export interface ToastAction {
  label: string;
  run: () => void;
}

export interface ToastMessage {
  id: number;
  text: string;
  /** The person, site and roles this message and its action are for (`siteVisitKey`), when they are private. */
  access?: string;
  /** Only a late refusal for this proposal can be retired by its retry. */
  staleProposal?: string;
  /** Something finished (first run's set-up toast): shows the check. */
  done?: boolean;
  /** A cobalt action; the dismiss becomes `×`. */
  action?: ToastAction;
}

/** Withhold the message and its action as soon as another site or role draws. */
export function toastFor(
  message: ToastMessage | null,
  access: string,
): ToastMessage | null {
  return message?.access === undefined || message.access === access
    ? message
    : null;
}

/** A null answer retires only this proposal's late warning, even when two
 * proposals on the same record have identical words. */
export type NotifyStaleProposal = (id: string, text: string | null) => void;

export function staleProposalToast(
  current: ToastMessage | null,
  access: string,
  staleProposal: string,
  text: string | null,
): ToastMessage | null {
  if (text !== null)
    return { id: (current?.id ?? 0) + 1, text, access, staleProposal };
  return current?.access === access && current.staleProposal === staleProposal
    ? null
    : current;
}

const visibleMs = 4000;
// Long enough to reach the action, as with Undo (10 seconds).
const actionMs = 10000;

/** What is left of one message's time. It outlives the card, which is drawn
 *  again when the toast moves into or out of a dialog. */
interface Clock {
  message: ToastMessage;
  ms: number;
}

/** The clock for this message: the same one while it shows, a full one for the
 *  next. An `id` is only new next to the toast before it, so it can come back. */
export function clockFor(last: Clock | null, message: ToastMessage): Clock {
  return last?.message === message
    ? last
    : { message, ms: message.action ? actionMs : visibleMs };
}

export function Toast({
  message,
  onDone,
}: {
  message: ToastMessage | null;
  onDone: () => void;
}) {
  const clock = useRef<Clock | null>(null);
  return message ? (
    <InToastRegion key={message.id}>
      <ToastCard message={message} clock={clock} onDone={onDone} />
    </InToastRegion>
  ) : null;
}

/** The message itself, once the region is there to take it. */
export function ToastCard({
  message,
  clock,
  onDone,
}: {
  message: ToastMessage;
  clock: { current: Clock | null };
  onDone: () => void;
}) {
  const [held, setHeld] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  // The time stops while the pointer or the keyboard is on the toast.
  useEffect(() => {
    const element = card.current;
    if (!element) return;
    // i18n-ignore: a CSS selector
    const check = () => setHeld(element.matches(":hover, :focus-within"));
    const events = ["mouseenter", "mouseleave", "focusin", "focusout"];
    for (const event of events) element.addEventListener(event, check);
    return () => {
      for (const event of events) element.removeEventListener(event, check);
    };
  }, []);
  useEffect(() => {
    if (held) return;
    const left = clockFor(clock.current, message);
    clock.current = left;
    const startedAt = performance.now();
    const timer = setTimeout(onDone, left.ms);
    return () => {
      clearTimeout(timer);
      left.ms = Math.max(0, left.ms - (performance.now() - startedAt));
    };
  }, [clock, held, message, onDone]);

  return (
    <div ref={card} className="shell-toast" data-theme="dark">
      {message.done ? <Icon id="check-circle" size={16} /> : null}
      <span className="shell-toast-text">{message.text}</span>
      {message.action ? (
        <>
          <button
            type="button"
            className="shell-toast-action"
            onClick={() => {
              message.action?.run();
              onDone();
            }}
          >
            {message.action.label}
          </button>
          <button
            type="button"
            className="shell-toast-dismiss is-close"
            aria-label={copy.dismiss}
            onClick={onDone}
          >
            <Icon id="close" size={iconSize.compact} />
          </button>
        </>
      ) : (
        <button type="button" className="shell-toast-dismiss" onClick={onDone}>
          {copy.dismiss}
        </button>
      )}
    </div>
  );
}
