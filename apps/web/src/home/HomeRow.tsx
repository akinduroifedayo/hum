import {
  backlogPriorityText,
  creditedWords,
  type WordsBy as Program,
  type WorkOrder,
} from "@hum/session";
import type { ReactNode } from "react";
import { WordsBy } from "../people/WordsBy.tsx";
import { Icon } from "../shell/Icon.tsx";
import type { IconId } from "../shell-model.ts";
import { codeOf } from "../work-orders-model.ts";
import { Tag } from "./HomeParts.tsx";

/** A button is filled only where it is the page's one filled button. */
export const buttonClass = (filled: boolean) =>
  filled ? "hum-btn" : "hum-btn hum-btn--secondary";

/** What a row's button says, drawn filled only where it is the page's one filled button. */
export interface RowAction {
  text: string;
  filled: boolean;
}

/** Why a row is here, or how it stands, always in words. */
export interface RowState {
  text: string;
  icon: IconId;
  /** How it stands, not a warning: its icon stays the colour of the text. */
  quiet?: boolean;
}

/** A state with its icon, inside a row's second line. */
export function StateNote({ text, icon, quiet }: RowState) {
  return (
    <span className={quiet ? "home-inline" : "home-row-note"}>
      <Icon id={icon} size={14} />
      {text}
    </span>
  );
}

/** Two lines: a title, then its facts. It is plain text where the person can't open it. */
export function HomeRow({
  title,
  by,
  children,
  end,
  selected,
  action,
  rowKey,
  onOpen,
}: {
  /** Cut on one line, and in full on hover and focus. */
  title: string;
  /** The program whose words the title is. */
  by?: Program | undefined;
  /** The facts on the second line. */
  children: ReactNode;
  /** A figure at the end of the row. */
  end?: string;
  selected?: boolean;
  /** Without one, a row that opens has a chevron. */
  action?: RowAction | undefined;
  /** Names the row, so Home can come back to it. */
  rowKey?: string;
  onOpen?: (() => void) | undefined;
}) {
  const body = (
    <>
      <span className="home-row-main" title={creditedWords(title, by)}>
        <strong>{title}</strong>
        <span className="home-row-facts">
          <WordsBy by={by} />
          {children}
        </span>
      </span>
      {end ? <span className="home-row-end">{end}</span> : null}
      {!onOpen ? null : action ? (
        <span className={buttonClass(action.filled)}>{action.text}</span>
      ) : (
        <span className="home-chevron">
          <Icon id="chevron-right" size={16} />
        </span>
      )}
    </>
  );
  return (
    <li data-home-row={rowKey}>
      {onOpen ? (
        <button
          type="button"
          className="home-row"
          aria-current={selected ? "true" : undefined}
          onClick={onOpen}
        >
          {body}
        </button>
      ) : (
        <div className="home-row">{body}</div>
      )}
    </li>
  );
}

/** A work order's row: its title, then its code, priority, facts and state. */
export function WorkRow({
  order,
  facts = [],
  state,
  ...row
}: {
  order: Pick<WorkOrder, "code" | "title" | "title_by"> &
    Partial<Pick<WorkOrder, "priority">>;
  facts?: readonly (string | null | undefined)[];
  state?: RowState | null;
  selected?: boolean;
  action?: RowAction | undefined;
  rowKey?: string;
  onOpen?: (() => void) | undefined;
}) {
  return (
    <HomeRow title={order.title} by={order.title_by} {...row}>
      <Tag>{codeOf(order)}</Tag>
      {order.priority === undefined ? null : (
        <span>{backlogPriorityText(order.priority)}</span>
      )}
      {facts.filter(Boolean).map((fact) => (
        <span key={fact}>{fact}</span>
      ))}
      {state ? <StateNote {...state} /> : null}
    </HomeRow>
  );
}

/** Rows under a heading that counts them. An empty group is left out. */
export function RowGroup<T extends { id: string }>({
  label,
  items,
  children,
}: {
  label: string;
  items: readonly T[];
  children: (item: T) => ReactNode;
}) {
  if (items.length === 0) return null;
  return (
    <div className="home-list">
      <h3 className="home-group-head">
        {label} <span>{items.length}</span>
      </h3>
      <ul className="home-rows">{items.map(children)}</ul>
    </div>
  );
}
