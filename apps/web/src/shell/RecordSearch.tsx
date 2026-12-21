import { t } from "@hum/i18n/web";
import { iconSize } from "@hum/tokens";
import { type RefObject, useRef } from "react";
import { CloseButton } from "@/close-button.tsx";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/input-group.tsx";
import { Kbd } from "@/kbd.tsx";
import { Icon } from "./Icon.tsx";

export function RecordSearch({
  label,
  query,
  inputRef,
  placeholder = label,
  moveToResults,
  onChange,
}: {
  label: string;
  inputRef?: RefObject<HTMLInputElement | null>;
  placeholder?: string;
  moveToResults?: () => boolean;
  query: string;
  onChange: (query: string) => void;
}) {
  const local = useRef<HTMLInputElement>(null);
  const field = inputRef ?? local;
  return (
    <InputGroup className="record-search">
      <InputGroupAddon aria-hidden="true">
        <Icon id="search" size={iconSize.compact} />
      </InputGroupAddon>
      <InputGroupInput
        ref={field}
        aria-keyshortcuts={inputRef ? "/" : undefined}
        type="search"
        aria-label={label}
        placeholder={placeholder}
        value={query}
        onChange={(e) => onChange(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "ArrowDown" && moveToResults?.()) e.preventDefault();
          if (e.key === "Escape" && query) {
            e.preventDefault();
            e.stopPropagation();
            onChange("");
          }
        }}
      />
      {query ? (
        <CloseButton
          aria-label={t("web.recordSearch.clear")}
          onPress={() => {
            onChange("");
            field.current?.focus();
          }}
        />
      ) : inputRef ? (
        <InputGroupAddon aria-hidden="true" align="inline-end">
          <Kbd>/</Kbd>
        </InputGroupAddon>
      ) : null}
    </InputGroup>
  );
}
