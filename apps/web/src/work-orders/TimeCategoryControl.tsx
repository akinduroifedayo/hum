import { t } from "@hum/i18n/web";
import { NORMAL_CATEGORY, type TimeCategory } from "@hum/session";
import { useId } from "react";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { Select } from "@/select.tsx";
import { timeCategoryText } from "../cost-model.ts";
import { onChoice } from "../segments.ts";
import { Icon } from "../shell/Icon.tsx";
import { holdCopy as words } from "../work-order-hold-copy.ts";

const standardCategories = [
  { key: NORMAL_CATEGORY, icon: "clock" },
  { key: "overtime", icon: "timer" },
  { key: "travel", icon: "pin" },
] as const;

export function timeCategoryIcon(key: string) {
  return (
    standardCategories.find((category) => category.key === key)?.icon ?? "clock"
  );
}

export function TimeCategoryControl({
  categories,
  selected,
  disabled,
  current,
  error,
  onChoose,
}: {
  categories: TimeCategory[];
  selected: string;
  disabled: boolean;
  current?: string;
  error?: string | null;
  onChoose: (key: string) => void;
}) {
  const extraId = useId();
  const errorId = useId();
  const currentLabel = t("web.sites-copy.sitesCopy.current");
  const extra = categories.filter(
    ({ key }) => !standardCategories.some((standard) => standard.key === key),
  );
  return (
    <fieldset
      className="wo-time-categories"
      disabled={disabled}
      aria-describedby={error ? errorId : undefined}
      aria-invalid={Boolean(error) || undefined}
    >
      <legend>{words.timeCategory}</legend>
      <SegmentedControl
        className="wo-time-segments"
        aria-label={words.timeCategory}
        isDisabled={disabled}
        selectedKeys={[selected]}
        onSelectionChange={onChoice(onChoose)}
      >
        {standardCategories.map(({ key, icon }) => {
          const category = categories.find((option) => option.key === key);
          if (!category) return null;
          return (
            <SegmentedControlItem
              key={key}
              id={key}
              isDisabled={current === key}
            >
              <span className="wo-time-option">
                <Icon id={icon} size={16} />
                <span>
                  {timeCategoryText(category)}
                  {current === key ? (
                    <small className="wo-time-current">{currentLabel}</small>
                  ) : null}
                </span>
              </span>
            </SegmentedControlItem>
          );
        })}
      </SegmentedControl>
      {extra.length ? (
        <div className="wo-time-field">
          <label htmlFor={extraId} className="hum-label">
            {words.moreTimeCategories}
          </label>
          <div className="wo-time-extra-category">
            <Icon id="clock" size={16} />
            <Select
              id={extraId}
              className="hum-input"
              value={extra.some(({ key }) => selected === key) ? selected : ""}
              onChange={(event) => onChoose(event.target.value)}
            >
              <option value="" disabled>
                {words.timeCategory}
              </option>
              {extra.map((category) => (
                <option
                  key={category.key}
                  value={category.key}
                  disabled={category.key === current}
                >
                  {timeCategoryText(category)}
                  {category.key === current ? ` · ${currentLabel}` : ""}
                </option>
              ))}
            </Select>
          </div>
        </div>
      ) : null}
      {error ? (
        <p className="hum-field-error" id={errorId} role="alert">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
