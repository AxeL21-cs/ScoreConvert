/**
 * Internal score model - the single source of truth for the whole app.
 *
 * The score is stored as structured data (never as rendered notation).
 * All time values are in beats, where 1 beat = 1 quarter note in 4/4.
 * This mirrors the Pydantic models in /backend/app/models.py.
 */

export interface Note {
  /** Scientific pitch name, e.g. "C4", "F#3", "Bb5". Empty when isRest. */
  pitch: string;
  /** Position from the start of the score, in beats. */
  startBeat: number;
  /** Length in beats (1.0 = quarter note in 4/4). */
  durationBeats: number;
  /** MIDI velocity 1-127 (loudness). */
  velocity: number;
  isRest: boolean;
}

export interface Track {
  name: string;
  instrument: string;
  notes: Note[];
}

export interface Score {
  title: string;
  tempo: number;
  timeSignature: string;
  keySignature: string;
  tracks: Track[];
}

/** Identifies one note in the score: tracks[trackIndex].notes[noteIndex]. */
export interface NoteRef {
  trackIndex: number;
  noteIndex: number;
}

// ---------------------------------------------------------------------------
// Durations the editor supports (sixteenth-note grid, with dotted values)
// ---------------------------------------------------------------------------

export interface DurationOption {
  beats: number;
  label: string;
  /** VexFlow duration code, without the "r" rest suffix. */
  vexflow: string;
  dotted: boolean;
}

export const DURATION_OPTIONS: DurationOption[] = [
  { beats: 4, label: "Whole", vexflow: "w", dotted: false },
  { beats: 3, label: "Dotted half", vexflow: "h", dotted: true },
  { beats: 2, label: "Half", vexflow: "h", dotted: false },
  { beats: 1.5, label: "Dotted quarter", vexflow: "q", dotted: true },
  { beats: 1, label: "Quarter", vexflow: "q", dotted: false },
  { beats: 0.75, label: "Dotted eighth", vexflow: "8", dotted: true },
  { beats: 0.5, label: "Eighth", vexflow: "8", dotted: false },
  { beats: 0.25, label: "Sixteenth", vexflow: "16", dotted: false },
];

/** Smallest rhythmic unit supported by the MVP (a sixteenth note). */
export const QUANT = 0.25;

// ---------------------------------------------------------------------------
// Pitch helpers (C4 = MIDI 60)
// ---------------------------------------------------------------------------

const STEP_TO_SEMITONE: Record<string, number> = {
  C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11,
};

const SEMITONE_TO_NAME = [
  "C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B",
];

const PITCH_RE = /^([A-Ga-g])([#b]{0,2})(-?\d+)$/;

export function pitchToMidi(pitch: string): number {
  const match = PITCH_RE.exec(pitch.trim());
  if (!match) throw new Error(`Invalid pitch name: ${pitch}`);
  const [, step, accidental, octave] = match;
  let semitone = STEP_TO_SEMITONE[step.toUpperCase()];
  semitone += (accidental.match(/#/g) ?? []).length;
  semitone -= (accidental.match(/b/g) ?? []).length;
  const midi = (parseInt(octave, 10) + 1) * 12 + semitone;
  if (midi < 0 || midi > 127) throw new Error(`Pitch out of range: ${pitch}`);
  return midi;
}

export function midiToPitch(midi: number): string {
  const clamped = Math.min(127, Math.max(0, Math.round(midi)));
  const octave = Math.floor(clamped / 12) - 1;
  return `${SEMITONE_TO_NAME[clamped % 12]}${octave}`;
}

/** Shift a pitch by N semitones, respelling with sharps. */
export function transposePitch(pitch: string, semitones: number): string {
  return midiToPitch(pitchToMidi(pitch) + semitones);
}

export function isValidPitch(pitch: string): boolean {
  if (!PITCH_RE.test(pitch.trim())) return false;
  try {
    pitchToMidi(pitch);
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Score helpers
// ---------------------------------------------------------------------------

export function beatsPerMeasure(timeSignature: string): number {
  const [numerator, denominator] = timeSignature
    .split("/")
    .map((part) => parseInt(part, 10));
  if (!numerator || !denominator) return 4;
  return numerator * (4 / denominator);
}

/** Beat where the last sounding event of a track ends. */
export function trackEndBeat(track: Track): number {
  return track.notes.reduce(
    (end, note) => Math.max(end, note.startBeat + note.durationBeats),
    0,
  );
}

export function scoreEndBeat(score: Score): number {
  return score.tracks.reduce((end, track) => Math.max(end, trackEndBeat(track)), 0);
}

export function quantizeBeat(beat: number): number {
  return Math.round(beat / QUANT) * QUANT;
}

export function createEmptyScore(title = "Untitled Score"): Score {
  return {
    title,
    tempo: 120,
    timeSignature: "4/4",
    keySignature: "C",
    tracks: [{ name: "Piano", instrument: "piano", notes: [] }],
  };
}

/** Deep-clone a score (the model is plain JSON, so this is safe). */
export function cloneScore(score: Score): Score {
  return JSON.parse(JSON.stringify(score)) as Score;
}
