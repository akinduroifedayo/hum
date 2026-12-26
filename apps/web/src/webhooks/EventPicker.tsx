import { t } from "@hum/i18n/web";
import type { Role } from "@hum/session";
import { type KeyboardEvent, useId, useMemo, useState } from "react";
import { Checkbox } from "@/checkbox.tsx";
import {
  findWebhookEvents,
  nextBox,
  pickEvents,
  webhookEventGroups,
} from "../webhook-events.ts";
import { groupNote } from "../webhooks-model.ts";

/** The events in groups by record. One Tab stop: the arrow keys move in it. */
export function EventPicker({
  chosen,
  roles,
  makesRecords,
  error,
  disabled,
  onChange,
}: {
  chosen: readonly string[];
  /** What it runs as, or null while that isn't chosen. */
  roles: readonly Role[] | null;
  /** Its account isn't the webhook's alone, so it may read what it made. */
  makesRecords: boolean;
  error?: string;
  disabled: boolean;
  onChange: (events: string[]) => void;
}) {
  const id = useId();
  const [typed, setTyped] = useState("");
  const [at, setAt] = useState<string | null>(null);
  const groups = useMemo(webhookEventGroups, []);
  const shown = findWebhookEvents(groups, typed);
  const boxes = shown.flatMap((group) => [
    `group:${group.id}`,
    ...group.events.map(({ kind }) => kind as string),
  ]);
  const stop = at !== null && boxes.includes(at) ? at : boxes[0];

  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const inputs = [
      ...event.currentTarget.querySelectorAll<HTMLInputElement>("input"),
    ];
    const to = nextBox(
      event.key,
      inputs.indexOf(event.target as HTMLInputElement),
      inputs.length,
    );
    if (to === null) return;
    event.preventDefault();
    inputs[to]?.focus();
    setAt(boxes[to] ?? null);
  };

  return (
    <fieldset
      className="webhook-events at-row-field"
      aria-describedby={[error ? `${id}-error` : null, `${id}-help`]
        .filter(Boolean)
        .join(" ")}
      aria-invalid={error ? true : undefined}
    >
      <legend className="hum-label">{t("web.webhooks.field.events")}</legend>
      <div className="webhook-events-head">
        <input
          type="search"
          className="hum-input"
          aria-label={t("web.webhooks.searchEvents")}
          placeholder={t("web.webhooks.searchEvents")}
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          onKeyDown={(event) => {
            // Enter here looks for events; it doesn't save the webhook.
            if (event.key === "Enter") event.preventDefault();
          }}
        />
        <span role="status">
          {t("web.webhooks.chosen", { count: chosen.length })}
        </span>
      </div>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: arrow keys move between the boxes inside. */}
      <div className="webhook-events-list" onKeyDown={move}>
        {shown.length === 0 ? (
          <p className="webhook-events-none">
            {t("web.webhooks.noEventsFound")}
          </p>
        ) : null}
        {shown.map((group) => {
          const whole = groups.find((g) => g.id === group.id) ?? group;
          const kinds = whole.events.map(({ kind }) => kind);
          const picked = kinds.filter((kind) => chosen.includes(kind)).length;
          const box = `group:${group.id}`;
          const note = groupNote(group.id, roles, makesRecords);
          return (
            // biome-ignore lint/a11y/useSemanticElements: a fieldset can't take the group's own tick as its name.
            <div
              key={group.id}
              role="group"
              aria-label={t("web.webhooks.groupChosen", {
                group: group.name,
                picked,
                count: kinds.length,
              })}
              className="webhook-events-group"
            >
              <div className="webhook-events-title">
                <Checkbox
                  isSelected={picked === kinds.length}
                  isIndeterminate={picked > 0 && picked < kinds.length}
                  isDisabled={disabled}
                  excludeFromTabOrder={box !== stop}
                  onFocus={() => setAt(box)}
                  onChange={() =>
                    onChange(pickEvents(chosen, kinds, picked < kinds.length))
                  }
                >
                  {group.name}
                </Checkbox>
                <span aria-hidden="true">
                  {t("web.webhooks.groupCount", {
                    picked,
                    count: kinds.length,
                  })}
                </span>
              </div>
              {note ? <p className="at-help">{note}</p> : null}
              {group.events.map(({ kind, label }) => (
                <Checkbox
                  key={kind}
                  className="webhook-event"
                  isSelected={chosen.includes(kind)}
                  isDisabled={disabled}
                  excludeFromTabOrder={kind !== stop}
                  onFocus={() => setAt(kind)}
                  onChange={(on) => onChange(pickEvents(chosen, [kind], on))}
                >
                  {label}
                </Checkbox>
              ))}
            </div>
          );
        })}
      </div>
      {error ? (
        <p id={`${id}-error`} className="hum-field-error" role="alert">
          {error}
        </p>
      ) : null}
      <p id={`${id}-help`} className="at-help">
        {chosen.length === 0 ? `${t("web.webhooks.noneChosen")} ` : ""}
        {t("web.webhooks.importsSilent")}
      </p>
    </fieldset>
  );
}
