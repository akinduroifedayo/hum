import { type AiConfig, parseAiConfig } from "../src/ai.ts";

/**
 * A nameplate reader for local development only (`HUM_DEV_FAKE_AI=1 pnpm
 * dev`). `src/index.ts` loads it from source and never from a build. It
 * answers in-process, with no key and no network, by the photo's width:
 * under 400px is out of focus, 400 to 599px has no plate, anything wider
 * reads a sample motor plate. `HUM_DEV_FAKE_AI_DELAY_MS` (default 1500)
 * holds each answer so the reading state shows.
 */
export function createDevNameplateAi(env = process.env): {
  config: AiConfig;
  fetch: typeof fetch;
} {
  const config = parseAiConfig(
    {
      install: "cloud",
      managed: {
        id: "dev-fake",
        label: "Development fake",
        base_url: "https://fake-ai.invalid",
        check_path: "/check",
        request_path: "/run",
        no_training: true,
      },
    },
    { HUM_AI_MANAGED_KEY: "dev-only" },
  );
  const delay = Number(env.HUM_DEV_FAKE_AI_DELAY_MS ?? 1500);
  const fakeFetch: typeof fetch = async (_url, init) => {
    if (!init?.body) return new Response(null, { status: 204 });
    const { data } = JSON.parse(String(init.body)) as {
      data: { photo: string; asset_types: string[] };
    };
    await new Promise((resolve) => setTimeout(resolve, delay));
    return Response.json(answerFor(data.photo, data.asset_types));
  };
  return { config, fetch: fakeFetch };
}

/** A JPEG's width from its first start-of-frame segment, or 0. */
export function jpegWidth(base64: string): number {
  const bytes = Buffer.from(base64, "base64");
  let at = 2;
  while (at + 9 < bytes.length && bytes[at] === 0xff) {
    const marker = bytes[at + 1] ?? 0;
    const length = bytes.readUInt16BE(at + 2);
    if (marker >= 0xc0 && marker <= 0xc3) return bytes.readUInt16BE(at + 7);
    at += 2 + length;
  }
  return 0;
}

interface TypeLine {
  id: string;
  name: string;
  fields: Array<{ id: string; label: string }>;
}

function answerFor(photo: string, typeLines: string[]): unknown {
  const width = jpegWidth(photo);
  if (width < 400) return { outcome: "unreadable", reason: "out_of_focus" };
  if (width < 600) return { outcome: "unreadable", reason: "no_plate" };
  const types = typeLines.map((line) => JSON.parse(line) as TypeLine);
  const motor = types.find((t) => t.name === "Motor");
  const field = (label: string) =>
    motor?.fields.find((f) => f.label === label)?.id;
  const box = (row: number, col = 0) => ({
    x: 0.08 + col * 0.44,
    y: 0.18 + row * 0.13,
    w: 0.4,
    h: 0.1,
  });
  const read: Array<{ key: string; value: string; box: object }> = [
    { key: "make", value: "Northwind Motor Works", box: box(0) },
    { key: "model", value: "NW-200L", box: box(0, 1) },
  ];
  const typed = [
    ["Rated power", "7.5", box(1)],
    ["Voltage", "460", box(1, 1)],
    ["Speed", "1785", box(2)],
  ] as const;
  for (const [label, value, at] of typed) {
    const id = field(label);
    if (id) read.push({ key: `field:${id}`, value, box: at });
  }
  return {
    outcome: "read",
    ...(motor ? { asset_type_id: motor.id } : {}),
    fields: read,
    not_read: [
      { key: "serial_number", reason: "glare", box: box(3) },
      ...(field("Frame size")
        ? [
            {
              key: `field:${field("Frame size")}`,
              reason: "worn",
              box: box(3, 1),
            },
          ]
        : []),
    ],
    also_on_plate: ["17.8 A", "60 Hz", "SF 1.15", "IP55"],
  };
}
