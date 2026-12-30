import {
  readsAsSafety,
  roleName,
  ruleRecipientRoles,
  workTypeLabels,
  workTypes,
} from "@hum/session";
import { type AiConfig, parseAiConfig } from "../src/ai.ts";

/**
 * A nameplate reader and close-out drafter for local development only
 * (`HUM_DEV_FAKE_AI=1 pnpm dev`). `src/index.ts` loads it from source and
 * never from a build. It answers in-process, with no key and no network.
 * Nameplates go by the photo's width: under 400px is out of focus, 400 to
 * 599px has no plate, anything wider reads a sample motor plate. A
 * close-out draft (#165) proposes the first entry of each list, a part and
 * a follow-up from a sample Spanish note; a recording under 2 KB gets a
 * malformed answer, so the failure state shows. A draft week (#175) puts
 * every open work order on the week's first working shift. A PM draft (#525)
 * takes its title from the first line of the page with "every N days, weeks
 * or months", its interval from that, lead days from "N days ahead", hours
 * from "takes N hours", a step from each bullet (a reading where it says "at
 * most" or "at least"), a part from each "use … (N off)", and finds no
 * support for the rest. `dev/sample-manual.ts` has a manual and words that
 * show each.
 * An interval look (#526) proposes a third shorter when a check failed or a
 * reading fell outside its limits on 2 or more cycles, half again longer
 * when nothing went wrong, and nothing otherwise.
 * A rule draft (#1505) reads one sentence of the form "When a breakdown is
 * created on Line 3, tell Crew B and every Planner.", with "call …" or "raise
 * …" after the people. A place or crew this site doesn't have, or words the
 * form doesn't cover, are left for Hum to report. "cerrar" declines the way a
 * provider does in another language, and "no answer" fails.
 * `HUM_DEV_FAKE_AI_DELAY_MS`
 * (default 1500) holds each answer so the reading and drafting states show.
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
    const { feature, data } = JSON.parse(String(init.body)) as {
      feature: string;
      data: Record<string, unknown>;
    };
    await new Promise((resolve) => setTimeout(resolve, delay));
    if (feature === "structured_close_out")
      return Response.json(draftFor(data));
    if (feature === "week_drafts") return Response.json(weekDraftFor(data));
    if (feature === "pm_drafts") return Response.json(pmDraftFor(data));
    if (feature === "pm_interval_proposals")
      return Response.json(intervalProposalFor(data));
    if (feature === "rule_drafts") {
      const answer = ruleDraftFor(String(data.request));
      return answer
        ? Response.json(answer)
        : Response.json({ error: "down" }, { status: 503 });
    }
    return Response.json(
      answerFor(String(data.photo), data.asset_types as string[]),
    );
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

/** A close-out draft from a sample note, in the provider contract README documents. */
function draftFor(data: Record<string, unknown>): unknown {
  const recording = String(data.recording ?? "");
  if (recording.length < base64Of(2048)) return { outcome: "unsure" };
  const lists = JSON.parse(String(data.pick_lists)) as Record<
    "problem" | "cause" | "remedy",
    Array<{ key: string }>
  >;
  const first = (which: "problem" | "cause" | "remedy") =>
    lists[which][0] ? { key: lists[which][0].key } : null;
  return {
    transcript:
      "La pinza perdía aire en el colector. La junta tórica estaba gastada; la cambié y probé a presión.",
    spoken_language: "es",
    problem: first("problem"),
    cause: first("cause"),
    remedy: first("remedy"),
    parts_used: [{ name: "O-ring 12 mm", quantity: 2 }],
    follow_up: { title: "Check manifold seals on the next packer" },
  };
}

const base64Of = (bytes: number) => Math.ceil(bytes / 3) * 4;

/** Every open work order on the first working shift of the week. */
function weekDraftFor(data: Record<string, unknown>): unknown {
  const lines = (key: string) =>
    Array.isArray(data[key])
      ? (data[key] as unknown[]).map((line) => String(line).split(" | "))
      : [];
  const [day, shift_id, , crew] = lines("crew_hours")[0] ?? [];
  if (!day || !shift_id) return { placements: [] };
  return {
    placements: lines("open_work").map(([work_order_id]) => ({
      work_order_id,
      day,
      shift_id,
      crew_id: crew && crew !== "-" ? crew : null,
      reason: "Placed by the development fake",
    })),
  };
}

const DAYS = { day: 1, week: 7, month: 30 } as const;

interface SentPage {
  page: number | null;
  /** The page's first line; null for typed words. */
  heading: string | null;
  text: string;
}

/** A PM draft citing the words it was sent, in the provider contract README documents. */
function pmDraftFor(data: Record<string, unknown>): unknown {
  const pages: SentPage[] = (data.manual_pages as string[] | undefined)?.map(
    (sent) => {
      const [head = "", ...lines] = sent.split("\n");
      const text = lines.join("\n");
      return {
        page: Number(head.slice(3)),
        heading: lines[0]?.trim() || null,
        text,
      };
    },
  ) ?? [{ page: null, heading: null, text: String(data.description) }];
  const cite = (on: SentPage, quote: string, why: string) => ({
    page: on.page,
    quote,
    heading: on.heading,
    why,
  });
  /** The first match on any page, with the page it is on. */
  const first = (pattern: RegExp) => {
    for (const on of pages) {
      const match = pattern.exec(on.text);
      if (match) return { on, match };
    }
    return null;
  };

  const fields: Record<string, unknown> = {};
  const every = first(/every (?:(\d+) )?(day|week|month)s?/i);
  const named = every?.on ?? pages[0];
  const line = (named?.text.split(/[\n.:]/)[0] ?? "").trim().slice(0, 120);
  if (named && line.length >= 3)
    fields.title = {
      value: line,
      ...cite(named, line, "The source names this job."),
    };
  if (every) {
    const [said, n, unit = "day"] = every.match;
    const days = Number(n ?? 1) * DAYS[unit.toLowerCase() as keyof typeof DAYS];
    fields.interval_days = {
      value: days,
      ...cite(
        every.on,
        said,
        `The source says “${said}”. Hum wrote it as ${days} days.`,
      ),
    };
  }
  const lead = first(/(\d+) days? (?:ahead|before)/i);
  if (lead)
    fields.lead_days = {
      value: Number(lead.match[1]),
      ...cite(lead.on, lead.match[0], `The source says “${lead.match[0]}”.`),
    };
  const hours = first(/takes (?:about )?(\d+(?:\.\d+)?) hours?/i);
  if (hours)
    fields.estimated_hours = {
      value: Number(hours.match[1]),
      ...cite(hours.on, hours.match[0], `The source says “${hours.match[0]}”.`),
    };

  // Each bullet is a step; one with "at most" or "at least" is a reading.
  const checklist = pages.flatMap((on) =>
    [...on.text.matchAll(/^\s*(?:[-•*]|\d+[.)])\s+(.+?)\s*$/gm)].map(
      ([, said = ""]) => {
        const limit = /,?\s*at (most|least) (\d+(?:\.\d+)?) ?([^\s.,]+)?/i.exec(
          said,
        );
        const bound = limit ? Number(limit[2]) : null;
        return {
          section: "",
          kind: limit ? "reading" : "pass_fail",
          title: limit ? said.slice(0, limit.index).trim() : said,
          required: true,
          reading_min: limit?.[1]?.toLowerCase() === "least" ? bound : null,
          reading_max: limit?.[1]?.toLowerCase() === "most" ? bound : null,
          reading_unit: limit?.[3] ?? null,
          safety: readsAsSafety(said),
          ...cite(on, said, "The source lists this step."),
        };
      },
    ),
  );
  const parts = pages.flatMap((on) =>
    [
      ...on.text.matchAll(/(?:use|and) ([^()\n.]+?) \((\d+(?:\.\d+)?) off\)/gi),
    ].map(([said = "", name = "", quantity]) => ({
      name,
      quantity: Number(quantity),
      ...cite(on, said.replace(/^(?:use|and) /i, ""), "The source names it."),
    })),
  );
  return { fields, checklist, parts };
}

interface SentStep {
  ref: string;
  results: { outcome?: string; outside?: boolean }[];
}

/** An interval proposal from the records it was sent, in the contract README documents. */
function intervalProposalFor(data: Record<string, unknown>): unknown {
  const pm = JSON.parse(String(data.pm)) as {
    interval_days: number | null;
    lead_days: number | null;
    meter: { interval: number } | null;
  };
  const parse = (lines: unknown) =>
    ((lines as string[] | undefined) ?? []).map(
      (line) => JSON.parse(line) as SentStep,
    );
  const checks = parse(data.checks);
  const readings = parse(data.readings);
  const orders = parse(data.work_orders);
  const bad = (step: SentStep) =>
    step.results.filter((r) => r.outcome === "fail" || r.outside).length;
  const failing = (steps: SentStep[]) => steps.find((s) => bad(s) >= 2);
  const check = failing(checks);
  const reading = failing(readings);
  const clean =
    orders.length === 0 && [...checks, ...readings].every((s) => bad(s) === 0);
  const factor = check || reading ? 2 / 3 : clean ? 1.5 : null;
  if (factor === null) return { proposal: null };
  const longer = factor > 1;
  const days =
    pm.interval_days === null
      ? null
      : Math.max(
          Math.round(pm.interval_days * factor),
          (pm.lead_days ?? 0) + 1,
        );
  const meter =
    pm.meter === null ? null : Math.round(pm.meter.interval * factor);
  // Longer cites a step answered on every cycle: Hum takes a gap as no support.
  const cycles = ((data.cycles as string[] | undefined) ?? []).length;
  const answered = (steps: SentStep[]) =>
    steps.find((s) => s.results.length === cycles)?.ref ?? null;
  const cited = {
    check: longer ? answered(checks) : (check?.ref ?? null),
    reading: longer ? answered(readings) : (reading?.ref ?? null),
  };
  if (longer && cited.check === null && cited.reading === null)
    return { proposal: null };
  return {
    proposal: {
      interval_days: days,
      meter_interval: meter,
      ...cited,
      work_orders: [],
    },
  };
}

const EVENT_NOUNS = {
  asset: "asset",
  location: "location",
  pm: "pm",
} as const;

/** Moves and decisions with an event of their own, before any move of the status. */
const OWN_EVENTS = [
  ["work_on_hold", /\b(?:is|are) put on hold\b/i],
  ["work_cancelled", /\b(?:is|are) cancelled\b/i],
  ["work_reopened", /\b(?:is|are) reopened\b/i],
  ["approval_approved", /\b(?:is|are) approved\b/i],
  ["approval_rejected", /\b(?:is|are) rejected\b/i],
  ["meter_reading_confirmed", /\breadings? (?:is|are) confirmed\b/i],
  ["work_assigned", /\bassigned to someone or to a crew\b/i],
  ["work_rescheduled", /\bday or shift changes\b/i],
  ["work_due", /\bdue today or overdue\b/i],
  ["work_parts_moved", /\breserved parts are moved to another\b/i],
  ["work_parts_short", /\bnot enough parts for\b/i],
  ["work_parts_issued", /\bparts are issued to\b/i],
  ["work_parts_returned", /\breturned to stock\b/i],
  ["work_parts_picked", /\b(?:is|are) picked\b/i],
  ["work_parts_kit_ready", /\bready to collect\b/i],
] as const;

/** A rule draft quoting the words it was sent, in the contract README documents; null when "down". */
export function ruleDraftFor(request: string): unknown {
  if (/\bno answer\b/i.test(request)) return null;
  if (/\bcerrar\b/i.test(request))
    return { outcome: "declined", reason: "status" };
  // The first ask ends the part about what happens.
  const asks = [
    ...request.matchAll(/\b(tell|notify|call|raise|fill in)\b/gi),
  ].filter(
    ({ index }) =>
      /[,.;]\s*(?:and |then )*$/i.test(request.slice(0, index)) || index === 0,
  );
  const start = asks[0]?.index ?? request.length;
  const when = request.slice(0, start);

  const verb =
    /\b(?:is|are|gets?) (created|raised|added|changed|edited)\b/i.exec(when);
  const moved = /\b(?:is|are) (?:put|set|moved) (?:on|to|in) [\w ]+/i.exec(
    when,
  );
  const [, noun = "work order"] =
    /\b(asset|location|pm)s?\b/i.exec(when.slice(0, verb?.index ?? 0)) ?? [];
  const about =
    EVENT_NOUNS[noun.toLowerCase() as keyof typeof EVENT_NOUNS] ?? "work_order";
  const [own] = OWN_EVENTS.flatMap(([value, words]) => {
    const said = words.exec(when)?.[0];
    return said ? [{ value, said }] : [];
  });
  const event = own
    ? own
    : verb
      ? {
          value: `${about}_${/^(?:changed|edited)$/i.test(verb[1] ?? "") ? "changed" : "created"}`,
          said: verb[0],
        }
      : moved
        ? { value: "work_order_status_moved", said: moved[0].trim() }
        : null;

  const conditions: Record<string, unknown>[] = [];
  let kind = "";
  for (const type of workTypes) {
    const label = workTypeLabels[type];
    const said = new RegExp(`\\b${label}s?\\b`, "i").exec(when)?.[0];
    if (!said) continue;
    kind = said;
    conditions.push({ kind: "work_type", value: type, said });
  }
  const place = /\b(?:on|in|at) ([A-Z][\w-]*(?: [A-Z0-9][\w-]*)*)/.exec(
    when,
  )?.[1];
  if (place) conditions.push({ kind: "location", said: place });

  const actions = asks.map((ask, at) => {
    const end = asks[at + 1]?.index ?? request.length;
    const said = request
      .slice(ask.index, end)
      .replace(/[\s,.;]*(?:\band|\bthen)?[\s,.;]*$/i, "");
    switch (ask[0].toLowerCase()) {
      case "call":
        return { kind: "call_webhook", said };
      case "raise":
        return { kind: "raise_work_order", said };
      case "fill in":
        return { kind: "fill_blanks", said };
    }
    const recipients = said
      .slice(ask[0].length)
      .split(/,|\band\b/)
      .map((who) => who.trim())
      .filter((who) => /^(?:every |the )?[A-Z]/.test(who))
      .map((who) => {
        const role = ruleRecipientRoles.find((r) =>
          new RegExp(`\\b${roleName(r)}s?$`, "i").test(who),
        );
        const name = /^crew\b/i.test(who)
          ? /^crew(?: [\w-]+)?/i.exec(who)
          : null;
        return role
          ? { kind: "role", value: role, said: who }
          : name
            ? { kind: "crew", said: name[0] }
            : {
                kind: "person",
                said:
                  /^[\p{Lu}][\p{L}'’-]*(?: \p{Lu}[\p{L}'’-]*)*/u.exec(
                    who,
                  )?.[0] ?? who,
              };
      });
    return { kind: "notify", said: ask[0], recipients };
  });
  const name = [place, kind.toLowerCase()].filter(Boolean).join(" ");
  return { outcome: "draft", name: name || null, event, conditions, actions };
}
