import type { ReactNode } from "react";
import { RadioChoice, RadioDot } from "@/radio.tsx";

/**
 * One option of a boxed list (`hum-choices` on its RadioGroup): the circle,
 * its name and the line that explains it. `lead` is a picture or an icon.
 */
export function Choice({
  value,
  name,
  help,
  lead,
  isDisabled,
}: {
  value: string;
  name: ReactNode;
  help?: ReactNode;
  lead?: ReactNode;
  isDisabled?: boolean;
}) {
  return (
    <div>
      <RadioChoice value={value} isDisabled={isDisabled}>
        {({ isSelected, isFocusVisible }) => (
          <>
            <RadioDot selected={isSelected} focusVisible={isFocusVisible} />
            {lead}
            <span className="hum-choice-text">
              <span className="hum-choice-name">{name}</span>
              {help ? <span className="hum-field-help">{help}</span> : null}
            </span>
          </>
        )}
      </RadioChoice>
    </div>
  );
}
