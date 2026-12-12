import type { FormEvent } from "react";

/**
 * A dialog form's submit handler that keeps the submit in the page (#969).
 * Without the stop, the browser also submits the form itself, a GET to the
 * page's own address with every named field as query text, and the app
 * reloads elsewhere. Covers the mouse and Enter alike.
 */
export function submitInPlace(
  onSubmit: (event: FormEvent) => void,
): (event: FormEvent) => void {
  return (event) => {
    event.preventDefault();
    onSubmit(event);
  };
}
