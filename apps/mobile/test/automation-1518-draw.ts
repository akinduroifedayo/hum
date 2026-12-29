import type { Site } from "@hum/session";
import { apiCaller, type Fetch } from "../src/auth/api.ts";
import * as model from "../src/automation/model.ts";
import { sheet } from "../src/shell/copy.ts";
import { largeTextScale, screenMargin } from "../src/shell/layout.ts";
import type { platforms } from "./draw-part.ts";
import { at } from "./phone-settings-1361-draw.ts";
import { h } from "./render-bar.ts";

// Draws the phone's automation screen from its shipped source, over its real
// API caller. Only the network is handed in.

export interface AutomationProps extends Record<string, unknown> {
  server: string;
  token: string;
  site: Pick<Site, "id" | "name" | "time_zone">;
  admin: boolean;
  online: boolean;
}

export function drawAutomation(
  fetch: Fetch,
  start: AutomationProps,
  look: { platform: (typeof platforms)[number]; fontScale?: number },
) {
  const lost: string[] = [];
  const draw = at(
    "automation/AutomationScreen.tsx",
    "AutomationScreen",
    {
      fontScale: 2,
      ...look,
      more: ["parts/facts.tsx", "work-orders/WeekParts.tsx"],
    },
    {
      ...model,
      sheet,
      screenMargin,
      largeTextScale,
      MessageCard: ({ message }: { message: { text: string } }) =>
        h("HumText", { type: "body", children: message.text }),
      apiCaller: (server: string, parse: (body: unknown) => string | null) =>
        apiCaller(server, parse, { fetch }),
    },
  );
  const props = {
    ...start,
    onClose: () => {},
    onLost: (why: string) => lost.push(why),
  };
  return { props, lost, show: () => draw(props) };
}
