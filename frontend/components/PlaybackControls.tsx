"use client";

/**
 * Score playback with Tone.js.
 *
 * The score model is converted to timed events (lib/scoreToPlayback.ts) and
 * scheduled on the Tone.js transport with a simple polyphonic synth. While
 * playing, the component reports which notes are sounding through
 * onPlayingNotesChange so the score viewer can highlight them, like the
 * moving playback highlight in Flat.io / MuseScore.
 *
 * The parent can drive playback from keyboard shortcuts through the
 * imperative handle (toggle / stop).
 */

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import * as Tone from "tone";

import { PlaybackEvent, scoreToPlayback } from "@/lib/scoreToPlayback";
import { NoteRef, Score } from "@/lib/scoreTypes";

export interface PlaybackHandle {
  toggle: () => void;
  stop: () => void;
}

interface PlaybackControlsProps {
  score: Score;
  onPlayingNotesChange: (refs: NoteRef[]) => void;
  onChangeTempo: (tempo: number) => void;
}

type PlaybackState = "stopped" | "playing" | "paused";

const PlaybackControls = forwardRef<PlaybackHandle, PlaybackControlsProps>(
  function PlaybackControls(
    { score, onPlayingNotesChange, onChangeTempo },
    ref,
  ) {
    const [playbackState, setPlaybackState] = useState<PlaybackState>("stopped");
    const stateRef = useRef<PlaybackState>("stopped");
    const synthRef = useRef<Tone.PolySynth | null>(null);
    const partRef = useRef<Tone.Part | null>(null);
    const eventsRef = useRef<PlaybackEvent[]>([]);
    const highlightTimerRef = useRef<number | null>(null);
    const lastEmittedRef = useRef<string>("");
    const scoreRef = useRef(score);

    stateRef.current = playbackState;
    scoreRef.current = score;

    /**
     * Highlight loop: poll the transport clock and report which notes are
     * sounding right now. Deriving this from the clock (rather than from
     * per-note callbacks) keeps the visuals correct across pause/resume.
     */
    const startHighlightLoop = useCallback(() => {
      if (highlightTimerRef.current !== null) return;
      highlightTimerRef.current = window.setInterval(() => {
        const now = Tone.getTransport().seconds;
        const refs: NoteRef[] = [];
        for (const event of eventsRef.current) {
          if (now >= event.time && now < event.time + event.duration) {
            refs.push({ trackIndex: event.trackIndex, noteIndex: event.noteIndex });
          }
        }
        const fingerprint = refs
          .map((ref) => `${ref.trackIndex}:${ref.noteIndex}`)
          .join(",");
        if (fingerprint !== lastEmittedRef.current) {
          lastEmittedRef.current = fingerprint;
          onPlayingNotesChange(refs);
        }
      }, 50);
    }, [onPlayingNotesChange]);

    const clearHighlights = useCallback(() => {
      if (highlightTimerRef.current !== null) {
        window.clearInterval(highlightTimerRef.current);
        highlightTimerRef.current = null;
      }
      lastEmittedRef.current = "";
      onPlayingNotesChange([]);
    }, [onPlayingNotesChange]);

    const stop = useCallback(() => {
      const transport = Tone.getTransport();
      transport.stop();
      transport.cancel();
      partRef.current?.dispose();
      partRef.current = null;
      synthRef.current?.releaseAll();
      clearHighlights();
      setPlaybackState("stopped");
    }, [clearHighlights]);

    const play = useCallback(async () => {
      if (stateRef.current === "paused") {
        Tone.getTransport().start();
        setPlaybackState("playing");
        return;
      }

      await Tone.start(); // unlock the browser audio context (user gesture)

      if (!synthRef.current) {
        synthRef.current = new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: "triangle" },
          envelope: { attack: 0.005, decay: 0.1, sustain: 0.6, release: 0.4 },
          volume: -8,
        }).toDestination();
      }
      const synth = synthRef.current;

      const transport = Tone.getTransport();
      transport.stop();
      transport.cancel();
      transport.position = 0;
      partRef.current?.dispose();
      clearHighlights();

      const plan = scoreToPlayback(scoreRef.current);
      if (plan.events.length === 0) return;
      eventsRef.current = plan.events;

      partRef.current = new Tone.Part(
        (time, event) => {
          synth.triggerAttackRelease(
            event.pitch,
            event.duration,
            time,
            event.velocity,
          );
        },
        plan.events.map((event) => [event.time, event] as const),
      ).start(0);

      transport.scheduleOnce(() => stop(), plan.totalDuration + 0.5);
      transport.start();
      startHighlightLoop();
      setPlaybackState("playing");
    }, [clearHighlights, startHighlightLoop, stop]);

    const pause = useCallback(() => {
      Tone.getTransport().pause();
      setPlaybackState("paused");
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        toggle: () => {
          if (stateRef.current === "playing") {
            pause();
          } else {
            void play();
          }
        },
        stop,
      }),
      [pause, play, stop],
    );

    // Release audio resources when the component unmounts.
    useEffect(() => {
      return () => {
        Tone.getTransport().stop();
        Tone.getTransport().cancel();
        partRef.current?.dispose();
        synthRef.current?.dispose();
        synthRef.current = null;
        if (highlightTimerRef.current !== null) {
          window.clearInterval(highlightTimerRef.current);
        }
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // If the user edits the score mid-playback, stop so the audio always
    // matches what is on screen.
    useEffect(() => {
      if (stateRef.current !== "stopped") stop();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [score]);

    const hasNotes = score.tracks.some((track) =>
      track.notes.some((note) => !note.isRest),
    );

    return (
      <div className="playback-controls">
        {playbackState === "playing" ? (
          <button
            className="tool-btn tool-btn-primary"
            onClick={pause}
            aria-label="Pause"
            title="Pause (Space)"
          >
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
              <rect x="3" y="2" width="3.6" height="12" rx="1" fill="currentColor" />
              <rect x="9.4" y="2" width="3.6" height="12" rx="1" fill="currentColor" />
            </svg>
          </button>
        ) : (
          <button
            className="tool-btn tool-btn-primary"
            onClick={() => void play()}
            disabled={!hasNotes}
            aria-label="Play"
            title={hasNotes ? "Play (Space)" : "Add some notes first"}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M4 2.2 L13.5 8 L4 13.8 Z" fill="currentColor" />
            </svg>
          </button>
        )}
        <button
          className="tool-btn"
          onClick={stop}
          disabled={playbackState === "stopped"}
          aria-label="Stop"
          title="Stop"
        >
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
            <rect x="3" y="3" width="10" height="10" rx="1.5" fill="currentColor" />
          </svg>
        </button>
        <label className="tempo-field" title="Tempo (quarter notes per minute)">
          <span className="tempo-glyph">♩</span>
          <span>=</span>
          <input
            type="number"
            min={30}
            max={300}
            value={score.tempo}
            onChange={(event) => {
              const tempo = Number(event.target.value);
              if (tempo >= 30 && tempo <= 300) onChangeTempo(tempo);
            }}
            aria-label="Tempo in BPM"
          />
        </label>
      </div>
    );
  },
);

export default PlaybackControls;
