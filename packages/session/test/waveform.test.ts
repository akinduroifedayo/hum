import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  levelOfDecibels,
  PEAK_COUNT,
  peaksFromLevels,
  peaksOf,
  playedBars,
  playedShare,
  seekPosition,
  stepPosition,
  waveformBars,
  waveformValueText,
} from "../src/waveform.ts";

// DESIGN.md › Recording waveform (#282).

describe("recording waveform (#282)", () => {
  it("takes 48 peaks from the meter levels, the loudest in each share", () => {
    const levels = Array.from({ length: 96 }, (_, i) => (i % 2 ? 0.5 : 0.25));
    const peaks = peaksFromLevels(levels);
    assert.equal(peaks?.length, PEAK_COUNT);
    assert.ok(peaks?.every((p) => p === 0.5));
  });

  it("stretches a short recording's few levels and never makes one up", () => {
    const peaks = peaksFromLevels([0.1, 0.9]);
    assert.equal(peaks?.length, PEAK_COUNT);
    assert.equal(peaks?.[0], 0.1);
    assert.equal(peaks?.[47], 0.9);
    assert.equal(peaksFromLevels([]), null);
    assert.equal(peaksFromLevels([Number.NaN]), null);
  });

  it("reads decibels as the live waveform does", () => {
    assert.equal(levelOfDecibels(-60), 0);
    assert.equal(levelOfDecibels(-30), 0.5);
    assert.equal(levelOfDecibels(5), 1);
    assert.equal(levelOfDecibels(-160), 0);
  });

  it("accepts only 48 numbers from 0 to 1 as saved peaks", () => {
    const ok = Array(48).fill(0.3);
    assert.deepEqual(peaksOf(ok), ok);
    assert.equal(peaksOf(Array(47).fill(0.3)), null);
    assert.equal(peaksOf([...Array(47).fill(0.3), 2]), null);
    assert.equal(peaksOf(null), null);
    assert.equal(peaksOf("0.3"), null);
  });

  it("draws 48 bars from 2 to 24pt, 3pt wide on a wide track", () => {
    const peaks = [0, 1, ...Array(46).fill(0.5)];
    const bars = waveformBars(peaks, 200);
    assert.equal(bars.heights.length, 48);
    assert.equal(bars.heights[0], 2);
    assert.equal(bars.heights[1], 24);
    assert.equal(bars.heights[2], 13);
    assert.equal(bars.width, 2);
    assert.equal(waveformBars(peaks, 240).width, 3);
  });

  it("draws 24 bars below 160pt, each the larger of a pair", () => {
    const peaks = [0, 1, 0.2, 0.1, ...Array(44).fill(0)];
    const bars = waveformBars(peaks, 159);
    assert.equal(bars.heights.length, 24);
    assert.equal(bars.heights[0], 24);
    assert.equal(bars.heights[1], 6.4);
  });

  it("draws no bars without peaks: a flat track", () => {
    assert.deepEqual(waveformBars(null, 300), { heights: [], width: 3 });
  });

  it("fills played bars whole, left to right", () => {
    assert.equal(playedBars(48, 0, 40000), 0);
    assert.equal(playedBars(48, 12000, 40000), 14);
    assert.equal(playedBars(48, 40000, 40000), 48);
    assert.equal(playedBars(48, 50000, 40000), 48);
    assert.equal(playedBars(48, 1000, 0), 0);
    assert.equal(playedShare(10000, 40000), 0.25);
  });

  it("seeks where the finger is, and steps 5 seconds within the recording", () => {
    assert.equal(seekPosition(50, 200, 40000), 10000);
    assert.equal(seekPosition(-5, 200, 40000), 0);
    assert.equal(seekPosition(300, 200, 40000), 40000);
    assert.equal(stepPosition(12000, 40000, "forward"), 17000);
    assert.equal(stepPosition(3000, 40000, "back"), 0);
    assert.equal(stepPosition(38000, 40000, "forward"), 40000);
    assert.equal(stepPosition(12000, 40000, "start"), 0);
    assert.equal(stepPosition(12000, 40000, "end"), 40000);
  });

  it("names the slider's value in seconds", () => {
    assert.equal(waveformValueText(12000, 40000), "12 seconds of 40");
  });
});
