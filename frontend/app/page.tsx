"use client";

/**
 * Main editor page, laid out like Flat.io / MuseScore:
 *
 *  ┌──────────────────────────────────────────────┐
 *  │ App bar: title, file actions, import/export  │
 *  │ Toolbar: playback + note palette + tools     │
 *  ├──────────────────────────────────────────────┤
 *  │ Scrollable area with the white score "sheet" │
 *  ├──────────────────────────────────────────────┤
 *  │ Status bar: selection info + hints           │
 *  └──────────────────────────────────────────────┘
 *
 * This component owns all editor state (score, selection, input settings)
 * and the keyboard shortcuts; the actual score mutations live in
 * lib/scoreEdit.ts so toolbar buttons and shortcuts share one code path.
 */

import {
  ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import MidiUploader from "@/components/MidiUploader";
import PlaybackControls, {
  PlaybackHandle,
} from "@/components/PlaybackControls";
import ScoreEditor, { Accidental } from "@/components/ScoreEditor";
import ScoreViewer from "@/components/ScoreViewer";
import {
  downloadBlob,
  exportScoreAsMidi,
  exportScoreAsMusicXml,
  safeFilename,
} from "@/lib/apiClient";
import {
  SavedScoreInfo,
  deleteScoreLocally,
  listSavedScores,
  loadScoreLocally,
  saveScoreLocally,
} from "@/lib/localStore";
import { createSampleScore } from "@/lib/sampleScore";
import {
  EditResult,
  addNote,
  appendRest,
  deleteNote,
  getNote,
  moveSelection,
  nearestPitch,
  setNoteAccidental,
  transposeNote,
  updateNote,
} from "@/lib/scoreEdit";
import { scoreToMusicXml } from "@/lib/scoreToMusicXml";
import {
  DURATION_OPTIONS,
  NoteRef,
  Score,
  createEmptyScore,
  trackEndBeat,
} from "@/lib/scoreTypes";

interface Notice {
  kind: "info" | "error";
  text: string;
}

const DURATION_SHORTCUTS: Record<string, number> = {
  "3": 0.25,
  "4": 0.5,
  "5": 1,
  "6": 2,
  "7": 4,
};

export default function Home() {
  const [score, setScore] = useState<Score>(createSampleScore);
  const [selectedNote, setSelectedNote] = useState<NoteRef | null>(null);
  const [playingNotes, setPlayingNotes] = useState<NoteRef[]>([]);

  // Note-input settings (the toolbar palette).
  const [inputMode, setInputMode] = useState(false);
  const [inputBaseDuration, setInputBaseDuration] = useState(1);
  const [inputDotted, setInputDotted] = useState(false);
  const [inputAccidental, setInputAccidental] = useState<Accidental>("");
  const [activeTrack, setActiveTrack] = useState(0);

  const [savedScores, setSavedScores] = useState<SavedScoreInfo[]>([]);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [showHelp, setShowHelp] = useState(false);
  const [openMenu, setOpenMenu] = useState<"open" | "export" | null>(null);

  const playbackRef = useRef<PlaybackHandle>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const effectiveDuration = inputDotted
    ? inputBaseDuration * 1.5
    : inputBaseDuration;

  useEffect(() => {
    setSavedScores(listSavedScores());
  }, []);

  const showNotice = useCallback((kind: Notice["kind"], text: string) => {
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    setNotice({ kind, text });
    noticeTimer.current = setTimeout(() => setNotice(null), 5000);
  }, []);

  const applyEdit = useCallback((result: EditResult) => {
    setScore(result.score);
    setSelectedNote(result.selection);
  }, []);

  const replaceScore = useCallback((next: Score) => {
    setScore(next);
    setSelectedNote(null);
    setActiveTrack(0);
  }, []);

  // -------------------------------------------------------------------
  // Toolbar operations (shared with keyboard shortcuts)
  // -------------------------------------------------------------------

  const handleSelectDuration = useCallback(
    (baseBeats: number) => {
      setInputBaseDuration(baseBeats);
      const dotted = baseBeats === 0.25 ? false : inputDotted;
      if (baseBeats === 0.25) setInputDotted(false);
      if (selectedNote) {
        applyEdit(
          updateNote(score, selectedNote, {
            durationBeats: dotted ? baseBeats * 1.5 : baseBeats,
          }),
        );
      }
    },
    [applyEdit, inputDotted, score, selectedNote],
  );

  const handleToggleDot = useCallback(() => {
    const next = !inputDotted;
    if (next && inputBaseDuration === 0.25) return; // dotted 16th not on grid
    setInputDotted(next);
    const note = getNote(score, selectedNote);
    if (selectedNote && note && !note.isRest) {
      const isDotted = [6, 3, 1.5, 0.75].includes(note.durationBeats);
      const base = isDotted ? note.durationBeats / 1.5 : note.durationBeats;
      if (next && base === 0.25) return;
      applyEdit(
        updateNote(score, selectedNote, {
          durationBeats: next ? base * 1.5 : base,
        }),
      );
    }
  }, [applyEdit, inputBaseDuration, inputDotted, score, selectedNote]);

  const handleSelectAccidental = useCallback(
    (accidental: Accidental) => {
      if (selectedNote) {
        applyEdit(setNoteAccidental(score, selectedNote, accidental));
      } else {
        setInputAccidental((previous) =>
          previous === accidental ? "" : accidental,
        );
      }
    },
    [applyEdit, score, selectedNote],
  );

  const handleAddRest = useCallback(() => {
    const trackIndex = selectedNote?.trackIndex ?? activeTrack;
    const result = appendRest(score, trackIndex, effectiveDuration);
    setScore(result.score); // keep the current selection
  }, [activeTrack, effectiveDuration, score, selectedNote]);

  const handleTranspose = useCallback(
    (semitones: number) => {
      if (selectedNote) applyEdit(transposeNote(score, selectedNote, semitones));
    },
    [applyEdit, score, selectedNote],
  );

  const handleDelete = useCallback(() => {
    if (selectedNote) applyEdit(deleteNote(score, selectedNote));
  }, [applyEdit, score, selectedNote]);

  /** Place a note from a staff click (note-input mode). */
  const handleAddNoteAt = useCallback(
    (trackIndex: number, startBeat: number, pitch: string) => {
      applyEdit(
        addNote(score, trackIndex, {
          pitch,
          startBeat,
          durationBeats: effectiveDuration,
          velocity: 80,
          isRest: false,
        }),
      );
      setActiveTrack(trackIndex);
    },
    [applyEdit, effectiveDuration, score],
  );

  /** Append a note from a letter key (A-G), MuseScore style. */
  const handleAddLetter = useCallback(
    (letter: string) => {
      const trackIndex = selectedNote?.trackIndex ?? activeTrack;
      const pitch = nearestPitch(
        letter,
        inputAccidental,
        score,
        trackIndex,
        selectedNote,
      );
      applyEdit(
        addNote(score, trackIndex, {
          pitch,
          startBeat: trackEndBeat(score.tracks[trackIndex]),
          durationBeats: effectiveDuration,
          velocity: 80,
          isRest: false,
        }),
      );
    },
    [activeTrack, applyEdit, effectiveDuration, inputAccidental, score, selectedNote],
  );

  // -------------------------------------------------------------------
  // File operations
  // -------------------------------------------------------------------

  const handleImported = useCallback(
    (imported: Score) => {
      replaceScore(imported);
      const noteCount = imported.tracks.reduce(
        (sum, track) => sum + track.notes.length,
        0,
      );
      showNotice(
        "info",
        `Imported "${imported.title}" - ${imported.tracks.length} track(s), ${noteCount} note(s).`,
      );
    },
    [replaceScore, showNotice],
  );

  const handleSave = useCallback(() => {
    saveScoreLocally(score.title, score);
    setSavedScores(listSavedScores());
    showNotice("info", `Saved "${score.title}" to this browser.`);
  }, [score, showNotice]);

  const handleLoad = useCallback(
    (name: string) => {
      const loaded = loadScoreLocally(name);
      if (loaded) {
        replaceScore(loaded);
        showNotice("info", `Loaded "${name}".`);
      }
      setOpenMenu(null);
    },
    [replaceScore, showNotice],
  );

  const handleDeleteSaved = useCallback(
    (name: string) => {
      deleteScoreLocally(name);
      setSavedScores(listSavedScores());
    },
    [],
  );

  const handleExportMidi = useCallback(async () => {
    setOpenMenu(null);
    try {
      const blob = await exportScoreAsMidi(score);
      downloadBlob(blob, safeFilename(score.title, "mid"));
    } catch (err) {
      showNotice(
        "error",
        err instanceof Error && err.message
          ? `MIDI export failed: ${err.message}`
          : "MIDI export failed. Is the backend running on port 8000?",
      );
    }
  }, [score, showNotice]);

  const handleExportMusicXml = useCallback(async () => {
    setOpenMenu(null);
    try {
      // Prefer the backend exporter, but fall back to the client-side
      // generator (lib/scoreToMusicXml.ts) when the backend is offline.
      const blob = await exportScoreAsMusicXml(score);
      downloadBlob(blob, safeFilename(score.title, "musicxml"));
    } catch {
      const xml = scoreToMusicXml(score);
      downloadBlob(
        new Blob([xml], { type: "application/vnd.recordare.musicxml+xml" }),
        safeFilename(score.title, "musicxml"),
      );
      showNotice(
        "info",
        "Backend unreachable - exported MusicXML using the in-browser generator.",
      );
    }
  }, [score, showNotice]);

  // -------------------------------------------------------------------
  // Keyboard shortcuts (MuseScore-inspired)
  // -------------------------------------------------------------------

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (
        target.tagName === "INPUT" ||
        target.tagName === "SELECT" ||
        target.tagName === "TEXTAREA" ||
        target.isContentEditable
      ) {
        return;
      }

      const key = event.key;

      if (key === " ") {
        event.preventDefault();
        playbackRef.current?.toggle();
      } else if (key === "n" || key === "N") {
        setInputMode((mode) => !mode);
      } else if (key === "Escape") {
        if (showHelp) setShowHelp(false);
        else if (openMenu) setOpenMenu(null);
        else if (inputMode) setInputMode(false);
        else setSelectedNote(null);
      } else if (key === "?") {
        setShowHelp((visible) => !visible);
      } else if (key === ".") {
        handleToggleDot();
      } else if (key === "0") {
        handleAddRest();
      } else if (key in DURATION_SHORTCUTS) {
        handleSelectDuration(DURATION_SHORTCUTS[key]);
      } else if (/^[a-gA-G]$/.test(key) && !event.ctrlKey && !event.metaKey) {
        handleAddLetter(key.toUpperCase());
      } else if (key === "ArrowUp") {
        event.preventDefault();
        handleTranspose(event.ctrlKey || event.metaKey ? 12 : 1);
      } else if (key === "ArrowDown") {
        event.preventDefault();
        handleTranspose(event.ctrlKey || event.metaKey ? -12 : -1);
      } else if (key === "ArrowLeft" || key === "ArrowRight") {
        event.preventDefault();
        setSelectedNote(
          moveSelection(
            score,
            selectedNote,
            key === "ArrowRight" ? 1 : -1,
            activeTrack,
          ),
        );
      } else if (key === "Delete" || key === "Backspace") {
        event.preventDefault();
        handleDelete();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeTrack,
    handleAddLetter,
    handleAddRest,
    handleDelete,
    handleSelectDuration,
    handleToggleDot,
    handleTranspose,
    inputMode,
    openMenu,
    score,
    selectedNote,
    showHelp,
  ]);

  // -------------------------------------------------------------------

  const selected = getNote(score, selectedNote);
  const beatsInMeasure = 4; // 4/4 in the MVP

  return (
    <div className="app">
      <header className="appbar">
        <div className="appbar-left">
          <span className="appbar-logo" aria-hidden="true">
            ♪
          </span>
          <div className="appbar-titles">
            <input
              className="title-input"
              value={score.title}
              onChange={(event) =>
                setScore({ ...score, title: event.target.value })
              }
              aria-label="Score title"
              spellCheck={false}
            />
            <span className="appbar-subtitle">AI Music Sheet Editor</span>
          </div>
        </div>
        <div className="appbar-actions">
          <button
            className="appbar-btn"
            onClick={() => replaceScore(createEmptyScore())}
            title="Start an empty score"
          >
            New
          </button>
          <button
            className="appbar-btn"
            onClick={() => replaceScore(createSampleScore())}
            title="Load the built-in sample"
          >
            Sample
          </button>
          <Menu
            label="Open"
            open={openMenu === "open"}
            onToggle={() =>
              setOpenMenu(openMenu === "open" ? null : "open")
            }
            onClose={() => setOpenMenu(null)}
          >
            {savedScores.length === 0 ? (
              <div className="menu-empty">No saved scores yet</div>
            ) : (
              savedScores.map(({ name, savedAt }) => (
                <div key={name} className="menu-item-row">
                  <button className="menu-item" onClick={() => handleLoad(name)}>
                    <span className="menu-item-name">{name}</span>
                    <span className="menu-item-date">
                      {new Date(savedAt).toLocaleDateString()}
                    </span>
                  </button>
                  <button
                    className="menu-item-delete"
                    onClick={() => handleDeleteSaved(name)}
                    aria-label={`Delete saved score ${name}`}
                    title="Delete this saved score"
                  >
                    ×
                  </button>
                </div>
              ))
            )}
          </Menu>
          <button className="appbar-btn" onClick={handleSave} title="Save to this browser">
            Save
          </button>
          <span className="appbar-divider" />
          <MidiUploader
            onScoreImported={handleImported}
            onError={(message) => showNotice("error", message)}
          />
          <Menu
            label="Export"
            open={openMenu === "export"}
            onToggle={() =>
              setOpenMenu(openMenu === "export" ? null : "export")
            }
            onClose={() => setOpenMenu(null)}
          >
            <button className="menu-item" onClick={() => void handleExportMidi()}>
              MIDI (.mid)
            </button>
            <button
              className="menu-item"
              onClick={() => void handleExportMusicXml()}
            >
              MusicXML (.musicxml)
            </button>
          </Menu>
        </div>
      </header>

      <div className="toolbar-row">
        <PlaybackControls
          ref={playbackRef}
          score={score}
          onPlayingNotesChange={setPlayingNotes}
          onChangeTempo={(tempo) => setScore({ ...score, tempo })}
        />
        <span className="tool-divider" />
        <ScoreEditor
          score={score}
          selectedNote={selectedNote}
          inputMode={inputMode}
          inputBaseDuration={inputBaseDuration}
          inputDotted={inputDotted}
          inputAccidental={inputAccidental}
          activeTrack={activeTrack}
          onToggleInputMode={() => setInputMode((mode) => !mode)}
          onSelectDuration={handleSelectDuration}
          onToggleDot={handleToggleDot}
          onSelectAccidental={handleSelectAccidental}
          onAddRest={handleAddRest}
          onTranspose={handleTranspose}
          onDelete={handleDelete}
          onChangeKeySignature={(keySignature) =>
            setScore({ ...score, keySignature })
          }
          onChangeActiveTrack={setActiveTrack}
          onShowHelp={() => setShowHelp(true)}
        />
      </div>

      <main className="score-scroll">
        <div className="sheet">
          <h1 className="sheet-title">{score.title || "Untitled Score"}</h1>
          <div className="sheet-meta">
            <span className="sheet-tempo">♩ = {score.tempo}</span>
            <span className="sheet-key">
              {score.keySignature} major · {score.timeSignature}
            </span>
          </div>
          <ScoreViewer
            score={score}
            selectedNote={selectedNote}
            playingNotes={playingNotes}
            inputMode={inputMode}
            inputAccidental={inputAccidental}
            onSelectNote={setSelectedNote}
            onAddNoteAt={handleAddNoteAt}
          />
        </div>
      </main>

      {notice && (
        <div className={`toast toast-${notice.kind}`} role="status">
          {notice.text}
        </div>
      )}

      <footer className="statusbar">
        <div className="statusbar-left">
          {inputMode && (
            <span className="status-badge">
              Note input · click on the staff to place notes (Esc to exit)
            </span>
          )}
          {selected ? (
            <span className="status-selection">
              {selected.isRest ? "Rest" : selected.pitch}
              {" · "}
              {durationLabel(selected.durationBeats)}
              {" · Measure "}
              {Math.floor(selected.startBeat / beatsInMeasure) + 1}
              {", beat "}
              {(selected.startBeat % beatsInMeasure) + 1}
            </span>
          ) : (
            !inputMode && (
              <span className="status-hint">
                Click a note to select it · N for note input · A-G to add notes
              </span>
            )
          )}
        </div>
        <div className="statusbar-right">
          <span className="status-hint">
            Space: play · ↑↓: pitch · ←→: navigate · ?: shortcuts
          </span>
        </div>
      </footer>

      {showHelp && <HelpModal onClose={() => setShowHelp(false)} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Small presentational helpers
// ---------------------------------------------------------------------------

function durationLabel(beats: number): string {
  const option = DURATION_OPTIONS.find((opt) => opt.beats === beats);
  return option ? option.label.toLowerCase() : `${beats} beats`;
}

function Menu({
  label,
  open,
  onToggle,
  onClose,
  children,
}: {
  label: string;
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div className="menu-wrap">
      <button
        className={`appbar-btn ${open ? "appbar-btn-open" : ""}`}
        onClick={onToggle}
        aria-expanded={open}
        aria-haspopup="menu"
      >
        {label}
        <svg width="9" height="6" viewBox="0 0 9 6" aria-hidden="true">
          <path d="M1 1 L4.5 4.5 L8 1" stroke="currentColor" strokeWidth="1.5" fill="none" />
        </svg>
      </button>
      {open && (
        <>
          <div className="menu-overlay" onClick={onClose} />
          <div className="menu" role="menu">
            {children}
          </div>
        </>
      )}
    </div>
  );
}

const SHORTCUTS: [string, string][] = [
  ["Space", "Play / pause"],
  ["N", "Toggle note input mode"],
  ["A - G", "Add note with that letter (nearest octave)"],
  ["0", "Append a rest"],
  ["3 / 4 / 5 / 6 / 7", "Sixteenth / eighth / quarter / half / whole"],
  [".", "Toggle dotted duration"],
  ["↑ / ↓", "Transpose selection by a semitone"],
  ["Ctrl + ↑ / ↓", "Transpose selection by an octave"],
  ["← / →", "Select previous / next note"],
  ["Delete", "Delete the selected note"],
  ["Esc", "Exit note input / clear selection"],
  ["?", "Show this help"],
];

function HelpModal({ onClose }: { onClose: () => void }) {
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal"
        role="dialog"
        aria-label="Keyboard shortcuts"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-header">
          <h2>Keyboard shortcuts</h2>
          <button className="modal-close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        <table className="shortcut-table">
          <tbody>
            {SHORTCUTS.map(([keys, action]) => (
              <tr key={keys}>
                <td>
                  <kbd>{keys}</kbd>
                </td>
                <td>{action}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="modal-footnote">
          Duration and accidental buttons apply to the selected note when one
          is selected, and set the input value for new notes otherwise.
        </p>
      </div>
    </div>
  );
}
