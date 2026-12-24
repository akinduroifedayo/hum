import type { ComponentProps } from "react";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/input-group.tsx";

/**
 * A number with its unit inside the field, on the right. The unit is a second
 * label of the field, so it is spoken with the first. In a label that wraps
 * the field it needs no `id`: the words around it are the label.
 */
export function UnitInput({
  unit,
  ...props
}: ComponentProps<"input"> & { unit: string | null | undefined }) {
  if (!unit)
    return (
      <input {...props} className={`hum-input ${props.className ?? ""}`} />
    );
  return (
    <InputGroup>
      <InputGroupInput {...props} />
      {props.id ? (
        <label
          data-slot="input-group-addon"
          data-align="inline-end"
          htmlFor={props.id}
        >
          {unit}
        </label>
      ) : (
        <InputGroupAddon align="inline-end">{unit}</InputGroupAddon>
      )}
    </InputGroup>
  );
}
