import type { AskScope, MonitorPinCard } from "@hum/session";
import { createChartInsightsApi } from "../chart-insights-api.ts";
import { createReportBuilderApi } from "../report-builder-api.ts";
import { ChartInsight } from "../reports/ChartInsight.tsx";
import { pmInsight } from "../reports/chart-insight.ts";
import type { HomeContext } from "./HomeParts.tsx";
import { pinExplained, pinRunInsight } from "./pin-insight.ts";

const insights = createChartInsightsApi();
const runs = createReportBuilderApi();

/** Explain and Ask Hum on a pin. Nothing is prepared until someone asks. */
export function PinInsight({
  card,
  asOf,
  name,
  context: { siteId, timeZone, online },
  onAsk,
  onRefused,
}: {
  card: MonitorPinCard;
  /** When the server read what the card shows. */
  asOf: string;
  name: string;
  context: HomeContext;
  /** Given only while the site's AI is on. */
  onAsk: ((scope: AskScope) => void) | undefined;
  onRefused: () => void;
}) {
  const explained = pinExplained(card, asOf);
  if (!explained) return null;
  const { key, reading, from, ask } = explained;
  return (
    <ChartInsight
      key={key}
      reading={reading}
      name={name}
      timeZone={timeZone}
      online={online}
      aiOn
      onAsk={onAsk && ask ? () => onAsk(ask) : undefined}
      onRefused={onRefused}
      source={() =>
        from.kind === "pm"
          ? pmInsight(insights, siteId, from.view)
          : pinRunInsight({
              runs,
              insights,
              site: siteId,
              chart: from.chart,
              source: from.source,
            })
      }
    />
  );
}
