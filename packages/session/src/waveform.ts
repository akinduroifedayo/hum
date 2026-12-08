import { t } from "@hum/i18n/session";

/**
 * A recording's waveform (#282, DESIGN.md › Recording waveform): one model
 * for the phone and web components. Peaks are 48 amplitudes between 0 and 1,
 * taken on the phone while recording. They hold no words, but they follow
 * AI rule 9 like the recording: only the people who may play it get them.
 */
export const PEAK_COUNT = 48;

/** Track height and the shortest and tallest bar, in points. */
export const WAVEFORM_TRACK = 24;
const SHORTEST_BAR = 2;

/** Below this track width the waveform draws 24 bars, each the larger of a pair. */
export const NARROW_TRACK = 160;
/** At this track width and wider, each bar is 3pt instead of 2pt. */
export const WIDE_TRACK = 240;

/** Assistive tech and the keyboard move the playhead in steps of 5 seconds. */
export const SEEK_STEP_MS = 5000;

/** Saved peaks from Hum or the phone's queue, or null when they aren't 48 numbers from 0 to 1. */
export function peaksOf(value: unknown): number[] | null {
  if (!Array.isArray(value) || value.length !== PEAK_COUNT) return null;
  return value.every((p) => typeof p === "number" && p >= 0 && p <= 1)
    ? (value as number[])
    : null;
}

/**
 * The 48 peaks of a recording from the meter levels read while it recorded
 * (each 0 to 1, oldest first): the loudest level in each 48th of the
 * recording, rounded to 2 places. A short recording with fewer levels than
 * bars repeats each level across its share. No levels: null, never a made-up
 * shape.
 */
export function peaksFromLevels(levels: readonly number[]): number[] | null {
  const kept = levels.filter((l) => Number.isFinite(l));
  if (kept.length === 0) return null;
  const peaks: number[] = [];
  for (let i = 0; i < PEAK_COUNT; i++) {
    const from = Math.floor((i * kept.length) / PEAK_COUNT);
    const to = Math.max(
      from + 1,
      Math.floor(((i + 1) * kept.length) / PEAK_COUNT),
    );
    const loudest = Math.max(...kept.slice(from, to));
    peaks.push(Math.round(Math.min(1, Math.max(0, loudest)) * 100) / 100);
  }
  return peaks;
}

/** A meter reading in decibels as a level from 0 to 1, as the live waveform reads it. */
export function levelOfDecibels(decibels: number): number {
  return Math.max(0, Math.min(1, (decibels + 60) / 60));
}

export interface WaveformBars {
  /** Each bar's height in points, from 2 to 24; empty when there are no peaks (a flat track). */
  heights: number[];
  /** Each bar's width in points. */
  width: number;
}

/**
 * The bars to draw across a track this wide: 48, or 24 below 160pt, each
 * then the larger of a pair. No peaks: no bars, and the component draws a
 * flat 2pt track.
 */
export function waveformBars(
  peaks: readonly number[] | null,
  trackWidth: number,
): WaveformBars {
  const width = trackWidth >= WIDE_TRACK ? 3 : 2;
  if (!peaks) return { heights: [], width };
  const levels =
    trackWidth < NARROW_TRACK
      ? Array.from({ length: peaks.length / 2 }, (_, i) =>
          Math.max(peaks[2 * i] ?? 0, peaks[2 * i + 1] ?? 0),
        )
      : [...peaks];
  return {
    heights: levels.map(
      (level) =>
        Math.round(
          (SHORTEST_BAR + level * (WAVEFORM_TRACK - SHORTEST_BAR)) * 10,
        ) / 10,
    ),
    width,
  };
}

/**
 * How many bars, from the left, are played: filled by bar, with no partial
 * bar, so the fill follows the audio clock without a gradient.
 */
export function playedBars(
  barCount: number,
  positionMs: number,
  durationMs: number,
): number {
  if (durationMs <= 0 || positionMs <= 0) return 0;
  return Math.min(
    barCount,
    Math.floor((barCount * Math.min(positionMs, durationMs)) / durationMs),
  );
}

/** Of the track's width, how much is played: the flat track's fill and a drag's position. */
export function playedShare(positionMs: number, durationMs: number): number {
  if (durationMs <= 0) return 0;
  return Math.max(0, Math.min(1, positionMs / durationMs));
}

/** The time a tap or drag at `x` of a track `width` wide points at. */
export function seekPosition(
  x: number,
  width: number,
  durationMs: number,
): number {
  if (width <= 0) return 0;
  return Math.round(Math.max(0, Math.min(1, x / width)) * durationMs);
}

/** One step of the slider: ±5 seconds, kept within the recording. */
export function stepPosition(
  positionMs: number,
  durationMs: number,
  direction: "forward" | "back" | "start" | "end",
): number {
  if (direction === "start") return 0;
  if (direction === "end") return durationMs;
  const next = positionMs + (direction === "forward" ? 1 : -1) * SEEK_STEP_MS;
  return Math.max(0, Math.min(durationMs, next));
}

/** The slider's name for assistive tech. */
export function waveformLabel(): string {
  return t("session.waveform.waveformLabel");
}

/** The slider's value for assistive tech: `12 seconds of 40`. */
export function waveformValueText(
  positionMs: number,
  durationMs: number,
): string {
  return t("session.waveform.waveformValueText", {
    position: Math.round(Math.max(0, positionMs) / 1000),
    duration: Math.round(Math.max(0, durationMs) / 1000),
  });
}

/** Under the row when playing failed. */
export function waveformFailure(): { text: string; retry: string } {
  return {
    text: t("session.waveform.waveformFailure.text"),
    retry: t("session.waveform.waveformFailure.retry"),
  };
}
