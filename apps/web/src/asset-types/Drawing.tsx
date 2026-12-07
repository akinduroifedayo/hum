import { assetTypeIconShapes } from "@hum/session";
import { assetPicture } from "@hum/tokens";

export function TypeIconSvg({
  drawing,
  size,
}: {
  drawing: string | null;
  size: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {assetTypeIconShapes(drawing).map((shape) => {
        const key = JSON.stringify(shape);
        if (shape.kind === "path") return <path key={key} d={shape.d} />;
        if (shape.kind === "circle")
          return <circle key={key} cx={shape.cx} cy={shape.cy} r={shape.r} />;
        return (
          <rect
            key={key}
            x={shape.x}
            y={shape.y}
            width={shape.width}
            height={shape.height}
            rx={shape.rx || undefined}
          />
        );
      })}
    </svg>
  );
}

export function Drawing({
  id,
  size,
  muted = false,
  className = "",
}: {
  id: string | null;
  size: 24 | 36 | 48;
  muted?: boolean;
  className?: string;
}) {
  return (
    <span
      className={`at-tile is-${size}${muted ? " is-muted" : ""}${className ? ` ${className}` : ""}`}
      aria-hidden="true"
    >
      <TypeIconSvg
        drawing={id}
        size={Math.round(size * assetPicture.iconTileRatio)}
      />
    </span>
  );
}
