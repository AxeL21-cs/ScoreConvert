/**
 * Built-in demo score: the first phrase of Beethoven's "Ode to Joy".
 * Loaded on first visit so the page never starts empty.
 */

import { Note, Score } from "./scoreTypes";

function note(pitch: string, startBeat: number, durationBeats: number): Note {
  return { pitch, startBeat, durationBeats, velocity: 85, isRest: false };
}

export function createSampleScore(): Score {
  return {
    title: "Ode to Joy (sample)",
    tempo: 120,
    timeSignature: "4/4",
    keySignature: "C",
    tracks: [
      {
        name: "Piano",
        instrument: "piano",
        notes: [
          // Measure 1
          note("E4", 0, 1),
          note("E4", 1, 1),
          note("F4", 2, 1),
          note("G4", 3, 1),
          // Measure 2
          note("G4", 4, 1),
          note("F4", 5, 1),
          note("E4", 6, 1),
          note("D4", 7, 1),
          // Measure 3
          note("C4", 8, 1),
          note("C4", 9, 1),
          note("D4", 10, 1),
          note("E4", 11, 1),
          // Measure 4 (dotted quarter + eighth + half)
          note("E4", 12, 1.5),
          note("D4", 13.5, 0.5),
          note("D4", 14, 2),
        ],
      },
    ],
  };
}
