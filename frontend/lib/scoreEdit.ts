/**
 * Pure score-editing operations.
 *
 * Every function returns a brand-new Score (immutable updates) together with
 * the note that should stay selected afterwards. Centralizing these here
 * lets both the toolbar buttons and the keyboard shortcuts share one
 * implementation.
 */

import {
  Note,
  NoteRef,
  QUANT,
  Score,
  cloneScore,
  pitchToMidi,
  transposePitch,
  trackEndBeat,
} from "./scoreTypes";

export interface EditResult {
  score: Score;
  selection: NoteRef | null;
}

/** Keep track notes sorted by start beat (then pitch) after every edit. */
export function sortTrackNotes(notes: Note[]): void {
  notes.sort(
    (a, b) =>
      a.startBeat - b.startBeat ||
      (a.isRest ? -1 : pitchToMidi(a.pitch)) -
        (b.isRest ? -1 : pitchToMidi(b.pitch)),
  );
}

export function getNote(score: Score, ref: NoteRef | null): Note | null {
  if (!ref) return null;
  return score.tracks[ref.trackIndex]?.notes[ref.noteIndex] ?? null;
}

/** Insert a note and select it. */
export function addNote(
  score: Score,
  trackIndex: number,
  note: Note,
): EditResult {
  const next = cloneScore(score);
  const track = next.tracks[trackIndex];
  track.notes.push(note);
  sortTrackNotes(track.notes);
  return {
    score: next,
    selection: { trackIndex, noteIndex: track.notes.indexOf(note) },
  };
}

/** Append a rest at the end of a track (extends the score length). */
export function appendRest(
  score: Score,
  trackIndex: number,
  durationBeats: number,
): EditResult {
  const next = cloneScore(score);
  const track = next.tracks[trackIndex];
  track.notes.push({
    pitch: "",
    startBeat: trackEndBeat(track),
    durationBeats,
    velocity: 80,
    isRest: true,
  });
  sortTrackNotes(track.notes);
  return { score: next, selection: null };
}

export function deleteNote(score: Score, ref: NoteRef): EditResult {
  const next = cloneScore(score);
  next.tracks[ref.trackIndex]?.notes.splice(ref.noteIndex, 1);
  return { score: next, selection: null };
}

/** Apply partial changes to one note, keeping it selected after re-sorting. */
export function updateNote(
  score: Score,
  ref: NoteRef,
  changes: Partial<Note>,
): EditResult {
  const next = cloneScore(score);
  const track = next.tracks[ref.trackIndex];
  const note = track?.notes[ref.noteIndex];
  if (!note) return { score, selection: ref };
  Object.assign(note, changes);
  sortTrackNotes(track.notes);
  return {
    score: next,
    selection: { trackIndex: ref.trackIndex, noteIndex: track.notes.indexOf(note) },
  };
}

/** Shift a note by N semitones; no-op when out of MIDI range or a rest. */
export function transposeNote(
  score: Score,
  ref: NoteRef,
  semitones: number,
): EditResult {
  const note = getNote(score, ref);
  if (!note || note.isRest) return { score, selection: ref };
  try {
    return updateNote(score, ref, {
      pitch: transposePitch(note.pitch, semitones),
    });
  } catch {
    return { score, selection: ref };
  }
}

/**
 * Replace the accidental of the selected note while keeping its letter and
 * octave (MuseScore-style chromatic alteration: E4 + "#" -> E#4).
 */
export function setNoteAccidental(
  score: Score,
  ref: NoteRef,
  accidental: "" | "#" | "b",
): EditResult {
  const note = getNote(score, ref);
  if (!note || note.isRest) return { score, selection: ref };
  const match = /^([A-Ga-g])(?:[#b]{0,2})(-?\d+)$/.exec(note.pitch.trim());
  if (!match) return { score, selection: ref };
  const [, step, octave] = match;
  const pitch = `${step.toUpperCase()}${accidental}${octave}`;
  try {
    pitchToMidi(pitch); // validate range
  } catch {
    return { score, selection: ref };
  }
  return updateNote(score, ref, { pitch });
}

/**
 * Move the selection to the previous/next sounding note of the same track,
 * skipping rests. With no selection, picks the first note of the track.
 */
export function moveSelection(
  score: Score,
  ref: NoteRef | null,
  direction: -1 | 1,
  fallbackTrack: number,
): NoteRef | null {
  const trackIndex = ref ? ref.trackIndex : fallbackTrack;
  const notes = score.tracks[trackIndex]?.notes ?? [];
  const soundingIndexes = notes
    .map((note, index) => ({ note, index }))
    .filter(({ note }) => !note.isRest)
    .map(({ index }) => index);
  if (soundingIndexes.length === 0) return ref;

  if (!ref) {
    const index =
      direction === 1
        ? soundingIndexes[0]
        : soundingIndexes[soundingIndexes.length - 1];
    return { trackIndex, noteIndex: index };
  }

  const position = soundingIndexes.indexOf(ref.noteIndex);
  if (position === -1) return { trackIndex, noteIndex: soundingIndexes[0] };
  const nextPosition = Math.min(
    Math.max(position + direction, 0),
    soundingIndexes.length - 1,
  );
  return { trackIndex, noteIndex: soundingIndexes[nextPosition] };
}

/**
 * For letter-key note entry (A-G): choose the octave that puts the new note
 * closest to the previous note of the track, like MuseScore does.
 */
export function nearestPitch(
  step: string,
  accidental: string,
  score: Score,
  trackIndex: number,
  selected: NoteRef | null,
): string {
  const track = score.tracks[trackIndex];
  let referenceMidi = 60; // default around C4
  const selectedNote = selected ? getNote(score, selected) : null;
  const lastSounding = [...(track?.notes ?? [])]
    .reverse()
    .find((note) => !note.isRest);
  const reference =
    selectedNote && !selectedNote.isRest ? selectedNote : lastSounding;
  if (reference) {
    try {
      referenceMidi = pitchToMidi(reference.pitch);
    } catch {
      /* keep default */
    }
  }

  let best = `${step}${accidental}4`;
  let bestDistance = Infinity;
  for (let octave = 1; octave <= 7; octave += 1) {
    const candidate = `${step}${accidental}${octave}`;
    try {
      const distance = Math.abs(pitchToMidi(candidate) - referenceMidi);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = candidate;
      }
    } catch {
      /* out of range, skip */
    }
  }
  return best;
}

/** Snap any beat value onto the editing grid. */
export function snapToGrid(beat: number): number {
  return Math.max(0, Math.round(beat / QUANT) * QUANT);
}
