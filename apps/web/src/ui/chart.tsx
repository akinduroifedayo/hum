// Adapted from shadcn/ui chart (f4971bf60d) for Hum.
// Copyright (c) 2023 shadcn. MIT, see SHADCN-LICENSE.md.
import {
  type ComponentProps,
  type CSSProperties,
  type ReactNode,
  useId,
} from "react";
import { ResponsiveContainer } from "recharts";
import { cx } from "./cx.ts";

export type ChartConfig = Record<string, { label: ReactNode; color: string }>;

export function ChartContainer({
  config,
  children,
  className,
  style,
  ...props
}: Omit<ComponentProps<"div">, "children"> & {
  config: ChartConfig;
  children: ComponentProps<typeof ResponsiveContainer>["children"];
}) {
  const id = useId();
  const colors = Object.fromEntries(
    Object.entries(config).map(([key, item]) => [`--color-${key}`, item.color]),
  );
  return (
    <div
      data-slot="chart"
      data-chart={id}
      className={cx("hum-chart", className)}
      style={{ ...colors, ...style } as CSSProperties}
      {...props}
    >
      <ResponsiveContainer
        width="100%"
        height="100%"
        initialDimension={{ width: 320, height: 124 }}
      >
        {children}
      </ResponsiveContainer>
    </div>
  );
}

export function ChartLegendContent({ config }: { config: ChartConfig }) {
  return (
    <ul data-slot="chart-legend" className="hum-chart-legend">
      {Object.entries(config).map(([key, item]) => (
        <li key={key}>
          <span
            data-series={key}
            aria-hidden="true"
            style={{ backgroundColor: item.color }}
          />
          {item.label}
        </li>
      ))}
    </ul>
  );
}
