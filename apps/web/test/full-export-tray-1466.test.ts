import assert from "node:assert/strict";
import { it } from "node:test";
import { sampleSession } from "@hum/session";
import { type ComponentType, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import "./drive-component.ts";

// Settings › Full export (#1466) stays in the tray of the settings pages that
// pass their links on one by one. The Shell provides its row to every tray.

const { FullExportTrayContext } = await import(
  "../src/full-export/FullExportTray.tsx"
);

const pages: [string, () => Promise<unknown>][] = [
  [
    "AI settings",
    async () => (await import("../src/ai/AiSettingsPage.tsx")).AiSettingsPage,
  ],
  [
    "Priority",
    async () =>
      (await import("../src/priority/PrioritySettingsPage.tsx"))
        .PrioritySettingsPage,
  ],
  [
    "Hold reasons",
    async () =>
      (await import("../src/hold-reasons/HoldReasonsPage.tsx")).HoldReasonsPage,
  ],
  [
    "Close-out",
    async () =>
      (await import("../src/close-out/CloseOutSettingsPage.tsx"))
        .CloseOutSettingsPage,
  ],
  [
    "Request links",
    async () =>
      (await import("../src/requests/RequestLinksPage.tsx")).RequestLinksPage,
  ],
  [
    "Crews & shifts",
    async () =>
      (await import("../src/schedule/CrewsShiftsPage.tsx")).CrewsShiftsPage,
  ],
];

for (const [name, load] of pages)
  it(`${name} links to Full export for a person who may make one`, async () => {
    const Page = (await load()) as ComponentType<Record<string, unknown>>;
    const drawn = (row: { toFinish: number; onOpen: () => void } | null) =>
      renderToStaticMarkup(
        createElement(
          FullExportTrayContext.Provider,
          { value: row },
          createElement(Page, {
            api: {},
            session: sampleSession,
            site: sampleSession.sites[0],
            organisation: "Northfield Foods",
            online: true,
            layout: "wide",
            notify() {},
            nav: {},
          }),
        ),
      );
    assert.match(drawn({ toFinish: 0, onOpen() {} }), />Full export</);
    assert.doesNotMatch(drawn(null), />Full export</);
  });
