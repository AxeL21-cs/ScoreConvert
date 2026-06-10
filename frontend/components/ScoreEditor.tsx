"use client";

/**
 * Editing panel: score settings (title / tempo / key), an "add note or rest"
 * form, and operations on the currently selected note (transpose, duration,
 * nudge, delete).
 *
 * Every operation produces a brand-new Score object (immutable updates) and
 * hands it to the parent through onChangeScore together with the note that
 * should stay selected, so React state stays predictable.
 */

import { useState } from "react";

import {
  DURATION_OPTIONS,
  Note,
  NoteRef,
  QUANT,
  Score,
  cloneScore,
  pitchToMidi,
  trackEndBeat,
  transposePitch,
} from "@/lib/scoreTypes";

interface ScoreEditorProps {
  score: Score;
  selectedNote: NoteRef | null;
  onChangeScore: (score: Score, selection: NoteRef | null) => void;
}

const PITCH_STEPS = ["C", "D", "E", "F", "G", "A", "B"];
const ACCIDENTALS = [
  { value: "", label: "♮" },
  { value: "#", label: "♯" },
  { value: "b", label: "♭" },
];
const OCTAVES = [2, 3, 4, 5, 6];
const KEY_SIGNATURES = [
  "C", "G", "D", "A", "E", "B", "F#", "F", "Bb", "Eb", "Ab", "Db",
];

export default function ScoreEditor({
  score,
  selectedNote,
  onChangeScore,
}: ScoreEditorProps) {
  // "Add note" form state.
  const [step, setStep] = useState("C");
  const [accidental, setAccidental] = useState("");
  const [octave, setOctave] = useState(4);
  const [durationBeats, setDurationBeats] = useState(1);
  const [trackIndex, setTrackIndex] = useState(0);
  const [autoPosition, setAutoPosition] = useState(true);
  const [startBeat, setStartBeat] = useState(0);

  const activeTrackIndex = Math.min(trackIndex, score.tracks.length - 1);
  const current = getNote(score, selectedNote);

  // -------------------------------------------------------------------
  // Score-level operations
  // -------------------------------------------------------------------

  const setScoreField = (changes: Partial<Score>) => {
    onChangeScore({ ...cloneScore(score), ...changes }, selectedNote);
  };

  // -------------------------------------------------------------------
  // Add note / rest
  // -------------------------------------------------------------------

  const addEntry = (isRest: boolean) => {
    const next = cloneScore(score);
    const track = next.tracks[activeTrackIndex];
    const position = autoPosition
      ? trackEndBeat(track)
      : Math.max(0, roundToGrid(startBeat));
    const note: Note = {
      pitch: isRest ? "" : `${step}${accidental}${octave}`,
      startBeat: position,
      durationBeats,
      velocity: 80,
      isRest,
    };
    track.notes.push(note);
    sortNotes(track.notes);
    const noteIndex = track.notes.indexOf(note);
    onChangeScore(
      next,
      isRest ? selectedNote : { trackIndex: activeTrackIndex, noteIndex },
    );
  };

  // -------------------------------------------------------------------
  // Operations on the selected note
  // -------------------------------------------------------------------

  const updateSelected = (changes: Partial<Note>) => {
    if (!selectedNote) return;
    const next = cloneScore(score);
    const track = next.tracks[selectedNote.trackIndex];
    const note = track.notes[selectedNote.noteIndex];
    Object.assign(note, changes);
    sortNotes(track.notes);
    onChangeScore(next, {
      trackIndex: selectedNote.trackIndex,
      noteIndex: track.notes.indexOf(note),
    });
  };

  const transposeSelected = (semitones: number) => {
    if (!current || current.isRest) return;
    try {
      updateSelected({ pitch: transposePitch(current.pitch, semitones) });
    } catch {
      // Out of MIDI range - ignore the transpose.
    }
  };

  const nudgeSelected = (beats: number) => {
    if (!current) return;
    updateSelected({
      startBeat: Math.max(0, roundToGrid(current.startBeat + beats)),
    });
  };

  const deleteSelected = () => {
    if (!selectedNote) return;
    const next = cloneScore(score);
    next.tracks[selectedNote.trackIndex].notes.splice(selectedNote.noteIndex, 1);
    onChangeScore(next, null);
  };

  // -------------------------------------------------------------------
  // Rendering
  // -------------------------------------------------------------------

  return (
    <div className="editor-grid">
      <section className="panel">
        <h3>Score settings</h3>
        <label className="field">
          Title
          <input
            type="text"
            value={score.title}
            onChange={(event) => setScoreField({ title: event.target.value })}
          />
        </label>
        <label className="field">
          Tempo (BPM)
          <input
            type="number"
            min={30}
            max={300}
            value={score.tempo}
            onChange={(event) => {
              const tempo = Number(event.target.value);
              if (tempo >= 30 && tempo <= 300) setScoreField({ tempo });
            }}
          />
        </label>
        <label className="field">
          Key signature
          <select
            value={score.keySignature}
            onChange={(event) =>
              setScoreField({ keySignature: event.target.value })
            }
          >
            {KEY_SIGNATURES.map((key) => (
              <option key={key} value={key}>
                {key} major
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Time signature
          <select value={score.timeSignature} disabled>
            <option value={score.timeSignature}>{score.timeSignature}</option>
          </select>
          <span className="field-hint">The MVP supports 4/4 only.</span>
        </label>
      </section>

      <section className="panel">
        <h3>Add note or rest</h3>
        {score.tracks.length > 1 && (
          <label className="field">
            Track
            <select
              value={activeTrackIndex}
              onChange={(event) => setTrackIndex(Number(event.target.value))}
            >
              {score.tracks.map((track, index) => (
                <option key={index} value={index}>
                  {track.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="field-row">
          <label className="field">
            Pitch
            <select value={step} onChange={(e) => setStep(e.target.value)}>
              {PITCH_STEPS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Accidental
            <select
              value={accidental}
              onChange={(e) => setAccidental(e.target.value)}
            >
              {ACCIDENTALS.map((a) => (
                <option key={a.value} value={a.value}>
                  {a.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Octave
            <select
              value={octave}
              onChange={(e) => setOctave(Number(e.target.value))}
            >
              {OCTAVES.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="field">
          Duration
          <select
            value={durationBeats}
            onChange={(e) => setDurationBeats(Number(e.target.value))}
          >
            {DURATION_OPTIONS.map((option) => (
              <option key={option.beats} value={option.beats}>
                {option.label} ({option.beats} beats)
              </option>
            ))}
          </select>
        </label>
        <label className="field field-inline">
          <input
            type="checkbox"
            checked={autoPosition}
            onChange={(e) => setAutoPosition(e.target.checked)}
          />
          Append at the end of the track
        </label>
        {!autoPosition && (
          <label className="field">
            Start beat
            <input
              type="number"
              min={0}
              step={QUANT}
              value={startBeat}
              onChange={(e) => setStartBeat(Number(e.target.value))}
            />
          </label>
        )}
        <div className="button-row">
          <button className="btn btn-primary" onClick={() => addEntry(false)}>
            Add note
          </button>
          <button className="btn" onClick={() => addEntry(true)}>
            Add rest
          </button>
        </div>
      </section>

      <section className="panel">
        <h3>Selected note</h3>
        {!current ? (
          <p className="muted">
            Click a note in the sheet music above to edit it.
          </p>
        ) : (
          <>
            <p className="selected-summary">
              <strong>{current.isRest ? "Rest" : current.pitch}</strong>
              {" · "}beat {current.startBeat}
              {" · "}{current.durationBeats} beat
              {current.durationBeats === 1 ? "" : "s"}
            </p>
            {!current.isRest && (
              <div className="button-row">
                <button className="btn" onClick={() => transposeSelected(1)}>
                  ♯ Semitone up
                </button>
                <button className="btn" onClick={() => transposeSelected(-1)}>
                  ♭ Semitone down
                </button>
                <button className="btn" onClick={() => transposeSelected(12)}>
                  Octave up
                </button>
                <button className="btn" onClick={() => transposeSelected(-12)}>
                  Octave down
                </button>
              </div>
            )}
            <label className="field">
              Duration
              <select
                value={current.durationBeats}
                onChange={(e) =>
                  updateSelected({ durationBeats: Number(e.target.value) })
                }
              >
                {!DURATION_OPTIONS.some(
                  (o) => o.beats === current.durationBeats,
                ) && (
                  <option value={current.durationBeats}>
                    Custom ({current.durationBeats} beats)
                  </option>
                )}
                {DURATION_OPTIONS.map((option) => (
                  <option key={option.beats} value={option.beats}>
                    {option.label} ({option.beats} beats)
                  </option>
                ))}
              </select>
            </label>
            <div className="button-row">
              <button className="btn" onClick={() => nudgeSelected(-QUANT)}>
                ← Earlier
              </button>
              <button className="btn" onClick={() => nudgeSelected(QUANT)}>
                Later →
              </button>
              <button className="btn btn-danger" onClick={deleteSelected}>
                Delete note
              </button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

function getNote(score: Score, ref: NoteRef | null): Note | null {
  if (!ref) return null;
  return score.tracks[ref.trackIndex]?.notes[ref.noteIndex] ?? null;
}

function roundToGrid(beat: number): number {
  return Math.round(beat / QUANT) * QUANT;
}

/** Keep track notes sorted by start beat (then pitch) after every edit. */
function sortNotes(notes: Note[]): void {
  notes.sort(
    (a, b) =>
      a.startBeat - b.startBeat ||
      (a.isRest ? -1 : pitchToMidi(a.pitch)) -
        (b.isRest ? -1 : pitchToMidi(b.pitch)),
  );
}
