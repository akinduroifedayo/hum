import type { ReactNode } from "react";

/** A field that can't be changed: its label and its value in plain words. */
export function FieldValue({
  label,
  children,
  help,
}: {
  label: ReactNode;
  children: ReactNode;
  help?: ReactNode;
}) {
  return (
    <div className="hum-field">
      <p className="hum-label">{label}</p>
      <p className="hum-field-value">{children}</p>
      {help ? <p className="hum-field-help">{help}</p> : null}
    </div>
  );
}
