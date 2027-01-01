import { iconSize } from "@hum/tokens";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { copy } from "../shell-model.ts";
import { Icon } from "./Icon.tsx";
import { InToastRegion, ToastSize, useOpenDialog } from "./ToastRegion.tsx";
import { watchPlace } from "./toast-clear.ts";

/** The toast's one action, such as the ready export's `Download`. */
export interface ToastAction {
  label: string;
  run: () => void;
}

/** A record and the state a message says it is in. Its name may be another's too. */
export interface ToastState {
  site: string;
  id: string;
  state: string;
}

export interface ToastMessage {
  id: number;
  text: string;
  /** The person, site and roles this message and its action are for (`siteVisitKey`), when they are private. */
  access?: string;
  /** Only a late refusal for this proposal can be retired by its retry. */
  staleProposal?: string;
  proposalOrder?: number;
  /** The state it names, for as long as that is true (`settleToasts`). */
  about?: ToastState;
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

/** Start before sending. A decision can outlive its page, so both pages
 * share the pending sends for this visit. Only a successful later decision
 * or Undo supersedes a refusal. */
export type NotifyStaleProposal = (
  id: string,
) => (saved: boolean, late?: string) => void;

export function proposalFeedback(
  notify: (id: string, text: string | null, order: number) => void,
): NotifyStaleProposal {
  let order = 0;
  const pending = new Set<{ id: string; order: number }>();
  return (id) => {
    const send = { id, order: ++order };
    pending.add(send);
    return (saved, late) => {
      if (!pending.delete(send)) return;
      if (saved) {
        for (const earlier of pending)
          if (earlier.id === id && earlier.order < send.order)
            pending.delete(earlier);
        notify(id, null, send.order);
      } else if (late) notify(id, late, send.order);
    };
  };
}

export function staleProposalToast(
  current: ToastMessage | null,
  access: string,
  staleProposal: string,
  text: string | null,
  proposalOrder: number,
): ToastMessage | null {
  if (
    current?.access === access &&
    current.staleProposal === staleProposal &&
    (current.proposalOrder ?? 0) > proposalOrder
  )
    return current;
  if (text !== null)
    return {
      id: (current?.id ?? 0) + 1,
      text,
      access,
      staleProposal,
      proposalOrder,
    };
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

// Review can add a warning after the sheet and a toast are already open.
function useReservationWarning(dialog: HTMLElement | null) {
  const subscribe = useCallback(
    (changed: () => void) => {
      if (!dialog?.classList?.contains("wo-kit-dialog")) return () => {};
      const observer = new MutationObserver(changed);
      observer.observe(dialog, { childList: true, subtree: true });
      return () => observer.disconnect();
    },
    [dialog],
  );
  const read = () =>
    dialog?.querySelector?.<HTMLElement>("[data-reservation-warning]") ?? null;
  return useSyncExternalStore(subscribe, read, () => null);
}

/**
 * With `onWait`, a toast never lies on an open dialog. It shows in its ordinary
 * place or above the dialog. Where all of it fits in neither, it waits until no
 * dialog is open, then shows for the time it has left. Once it waits it goes on
 * waiting, so it doesn't come and go while someone types or a dialog settles.
 */
export function Toast({
  message,
  onWait,
  onWarningWait,
  onDone,
}: {
  message: ToastMessage | null;
  /** Machine feeds keeps notices clear of the whole dialog. */
  onWait?: () => void;
  onWarningWait?: (message: ToastMessage | null) => void;
  onDone: () => void;
}) {
  // A clear notice can take its turn while an earlier one waits. Remember
  // each by identity only as long as the message itself is still around.
  const [clocks] = useState(() => new WeakMap<ToastMessage, Clock>());
  const size = useRef<HTMLDivElement>(null);
  const open = useOpenDialog(!!message || !!onWait);
  const warning = useReservationWarning(onWait ? null : open);
  const [deferred, setDeferred] = useState<{
    sheet: HTMLElement;
    messages: Set<ToastMessage>;
  } | null>(null);
  const behind =
    !!message &&
    !!deferred &&
    deferred.messages.has(message) &&
    (deferred.sheet === open ||
      (deferred.sheet.isConnected && deferred.sheet.matches("dialog:modal")));
  const dialog = onWait || warning || behind ? open : null;
  useLayoutEffect(() => {
    if (deferred && !message) setDeferred(null);
    if (!behind || !message || !onWarningWait) return;
    onWarningWait(message);
    return () => onWarningWait(null);
  }, [open, deferred, behind, message, onWarningWait]);
  const [waits, setWaits] = useState(false);
  /** Where `message` goes by `dialog`, once that is known. */
  const [spot, setSpot] = useState<{
    message: ToastMessage;
    dialog: HTMLElement;
    bottom?: number;
  } | null>(null);
  useLayoutEffect(() => {
    if (!dialog) {
      setWaits(false);
      setSpot(null);
      return;
    }
    if (!message || behind) return;
    // Also for a later message, when the one before it went while it waited.
    if (waits) return onWait?.();
    if (!size.current) return;
    return watchPlace(
      size.current,
      dialog,
      (place) => {
        if (place === null && warning) {
          setDeferred((last) => ({
            sheet: dialog,
            messages: new Set(last?.sheet === dialog ? last.messages : []).add(
              message,
            ),
          }));
        } else if (place === null) setWaits(true);
        else
          setSpot({
            message,
            dialog,
            ...(place !== "rest" && { bottom: place }),
          });
      },
      warning,
    );
  }, [dialog, message, waits, onWait, warning, behind]);
  if (!message || behind) return null;
  const by = spot?.message === message && spot.dialog === dialog ? spot : null;
  return (
    <>
      {dialog && !waits ? (
        <ToastSize ref={size}>
          <div className="shell-toast" data-theme="dark">
            <ToastWords message={message} onDone={onDone} />
          </div>
        </ToastSize>
      ) : null}
      {!dialog || (by && !waits) ? (
        <InToastRegion
          key={message.id}
          over={onWait || deferred?.messages.has(message) ? open : undefined}
          bottom={by?.bottom}
        >
          <ToastCard
            message={message}
            clocks={clocks}
            once={!!onWait || !!warning || deferred?.messages.has(message)}
            onDone={onDone}
          />
        </InToastRegion>
      ) : null}
    </>
  );
}

/** The message itself, once the region is there to take it. */
export function ToastCard({
  message,
  clocks,
  once = false,
  onDone,
}: {
  message: ToastMessage;
  clocks: WeakMap<ToastMessage, Clock>;
  /** This page has a screen reader read it once, also when it moves or waits. */
  once?: boolean;
  onDone: () => void;
}) {
  const [held, setHeld] = useState(false);
  // Only a card mounted in the live region starts a clock. Measuring a
  // hidden copy must leave the first announcement available.
  const [quiet] = useState(() => once && clocks.has(message));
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
    const left = clockFor(clocks.get(message) ?? null, message);
    clocks.set(message, left);
    const startedAt = performance.now();
    const timer = setTimeout(onDone, left.ms);
    return () => {
      clearTimeout(timer);
      left.ms = Math.max(0, left.ms - (performance.now() - startedAt));
    };
  }, [clocks, held, message, onDone]);

  return (
    <div
      ref={card}
      className="shell-toast"
      data-theme="dark"
      aria-live={quiet ? "off" : undefined}
    >
      <ToastWords message={message} onDone={onDone} />
    </div>
  );
}

function ToastWords({
  message,
  onDone,
}: {
  message: ToastMessage;
  onDone: () => void;
}) {
  return (
    <>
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
    </>
  );
}
