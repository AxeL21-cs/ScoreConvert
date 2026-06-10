"use client";

/**
 * Score playback with Tone.js.
 *
 * The score model is converted to timed events (lib/scoreToPlayback.ts) and
 * scheduled on the Tone.js transport with a simple polyphonic synth. Audio
 * can only start after a user gesture, hence the async Tone.start() in play().
 */

import { useCallback, useEffect, useRef, useState } from "react";
import * as Tone from "tone";

import { scoreToPlayback } from "@/lib/scoreToPlayback";
import { Score } from "@/lib/scoreTypes";

interface PlaybackControlsProps {
  score: Score;
}

type PlaybackState = "stopped" | "playing" | "paused";

export default function PlaybackControls({ score }: PlaybackControlsProps) {
  const [playbackState, setPlaybackState] = useState<PlaybackState>("stopped");
  const synthRef = useRef<Tone.PolySynth | null>(null);
  const partRef = useRef<Tone.Part | null>(null);

  const hasNotes = score.tracks.some((track) =>
    track.notes.some((note) => !note.isRest),
  );

  const stop = useCallback(() => {
    const transport = Tone.getTransport();
    transport.stop();
    transport.cancel();
    partRef.current?.dispose();
    partRef.current = null;
    synthRef.current?.releaseAll();
    setPlaybackState("stopped");
  }, []);

  const play = useCallback(async () => {
    // Resuming from pause keeps the existing schedule.
    if (playbackState === "paused") {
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

    const plan = scoreToPlayback(score);
    if (plan.events.length === 0) return;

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
    setPlaybackState("playing");
  }, [playbackState, score, stop]);

  const pause = useCallback(() => {
    Tone.getTransport().pause();
    setPlaybackState("paused");
  }, []);

  // Release audio resources when the component unmounts.
  useEffect(() => {
    return () => {
      Tone.getTransport().stop();
      Tone.getTransport().cancel();
      partRef.current?.dispose();
      synthRef.current?.dispose();
      synthRef.current = null;
    };
  }, []);

  // If the user edits the score mid-playback, restart from a clean state so
  // the audio always matches what is on screen.
  useEffect(() => {
    if (playbackState !== "stopped") stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [score]);

  return (
    <div className="playback-controls">
      {playbackState === "playing" ? (
        <button className="btn btn-primary" onClick={pause}>
          Pause
        </button>
      ) : (
        <button
          className="btn btn-primary"
          onClick={play}
          disabled={!hasNotes}
          title={hasNotes ? "Play the score" : "Add some notes first"}
        >
          {playbackState === "paused" ? "Resume" : "Play"}
        </button>
      )}
      <button
        className="btn"
        onClick={stop}
        disabled={playbackState === "stopped"}
      >
        Stop
      </button>
      <span className="playback-tempo">{score.tempo} BPM</span>
    </div>
  );
}
