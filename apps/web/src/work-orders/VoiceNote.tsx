import {
  durationText,
  playedBars,
  playedShare,
  seekPosition,
  stepPosition,
  waveformBars,
  waveformFailure,
  waveformLabel,
  waveformValueText,
} from "@hum/session";
import {
  type KeyboardEvent,
  type PointerEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { mediaCopy } from "../media-copy.ts";
import { Icon } from "../shell/Icon.tsx";
import { mediaContentPath, mediaPeaks } from "../work-orders-api.ts";

/**
 * A recording someone may play, on the work sheet (#282, DESIGN.md ›
 * Recording waveform): a round play/pause button, the recording's 48 peaks as
 * bars (a flat track when it has none), and the mono time. Click or drag the
 * track to seek; the track is a `Voice note` slider stepping 5 seconds with
 * ←/→, Home and End. It replaces the browser's own audio controls.
 */
export function VoiceNote({
  mediaId,
  durationMs: savedMs,
}: {
  mediaId: string;
  durationMs: number | null;
}) {
  const audio = useRef<HTMLAudioElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [peaks, setPeaks] = useState<number[] | null>(null);
  const [loadedMs, setLoadedMs] = useState<number | null>(null);
  const [positionMs, setPositionMs] = useState(0);
  const [scrubMs, setScrubMs] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [moved, setMoved] = useState(false);
  const [failed, setFailed] = useState(false);
  /** The person pressed play: only then is a load error a play failure. */
  const asked = useRef(false);
  const durationMs = savedMs ?? loadedMs ?? 0;

  useEffect(() => {
    let current = true;
    mediaPeaks(mediaId).then((p) => {
      if (current) setPeaks(p);
    });
    return () => {
      current = false;
    };
  }, [mediaId]);

  useLayoutEffect(() => {
    const el = track.current;
    if (!el) return;
    setWidth(el.clientWidth);
    if (typeof ResizeObserver === "undefined") return;
    const seen = new ResizeObserver(([entry]) =>
      setWidth(entry?.contentRect.width ?? 0),
    );
    seen.observe(el);
    return () => seen.disconnect();
  }, []);

  const seek = (ms: number) => {
    const el = audio.current;
    setPositionMs(ms);
    setMoved(true);
    if (el && Number.isFinite(el.duration)) el.currentTime = ms / 1000;
  };

  const toggle = () => {
    const el = audio.current;
    if (!el || loading) return;
    if (!el.paused) {
      el.pause();
      return;
    }
    setFailed(false);
    asked.current = true;
    if (el.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) setLoading(true);
    if (positionMs > 0 && Math.abs(el.currentTime * 1000 - positionMs) > 250)
      el.currentTime = positionMs / 1000;
    el.play().catch((error: unknown) => {
      // A pause before the audio started rejects play(); that isn't a failure.
      if (error instanceof DOMException && error.name === "AbortError") return;
      setLoading(false);
      setFailed(true);
    });
  };

  // Try again loads the file afresh, then plays it, in the same click.
  const retry = () => {
    audio.current?.load();
    toggle();
  };

  const bars = waveformBars(peaks, width);
  const shownMs = scrubMs ?? positionMs;
  const played = playedBars(bars.heights.length, shownMs, durationMs);
  const length = durationText(durationMs);
  const time =
    playing || moved || scrubMs !== null
      ? mediaCopy.playbackPosition(durationText(shownMs), length)
      : length;
  const seekable = !loading && durationMs > 0;

  const at = (e: PointerEvent<HTMLDivElement>) =>
    seekPosition(
      e.clientX - e.currentTarget.getBoundingClientRect().left,
      e.currentTarget.clientWidth,
      durationMs,
    );

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const direction = {
      ArrowRight: "forward",
      ArrowUp: "forward",
      ArrowLeft: "back",
      ArrowDown: "back",
      Home: "start",
      End: "end",
    }[e.key] as "forward" | "back" | "start" | "end" | undefined;
    if (!direction || !seekable) return;
    e.preventDefault();
    seek(stepPosition(shownMs, durationMs, direction));
  };

  const failure = waveformFailure();
  return (
    <div className="wo-voice">
      <div className={`wo-voice-row${loading ? " is-loading" : ""}`}>
        <button
          type="button"
          className="wo-voice-play"
          disabled={loading}
          aria-label={
            playing ? mediaCopy.pauseVoiceNote : mediaCopy.playVoiceNote(length)
          }
          onClick={toggle}
        >
          <Icon id={playing ? "pause-bars" : "play"} size={18} />
        </button>
        <div
          ref={track}
          className="wo-voice-track"
          role="slider"
          tabIndex={0}
          aria-label={waveformLabel()}
          aria-valuemin={0}
          aria-valuemax={Math.round(durationMs / 1000)}
          aria-valuenow={Math.round(shownMs / 1000)}
          aria-valuetext={waveformValueText(shownMs, durationMs)}
          aria-disabled={!seekable}
          onKeyDown={onKey}
          onPointerDown={(e) => {
            if (!seekable || e.button !== 0) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            setScrubMs(at(e));
          }}
          onPointerMove={(e) => {
            if (scrubMs !== null) setScrubMs(at(e));
          }}
          onPointerUp={(e) => {
            if (scrubMs === null) return;
            setScrubMs(null);
            seek(at(e));
          }}
          onPointerCancel={() => setScrubMs(null)}
        >
          {bars.heights.length === 0 ? (
            <span className="wo-voice-flat">
              <span
                className="wo-voice-flat-played"
                style={{ width: `${playedShare(shownMs, durationMs) * 100}%` }}
              />
            </span>
          ) : (
            <span className="wo-voice-bars">
              {bars.heights.map((height, i) => (
                <span
                  key={i}
                  className={i < played ? "is-played" : undefined}
                  style={{ width: bars.width, height }}
                />
              ))}
            </span>
          )}
        </div>
        <span className="wo-mono wo-voice-time">{time}</span>
      </div>
      {failed ? (
        <p className="wo-voice-failure" role="alert">
          {failure.text}{" "}
          <button type="button" className="wo-link" onClick={retry}>
            {failure.retry}
          </button>
        </p>
      ) : null}
      {/* biome-ignore lint/a11y/useMediaCaption: a voice note has its transcript on the record, not a caption track. */}
      <audio
        ref={audio}
        preload="metadata"
        src={mediaContentPath(mediaId)}
        onLoadedMetadata={(e) => {
          const s = e.currentTarget.duration;
          if (Number.isFinite(s)) setLoadedMs(Math.round(s * 1000));
        }}
        onPlaying={() => {
          setLoading(false);
          setPlaying(true);
        }}
        onWaiting={() => setLoading(true)}
        onCanPlay={() => setLoading(false)}
        onPause={() => setPlaying(false)}
        onTimeUpdate={(e) =>
          setPositionMs(Math.round(e.currentTarget.currentTime * 1000))
        }
        onEnded={(e) => {
          // When it ends it goes back to the start and shows its length again.
          e.currentTarget.currentTime = 0;
          setPositionMs(0);
          setMoved(false);
          setPlaying(false);
        }}
        onError={() => {
          setLoading(false);
          setPlaying(false);
          if (asked.current) setFailed(true);
        }}
      />
    </div>
  );
}
