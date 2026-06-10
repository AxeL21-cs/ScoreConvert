/**
 * Layout engine: converts a track's flat note list into engraving-ready
 * measures. Shared by ScoreViewer (VexFlow rendering) and scoreToMusicXml.
 *
 * Steps:
 *  1. Group notes that start on the same beat into chords.
 *  2. Clip overlapping notes so the stream becomes a simple sequence.
 *  3. Fill the gaps between notes with rests.
 *  4. Split anything crossing a barline and tie the fragments together.
 *  5. Decompose odd lengths (e.g. 2.5 beats) into standard note values.
 */

import {
  DURATION_OPTIONS,
  QUANT,
  Score,
  Track,
  beatsPerMeasure,
  pitchToMidi,
  quantizeBeat,
  scoreEndBeat,
} from "./scoreTypes";

/** One rendered rest / note / chord fragment inside a measure. */
export interface MeasureElement {
  /** Pitches sounding together; empty array means this is a rest. */
  pitches: string[];
  /** Fragment start, in beats from the start of the score. */
  startBeat: number;
  /** Fragment length in beats (always a standard value, e.g. 1.5). */
  beats: number;
  /** VexFlow duration code without rest suffix: "w" | "h" | "q" | "8" | "16". */
  vexflowDuration: string;
  dotted: boolean;
  isRest: boolean;
  /** True when this fragment is tied to the next / previous fragment. */
  tieToNext: boolean;
  tieFromPrevious: boolean;
  /** Indexes into track.notes of the source notes (for click-to-select). */
  noteIndexes: number[];
}

export interface Measure {
  elements: MeasureElement[];
}

interface RawElement {
  pitches: string[];
  startBeat: number;
  durationBeats: number;
  noteIndexes: number[];
}

/** Lay out every track of a score, padded to a common measure count. */
export function layoutScore(score: Score): Measure[][] {
  const measureBeats = beatsPerMeasure(score.timeSignature);
  const endBeat = scoreEndBeat(score);
  const measureCount = Math.max(1, Math.ceil((endBeat - 1e-6) / measureBeats));
  return score.tracks.map((track) =>
    layoutTrack(track, measureBeats, measureCount),
  );
}

export function layoutTrack(
  track: Track,
  measureBeats: number,
  measureCount: number,
): Measure[] {
  const totalBeats = measureBeats * measureCount;
  const raw = buildRawSequence(track, totalBeats);
  return splitIntoMeasures(raw, measureBeats, measureCount);
}

/** Steps 1-3: chords, overlap clipping, rest filling. */
function buildRawSequence(track: Track, totalBeats: number): RawElement[] {
  const sounding = track.notes
    .map((note, index) => ({ note, index }))
    .filter(({ note }) => !note.isRest)
    .sort(
      (a, b) =>
        a.note.startBeat - b.note.startBeat ||
        pitchToMidi(a.note.pitch) - pitchToMidi(b.note.pitch),
    );

  const groups: RawElement[] = [];
  for (const { note, index } of sounding) {
    const start = quantizeBeat(note.startBeat);
    const duration = Math.max(quantizeBeat(note.durationBeats), QUANT);
    const last = groups[groups.length - 1];
    if (last && last.startBeat === start) {
      // Chord: same start beat; chord length = shortest member.
      last.pitches.push(note.pitch);
      last.noteIndexes.push(index);
      last.durationBeats = Math.min(last.durationBeats, duration);
    } else {
      groups.push({
        pitches: [note.pitch],
        startBeat: start,
        durationBeats: duration,
        noteIndexes: [index],
      });
    }
  }

  // Clip overlaps so each element ends before the next starts.
  for (let i = 0; i < groups.length - 1; i += 1) {
    const current = groups[i];
    const next = groups[i + 1];
    if (current.startBeat + current.durationBeats > next.startBeat) {
      current.durationBeats = Math.max(next.startBeat - current.startBeat, QUANT);
    }
  }

  // Fill gaps (and the trailing space) with rests.
  const sequence: RawElement[] = [];
  let cursor = 0;
  for (const group of groups) {
    if (group.startBeat > cursor + 1e-6) {
      sequence.push({
        pitches: [],
        startBeat: cursor,
        durationBeats: group.startBeat - cursor,
        noteIndexes: [],
      });
    }
    sequence.push(group);
    cursor = group.startBeat + group.durationBeats;
  }
  if (cursor < totalBeats - 1e-6) {
    sequence.push({
      pitches: [],
      startBeat: cursor,
      durationBeats: totalBeats - cursor,
      noteIndexes: [],
    });
  }
  return sequence;
}

/** Steps 4-5: barline splitting, tie bookkeeping, duration decomposition. */
function splitIntoMeasures(
  sequence: RawElement[],
  measureBeats: number,
  measureCount: number,
): Measure[] {
  const measures: Measure[] = Array.from({ length: measureCount }, () => ({
    elements: [],
  }));

  for (const element of sequence) {
    const end = element.startBeat + element.durationBeats;
    let cursor = element.startBeat;
    let isFirstFragment = true;

    while (cursor < end - 1e-6) {
      const measureIndex = Math.min(
        Math.floor(cursor / measureBeats + 1e-6),
        measureCount - 1,
      );
      const measureEnd = (measureIndex + 1) * measureBeats;
      const fragmentEnd = Math.min(end, measureEnd);
      const fragmentBeats = fragmentEnd - cursor;
      const isLastFragment = fragmentEnd >= end - 1e-6;
      const isRest = element.pitches.length === 0;

      const parts = decompose(fragmentBeats);
      parts.forEach((part, partIndex) => {
        const isFirstPart = isFirstFragment && partIndex === 0;
        const isLastPart = isLastFragment && partIndex === parts.length - 1;
        measures[measureIndex].elements.push({
          pitches: element.pitches,
          startBeat: cursor,
          beats: part.beats,
          vexflowDuration: part.vexflow,
          dotted: part.dotted,
          isRest,
          tieToNext: !isRest && !isLastPart,
          tieFromPrevious: !isRest && !isFirstPart,
          noteIndexes: element.noteIndexes,
        });
        cursor += part.beats;
      });

      isFirstFragment = false;
    }
  }
  return measures;
}

/** Break an arbitrary length into standard note values, longest first. */
function decompose(
  beats: number,
): { beats: number; vexflow: string; dotted: boolean }[] {
  const parts: { beats: number; vexflow: string; dotted: boolean }[] = [];
  let remaining = quantizeBeat(beats);
  while (remaining > 1e-6) {
    const option = DURATION_OPTIONS.find((opt) => opt.beats <= remaining + 1e-6);
    if (!option) break; // remainder smaller than a sixteenth - drop it
    parts.push({ beats: option.beats, vexflow: option.vexflow, dotted: option.dotted });
    remaining = quantizeBeat(remaining - option.beats);
  }
  if (parts.length === 0) {
    parts.push({ beats: QUANT, vexflow: "16", dotted: false });
  }
  return parts;
}

/** Heuristic: use a bass clef when the track's average pitch is low. */
export function pickClef(track: Track): "treble" | "bass" {
  const midis = track.notes
    .filter((note) => !note.isRest)
    .map((note) => pitchToMidi(note.pitch));
  if (midis.length === 0) return "treble";
  const mean = midis.reduce((sum, value) => sum + value, 0) / midis.length;
  return mean < 57 ? "bass" : "treble"; // below A3 on average
}
