import { parseOtherCostInput } from "@hum/session";

// What the work step screens decide in the new look, apart from drawing it.

export interface StepRow {
  id: string;
  /** No counted result yet, and this person may record one. */
  open: boolean;
  /** A required step with no result. */
  missing: boolean;
}

/** The step a person tapped, saved or was sent to. */
export interface PickedStep {
  id: string;
  /** Tapped open again after it was done, to change its result. */
  reopened: boolean;
}

/**
 * The one step in use. It starts at the first open step and moves to the next
 * one below when a result is saved. Nothing else moves it, so a sync that
 * fills in another step never takes the card away from the person.
 */
export function activeStepOf(
  rows: readonly StepRow[],
  picked: PickedStep | null,
  showMissing: boolean,
): string | null {
  const at = picked ? rows.findIndex((row) => row.id === picked.id) : -1;
  const own = rows[at];
  if (own && (own.open || picked?.reopened)) return own.id;
  const after =
    rows.slice(at + 1).find((row) => row.open) ?? rows.find((row) => row.open);
  if (own) return after?.id ?? null;
  const missing = showMissing
    ? rows.find((row) => row.open && row.missing)
    : undefined;
  return (missing ?? after)?.id ?? null;
}

/**
 * How a checkpoint with a failed step stands out from one that only has a
 * reading outside its limits. Its words already say which.
 */
export function checkpointAlert(checkpoint: {
  shown: string;
  failed: number;
}): { icon: "alert"; tone: "redline" } | null {
  return checkpoint.shown === "done" && checkpoint.failed > 0
    ? { icon: "alert", tone: "redline" }
    : null;
}

/** The minutes two fields add up to, or null while one isn't a whole number. */
export function minutesOf(hours: string, minutes: string): number | null {
  const [h, m] = [hours.trim(), minutes.trim()];
  if (!/^\d*$/.test(h) || !/^\d*$/.test(m)) return null;
  return Number(h) * 60 + Number(m);
}

/** `1 h 15 min` as its figures and units, so the figures can be set large. */
export function totalParts(total: string): { text: string; figure: boolean }[] {
  return (total.match(/[\d.,:]+|[^\d.,:\s]+/g) ?? []).map((text) => ({
    text,
    figure: /\d/.test(text),
  }));
}

/** The first letters of a name's first two words, for its circle. */
export function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => [...word][0]?.toLocaleUpperCase() ?? "")
    .join("");
}

/**
 * Where one part of the job stands: short, all picked, or held for it. The
 * counts are the four the row shows, in their order.
 */
export function partStateOf([
  required = 0,
  ,
  picked = 0,
  short = 0,
]: readonly number[]): "short" | "picked" | "held" {
  if (short > 0) return "short";
  return required > 0 && picked >= required ? "picked" : "held";
}

/**
 * A bin's room, its own code, and any counts said after it. The room can hold
 * the same separator, so the code is the last piece of the place.
 */
export function placeParts(
  place: string,
  text: string = place,
): { room: string; bin: string; rest: string } {
  const at = place.lastIndexOf(" · ");
  return {
    room: at < 0 ? "" : place.slice(0, at),
    bin: at < 0 ? place : place.slice(at + 3),
    rest: text.startsWith(place) ? text.slice(place.length) : "",
  };
}

/** The amount a cost would be saved with, or null while it can't be. */
export function typedCost(text: string): string | null {
  // Decimal keyboards can send a comma, as `otherCostDraftInput` allows.
  // A separator still waiting for its cents doesn't make `12.` wrong.
  const amount = text
    .trim()
    .replace(",", ".")
    .replace(/(\d)\.$/, "$1");
  const input = parseOtherCostInput({
    description: "-",
    amount,
    category_key: "other",
    receipt_media_id: null,
  });
  return input && !("error" in input) ? amount : null;
}
