export function trendMarks(
  rates: readonly (number | null)[],
  width: number,
  height: number,
  inset: number,
) {
  const step = (width - 2 * inset) / Math.max(rates.length - 1, 1);
  const dots = rates.flatMap((rate, at) =>
    rate === null
      ? []
      : [
          {
            at,
            x: inset + at * step,
            y: inset + (height - 2 * inset) * (1 - rate / 100),
          },
        ],
  );
  const path = dots
    .map(({ at, x, y }, i) => {
      const joins = dots[i - 1]?.at === at - 1;
      return `${joins ? "L" : "M"}${x} ${y}`;
    })
    .join("");
  return { dots, path };
}
