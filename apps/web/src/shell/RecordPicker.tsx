import { containsRecordText } from "@hum/session";
import { type ReactNode, useState } from "react";
import { ComboBox, ComboBoxItem } from "@/combobox.tsx";

interface Option {
  id: string;
  code?: string | null;
  name: string;
  detail?: string;
}

function optionText({ code, name }: Option) {
  return [code, name].filter(Boolean).join(" · ");
}

export function RecordPicker({
  label,
  hint,
  placeholder,
  disabled,
  error,
  options,
  value,
  onChange,
}: {
  label: string;
  hint?: ReactNode;
  placeholder: string;
  disabled: boolean;
  error?: string;
  options: readonly Option[];
  value: string | null;
  onChange: (id: string | null) => void;
}) {
  const [query, setQuery] = useState<string>();
  const selected = options.find((option) => option.id === value);
  return (
    <ComboBox
      label={label}
      className="record-picker"
      popoverClassName="record-options"
      value={value}
      inputValue={query ?? (selected ? optionText(selected) : "")}
      onInputChange={(text) => {
        setQuery(text);
        if (value !== null) onChange(null);
      }}
      onChange={(key) => {
        setQuery(undefined);
        const next = key === null ? null : String(key);
        if (next !== value) onChange(next);
      }}
      defaultFilter={containsRecordText}
      isDisabled={disabled}
      placeholder={placeholder}
      isInvalid={!!error}
      errorMessage={error}
      hint={hint}
      validationBehavior="aria"
    >
      {options.map((option) => {
        const { name, id, code, detail } = option;
        return (
          <ComboBoxItem key={id} id={id} textValue={optionText(option)}>
            {code ? <span className="record-option-code">{code}</span> : null}
            <span className="record-option-name">
              {name}
              {detail ? <small>{detail}</small> : null}
            </span>
          </ComboBoxItem>
        );
      })}
    </ComboBox>
  );
}
