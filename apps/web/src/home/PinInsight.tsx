import type { MonitorPinCard } from "@hum/session";
import type { AskedChart } from "../ask/ask-model.ts";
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
  title,
  context: { siteId, timeZone, online },
  onAsk,
  onRefused,
}: {
  card: MonitorPinCard;
  /** When the server read what the card shows. */
  asOf: string;
  name: string;
  /** The name the person gave the pin on Home, if any. */
  title: string | null;
  context: HomeContext;
  /** Given only while the site's AI is on. */
  onAsk: ((asked: AskedChart) => void) | undefined;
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
      onAsk={
        onAsk && ask
          ? () =>
              onAsk({
                origin: { kind: "pin", pin: card.id, title },
                scope: ask,
              })
          : undefined
      }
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
