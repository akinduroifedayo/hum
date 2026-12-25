import type { KeyboardEvent } from "react";

/**
 * Keeps what is typed in a field, or in its open list or calendar, from a
 * page's one-letter shortcuts, as a browser's own list does. Those listen on
 * the document and know a field by its tag, which a Select doesn't have.
 */
export function keepTyping(event: KeyboardEvent) {
  const { key, metaKey, ctrlKey, altKey } = event;
  if (key.length === 1 && !metaKey && !ctrlKey && !altKey)
    event.stopPropagation();
}
