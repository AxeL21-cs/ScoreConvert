/**
 * Convert the score model into a flat list of timed playback events.
 *
 * The tempo is baked into the event times (seconds), so the playback layer
 * (Tone.js in PlaybackControls.tsx) can schedule events directly without
 * touching the transport's BPM.
 */

import { Score } from "./scoreTypes";

export interface PlaybackEvent {
  /** Start time in seconds from the beginning of the score. */
  time: number;
  /** Pitch name understood by Tone.js, e.g. "C4", "F#3", "Bb5". */
  pitch: string;
  /** Length in seconds. */
  duration: number;
  /** Normalized velocity 0..1. */
  velocity: number;
  /** Where this event came from, so the UI can highlight playing notes. */
  trackIndex: number;
  noteIndex: number;
}

export interface PlaybackPlan {
  events: PlaybackEvent[];
  /** Total length in seconds (end of the last note). */
  totalDuration: number;
}

export function scoreToPlayback(score: Score): PlaybackPlan {
  const secondsPerBeat = 60 / (score.tempo || 120);
  const events: PlaybackEvent[] = [];
  let totalDuration = 0;

  score.tracks.forEach((track, trackIndex) => {
    track.notes.forEach((note, noteIndex) => {
      if (note.isRest || !note.pitch) return;
      const time = note.startBeat * secondsPerBeat;
      // Shorten very slightly so repeated pitches re-trigger cleanly.
      const duration = Math.max(
        note.durationBeats * secondsPerBeat - 0.02,
        0.05,
      );
      events.push({
        time,
        pitch: note.pitch,
        duration,
        velocity: Math.min(1, Math.max(0.05, note.velocity / 127)),
        trackIndex,
        noteIndex,
      });
      totalDuration = Math.max(totalDuration, time + duration);
    });
  });

  events.sort((a, b) => a.time - b.time);
  return { events, totalDuration };
}
