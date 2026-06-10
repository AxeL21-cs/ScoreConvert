"use client";

/**
 * The editing toolbar, modeled after MuseScore / Flat.io:
 *
 * - A note-input toggle (pencil): when active, clicking on the staff places
 *   notes with the currently selected duration.
 * - A duration palette (whole … sixteenth + dot). Like MuseScore, the
 *   palette has a dual role: with a note selected it CHANGES that note's
 *   duration; otherwise it sets the duration used for new input.
 * - Accidental buttons (♭ ♮ ♯): same dual role - alter the selected note,
 *   or arm the accidental for the next entered note.
 * - Transpose, rest, delete, key signature and track selection.
 *
 * All real score mutations live in lib/scoreEdit.ts and are invoked by the
 * parent page (so keyboard shortcuts share the exact same code paths).
 */

import NoteIcon, { DotIcon, RestIcon } from "./NoteIcon";
import { NoteRef, Score } from "@/lib/scoreTypes";

export type Accidental = "" | "#" | "b";

interface ScoreEditorProps {
  score: Score;
  selectedNote: NoteRef | null;
  inputMode: boolean;
  /** Base duration in beats (no dot applied): 4 | 2 | 1 | 0.5 | 0.25 */
  inputBaseDuration: number;
  inputDotted: boolean;
  inputAccidental: Accidental;
  activeTrack: number;
  onToggleInputMode: () => void;
  onSelectDuration: (baseBeats: number) => void;
  onToggleDot: () => void;
  onSelectAccidental: (accidental: Accidental) => void;
  onAddRest: () => void;
  onTranspose: (semitones: number) => void;
  onDelete: () => void;
  onChangeKeySignature: (key: string) => void;
  onChangeActiveTrack: (trackIndex: number) => void;
  onShowHelp: () => void;
}

const DURATION_PALETTE: { beats: number; label: string; shortcut: string }[] = [
  { beats: 4, label: "Whole note", shortcut: "7" },
  { beats: 2, label: "Half note", shortcut: "6" },
  { beats: 1, label: "Quarter note", shortcut: "5" },
  { beats: 0.5, label: "Eighth note", shortcut: "4" },
  { beats: 0.25, label: "Sixteenth note", shortcut: "3" },
];

const KEY_SIGNATURES = [
  "C", "G", "D", "A", "E", "B", "F#", "F", "Bb", "Eb", "Ab", "Db",
];

export default function ScoreEditor({
  score,
  selectedNote,
  inputMode,
  inputBaseDuration,
  inputDotted,
  inputAccidental,
  activeTrack,
  onToggleInputMode,
  onSelectDuration,
  onToggleDot,
  onSelectAccidental,
  onAddRest,
  onTranspose,
  onDelete,
  onChangeKeySignature,
  onChangeActiveTrack,
  onShowHelp,
}: ScoreEditorProps) {
  const hasSelection = selectedNote !== null;

  return (
    <div className="edit-toolbar" role="toolbar" aria-label="Note editing tools">
      <button
        className={`tool-btn ${inputMode ? "tool-btn-active" : ""}`}
        onClick={onToggleInputMode}
        aria-label="Toggle note input mode"
        aria-pressed={inputMode}
        title="Note input mode (N) - click on the staff to place notes"
      >
        <svg width="17" height="17" viewBox="0 0 16 16" aria-hidden="true">
          <path
            d="M11.1 1.6 a1.6 1.6 0 0 1 2.3 0 l1 1 a1.6 1.6 0 0 1 0 2.3 L5.6 13.7 L2 14.5 a0.4 0.4 0 0 1-.5-.5 L2.3 10.4 Z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      <span className="tool-divider" />

      <div className="tool-group" aria-label="Note duration">
        {DURATION_PALETTE.map(({ beats, label, shortcut }) => (
          <button
            key={beats}
            className={`tool-btn ${inputBaseDuration === beats ? "tool-btn-active" : ""}`}
            onClick={() => onSelectDuration(beats)}
            aria-label={label}
            title={`${label} (${shortcut})${hasSelection ? " - applies to selection" : ""}`}
          >
            <NoteIcon beats={beats} />
          </button>
        ))}
        <button
          className={`tool-btn ${inputDotted ? "tool-btn-active" : ""}`}
          onClick={onToggleDot}
          disabled={inputBaseDuration === 0.25 && !inputDotted}
          aria-label="Dotted note"
          aria-pressed={inputDotted}
          title={`Dotted note (.)${hasSelection ? " - applies to selection" : ""}`}
        >
          <DotIcon />
        </button>
      </div>

      <span className="tool-divider" />

      <div className="tool-group" aria-label="Accidentals">
        {([
          ["b", "♭", "Flat"],
          ["", "♮", "Natural"],
          ["#", "♯", "Sharp"],
        ] as [Accidental, string, string][]).map(([value, glyph, name]) => (
          <button
            key={name}
            className={`tool-btn tool-btn-glyph ${
              value !== "" && inputAccidental === value ? "tool-btn-active" : ""
            }`}
            onClick={() => onSelectAccidental(value)}
            aria-label={name}
            title={`${name}${hasSelection ? " - applies to selection" : " - applies to next note"}`}
          >
            {glyph}
          </button>
        ))}
      </div>

      <span className="tool-divider" />

      <div className="tool-group" aria-label="Edit selection">
        <button
          className="tool-btn"
          onClick={onAddRest}
          aria-label="Add rest"
          title="Append rest (0)"
        >
          <RestIcon />
        </button>
        <button
          className="tool-btn tool-btn-glyph"
          onClick={() => onTranspose(1)}
          disabled={!hasSelection}
          aria-label="Transpose up"
          title="Semitone up (↑) · Octave up (Ctrl+↑)"
        >
          ↑
        </button>
        <button
          className="tool-btn tool-btn-glyph"
          onClick={() => onTranspose(-1)}
          disabled={!hasSelection}
          aria-label="Transpose down"
          title="Semitone down (↓) · Octave down (Ctrl+↓)"
        >
          ↓
        </button>
        <button
          className="tool-btn tool-btn-danger"
          onClick={onDelete}
          disabled={!hasSelection}
          aria-label="Delete note"
          title="Delete selected note (Del)"
        >
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
            <path
              d="M3 4.5 h10 M6.5 4.5 V3 a1 1 0 0 1 1-1 h1 a1 1 0 0 1 1 1 v1.5 M4.5 4.5 l.7 9 a1 1 0 0 0 1 .9 h3.6 a1 1 0 0 0 1-.9 l.7-9"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.3"
              strokeLinecap="round"
            />
          </svg>
        </button>
      </div>

      <span className="tool-divider" />

      <div className="tool-group tool-group-selects">
        <label className="tool-select" title="Key signature">
          <span>Key</span>
          <select
            value={score.keySignature}
            onChange={(event) => onChangeKeySignature(event.target.value)}
          >
            {KEY_SIGNATURES.map((key) => (
              <option key={key} value={key}>
                {key}
              </option>
            ))}
          </select>
        </label>
        <span className="tool-readonly" title="The MVP supports 4/4 only">
          {score.timeSignature}
        </span>
        {score.tracks.length > 1 && (
          <label className="tool-select" title="Active track for note input">
            <span>Track</span>
            <select
              value={activeTrack}
              onChange={(event) => onChangeActiveTrack(Number(event.target.value))}
            >
              {score.tracks.map((track, index) => (
                <option key={index} value={index}>
                  {track.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      <span className="tool-spacer" />

      <button
        className="tool-btn tool-btn-glyph"
        onClick={onShowHelp}
        aria-label="Keyboard shortcuts"
        title="Keyboard shortcuts (?)"
      >
        ?
      </button>
    </div>
  );
}
