import type { intervalReadingDetails } from "@hum/session";
import { Icon } from "../shell/Icon.tsx";

export function IntervalReadingLinks({
  readings,
  onOpen,
  focusId,
}: {
  readings: ReturnType<typeof intervalReadingDetails>;
  onOpen: (id: string) => void;
  focusId?: string;
}) {
  if (!readings) return null;
  return (
    <ul className="pm-interval-readings">
      {readings.records.map(({ id, day, value, order, outside, label }) => (
        <li key={id}>
          <button
            type="button"
            className="pm-interval-reading"
            aria-label={label}
            ref={
              id === focusId
                ? (node) => {
                    if (node) requestAnimationFrame(() => node.focus());
                  }
                : undefined
            }
            onClick={() => onOpen(id)}
          >
            <span>{day}</span>
            <span
              className={outside ? "pm-interval-reading-outside" : undefined}
            >
              {value}
            </span>
            <span>{order}</span>
            <Icon id="chevron-right" size={14} />
          </button>
        </li>
      ))}
    </ul>
  );
}
