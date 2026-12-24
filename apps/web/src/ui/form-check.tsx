import type { ComponentProps } from "react";

/**
 * A control drawn by hand has no element the browser's own form check knows
 * about. This unseen one stands in for it: while the control must stop its
 * form (`isBlocked`) it does so in every form that checks itself, as a
 * `required` native field does. `onBlocked` puts the reason in Hum's words on
 * the control; the first control at fault takes the focus. Given the
 * control's `id` it is also what a `<label for>` points at, and hands on any
 * focus it gets.
 */
export function FormCheck({
  isBlocked = true,
  onBlocked,
  focus,
  ...input
}: {
  isBlocked?: boolean;
  onBlocked: () => void;
  focus: () => void;
} & Pick<ComponentProps<"input">, "id" | "ref" | "disabled">) {
  return (
    <input
      {...input}
      required={isBlocked}
      tabIndex={-1}
      aria-hidden="true"
      autoComplete="off"
      defaultValue=""
      // Fixed: an absolute one would stretch the page's own scrolling.
      // i18n-ignore: Tailwind classes, not words
      className="pointer-events-none fixed top-0 left-0 size-px opacity-0"
      onFocus={focus}
      onInvalid={(event) => {
        event.preventDefault();
        onBlocked();
        const input = event.currentTarget;
        const first = [...(input.form?.elements ?? [])].find(
          (field) =>
            "validity" in field &&
            !(field as HTMLInputElement).validity.valid &&
            (field as HTMLInputElement).willValidate,
        );
        // After the browser has put focus on a later field of its own.
        if (first === input) requestAnimationFrame(focus);
      }}
    />
  );
}
