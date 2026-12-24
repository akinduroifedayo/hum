import { t } from "@hum/i18n/web-ui";
import { mayHere, sampleSession } from "@hum/session";
import { type ReactNode, useState } from "react";
import { ToggleButton, ToggleButtonGroup } from "react-aria-components";
import { boardTabs } from "../requests/TriagePage.tsx";
import { Counter } from "../ui/counter.tsx";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "../ui/segmented-control.tsx";
import { useStockLook } from "./frame.tsx";

/**
 * Segmented controls for the proof page (#881, P3 and board 08): the copied
 * SegmentedControl on Hum's side of a pair, the stock look (a filled track,
 * board 06) on the stock side. The stock one is drawn here with React Aria's
 * own toggle group and `proof.css`, so the copied part keeps Hum's look.
 */

type Segment = readonly [id: string, label: ReactNode, ariaLabel?: string];

export function Segmented({
  label,
  items,
  selected,
  disabled,
}: {
  label: string;
  items: readonly Segment[];
  selected?: string;
  disabled?: readonly string[];
}) {
  const stock = useStockLook();
  const [value, setValue] = useState(selected ?? items[0]?.[0] ?? "");
  const props = {
    "aria-label": label,
    selectedKeys: [value],
    disabledKeys: disabled,
    onSelectionChange: (keys: Set<string | number>) => {
      const [next] = [...keys];
      if (next !== undefined) setValue(String(next));
    },
  };
  if (stock)
    return (
      <ToggleButtonGroup
        {...props}
        className="stock-seg"
        selectionMode="single"
        disallowEmptySelection
      >
        {items.map(([id, word, aria]) => (
          <ToggleButton key={id} id={id} aria-label={aria}>
            {word}
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
    );
  return (
    <SegmentedControl {...props}>
      {items.map(([id, word, aria]) => (
        <SegmentedControlItem key={id} id={id} aria-label={aria}>
          {word}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  );
}

/** A word and its count, the count in mono (`Work orders 4`). */
export function counted(word: ReactNode, count: number | null): ReactNode {
  if (count === null) return word;
  return (
    <>
      {word} <Counter color="primary">{count.toLocaleString("en-US")}</Counter>
    </>
  );
}

/**
 * The Work orders view switcher with the segments the shipped page gives
 * this person: read from the shipped `boardTabs`, so the count of segments
 * follows `147` and `#174` rather than being written here.
 * `showRequests` defaults to whether the sample person triages, as the
 * shipped page decides it.
 */
export function BoardSegments({
  showRequests = mayHere(sampleSession, "triageRequests"),
  workOrders = 4,
}: {
  showRequests?: boolean;
  workOrders?: number | null;
}) {
  const items = boardTabs({ requests: null, workOrders, showRequests }).map(
    ({ id, label, count, spoken }): Segment => [
      id,
      count === null ? label : counted(label, count),
      spoken,
    ],
  );
  return (
    <Segmented
      label={t("web-ui.picks.boards")}
      items={items}
      selected="work_orders"
    />
  );
}
