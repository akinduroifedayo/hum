import type { ReactNode, Ref } from "react";
import { Badge } from "@/badge.tsx";
import { conflictsCopy as copy } from "../conflicts-copy.ts";
import { Icon } from "../shell/Icon.tsx";

/**
 * The sheet's header: the breadcrumb on wide web, or on a compact pushed
 * detail a `‹ Inbox` back button in its place. Both keep `1 of N` and the
 * previous/next buttons.
 */
export function SheetHead({
  crumbs = [],
  back,
  position,
  onMove,
}: {
  crumbs?: readonly (string | null)[];
  back?: { onBack: () => void; ref?: Ref<HTMLButtonElement> };
  position?: { at: number; total: number };
  onMove?: (step: number) => void;
}) {
  const shown = crumbs.filter((c): c is string => Boolean(c));
  return (
    <header className={`inbox-sheet-head${back ? " is-pushed" : ""}`}>
      {back ? (
        <button
          ref={back.ref}
          type="button"
          className="inbox-back"
          onClick={back.onBack}
        >
          <Icon id="chevron-right" size={18} />
          {copy.inbox}
        </button>
      ) : (
        <ol className="inbox-crumbs">
          {shown.map((crumb, at) => (
            <li
              key={crumb}
              aria-current={at === shown.length - 1 ? "page" : undefined}
            >
              {crumb}
            </li>
          ))}
        </ol>
      )}
      {onMove ? (
        <>
          {position ? (
            <span className="inbox-position">
              {copy.of(position.at, position.total)}
            </span>
          ) : null}
          <button
            type="button"
            className="hum-btn hum-btn--secondary inbox-step is-back"
            aria-label={copy.previous}
            onClick={() => onMove(-1)}
          >
            <Icon id="chevron-right" size={16} />
          </button>
          <button
            type="button"
            className="hum-btn hum-btn--secondary inbox-step"
            aria-label={copy.next}
            onClick={() => onMove(1)}
          >
            <Icon id="chevron-right" size={16} />
          </button>
        </>
      ) : null}
    </header>
  );
}

export function SheetTitle({
  id,
  pushed,
  children,
}: {
  id?: string;
  pushed: boolean;
  children: ReactNode;
}) {
  return pushed ? (
    <h1 id={id} className="inbox-sheet-title hum-type-title-page">
      {children}
    </h1>
  ) : (
    <h2 id={id} className="inbox-sheet-title">
      {children}
    </h2>
  );
}

const CODE_FIELDS = new Set(["code", "serial_number", "model"]);

/**
 * Whether a field's value is a printed code, so mono: `CF-3040B` or
 * `CA-150 S`, but not a model someone wrote out in words.
 */
export function isCode(field: string, value: string): boolean {
  return CODE_FIELDS.has(field) && !/\s\S*[a-z]/.test(value);
}

export function NeedsReviewPill({ className = "" }: { className?: string }) {
  return (
    <Badge color="redline" className={`pill-start ${className}`.trim()}>
      {copy.needsReview}
    </Badge>
  );
}

/** `Late entry`, or `Awaiting approval` for a count held for its value. */
export function LateChip({
  className = "",
  label = copy.lateEntry,
}: {
  className?: string;
  label?: string;
}) {
  return (
    <Badge color="amber" className={`pill-start ${className}`.trim()}>
      {label}
    </Badge>
  );
}

export function RowSecond({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <span className="inbox-row-second" title={title}>
      {children}
    </span>
  );
}

export function SaveProblem({ text }: { text: string | null | undefined }) {
  return text ? (
    <p className="inbox-problem" role="alert">
      {text}
    </p>
  ) : null;
}

export function NoCode({ table }: { table: string }) {
  return table === "asset" || table === "location" ? (
    <span className="inbox-no-code">{copy.noCode}</span>
  ) : null;
}
