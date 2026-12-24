import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import type { ReactNode } from "react";

/**
 * A record's side column: underline tabs over one panel. The panel starts
 * at its top on every change of tab. A tab whose content is the page itself
 * (a meter's Overview when narrow) names that part of the page in `panelId`,
 * and `children` is null while it is chosen.
 */
export function SideTabs<Id extends string>({
  label,
  tabs,
  selected,
  onSelect,
  children,
}: {
  label: string;
  tabs: readonly { id: Id; label: string; panelId?: string }[];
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
          <TabsTab
            key={tab.id}
            value={tab.id}
            render={
              tab.panelId ? (
                <button type="button" aria-controls={tab.panelId} />
              ) : undefined
            }
          >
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
