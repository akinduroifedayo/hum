import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import type { ReactNode } from "react";

/**
 * A record's side column: underline tabs over one panel. The panel starts
 * at its top on every change of tab. `children` is null when the chosen
 * tab's content is the page beside it (a reading's Overview when narrow).
 */
export function SideTabs<Id extends string>({
  label,
  tabs,
  selected,
  onSelect,
  children,
}: {
  label: string;
  tabs: readonly { id: Id; label: string }[];
  selected: Id;
  onSelect: (id: Id) => void;
  children: ReactNode;
}) {
  return (
    <Tabs
      className="side-tabs"
      value={selected}
      onValueChange={(id) => {
        if (id !== null) onSelect(id);
      }}
    >
      <TabsList className="side-tabs-list" aria-label={label}>
        {tabs.map((tab) => (
          <TabsTab key={tab.id} value={tab.id}>
            {/* In an element of our own, so `Activity · 103` is read out
                as words (src/jsx/spoken.ts). */}
            <span>{tab.label}</span>
          </TabsTab>
        ))}
      </TabsList>
      {children === null ? null : (
        <TabsPanel
          key={selected}
          className="rail-body side-panel"
          value={selected}
        >
          {children}
        </TabsPanel>
      )}
    </Tabs>
  );
}
