"use client";

/**
 * Main editor page. Owns the two pieces of state everything else derives
 * from: the score model and the current note selection. All children are
 * pure views/controls over that state.
 */

import { useCallback, useEffect, useRef, useState } from "react";

import MidiUploader from "@/components/MidiUploader";
import PlaybackControls from "@/components/PlaybackControls";
import ScoreEditor from "@/components/ScoreEditor";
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
import { scoreToMusicXml } from "@/lib/scoreToMusicXml";
import { NoteRef, Score, createEmptyScore } from "@/lib/scoreTypes";

interface Notice {
  kind: "info" | "error";
  text: string;
}

export default function Home() {
  const [score, setScore] = useState<Score>(createSampleScore);
  const [selectedNote, setSelectedNote] = useState<NoteRef | null>(null);
  const [savedScores, setSavedScores] = useState<SavedScoreInfo[]>([]);
  const [notice, setNotice] = useState<Notice | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setSavedScores(listSavedScores());
  }, []);

  const showNotice = useCallback((kind: Notice["kind"], text: string) => {
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    setNotice({ kind, text });
    noticeTimer.current = setTimeout(() => setNotice(null), 6000);
  }, []);

  // -------------------------------------------------------------------
  // Score state changes
  // -------------------------------------------------------------------

  const handleChangeScore = useCallback(
    (nextScore: Score, selection: NoteRef | null) => {
      setScore(nextScore);
      setSelectedNote(selection);
    },
    [],
  );

  const handleImported = useCallback(
    (imported: Score) => {
      setScore(imported);
      setSelectedNote(null);
      const noteCount = imported.tracks.reduce(
        (sum, track) => sum + track.notes.length,
        0,
      );
      showNotice(
        "info",
        `Imported "${imported.title}" - ${imported.tracks.length} track(s), ${noteCount} note(s).`,
      );
    },
    [showNotice],
  );

  const handleNewScore = useCallback(() => {
    setScore(createEmptyScore());
    setSelectedNote(null);
  }, []);

  const handleLoadSample = useCallback(() => {
    setScore(createSampleScore());
    setSelectedNote(null);
  }, []);

  // -------------------------------------------------------------------
  // Local save / load
  // -------------------------------------------------------------------

  const handleSave = useCallback(() => {
    saveScoreLocally(score.title, score);
    setSavedScores(listSavedScores());
    showNotice("info", `Saved "${score.title}" to this browser.`);
  }, [score, showNotice]);

  const handleLoad = useCallback(
    (name: string) => {
      if (!name) return;
      const loaded = loadScoreLocally(name);
      if (loaded) {
        setScore(loaded);
        setSelectedNote(null);
        showNotice("info", `Loaded "${name}".`);
      }
    },
    [showNotice],
  );

  const handleDeleteSaved = useCallback(
    (name: string) => {
      deleteScoreLocally(name);
      setSavedScores(listSavedScores());
      showNotice("info", `Deleted saved score "${name}".`);
    },
    [showNotice],
  );

  // -------------------------------------------------------------------
  // Export
  // -------------------------------------------------------------------

  const handleExportMidi = useCallback(async () => {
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

  return (
    <main className="page">
      <header className="page-header">
        <div>
          <h1>AI Music Sheet Editor</h1>
          <p className="subtitle">
            Create, edit, play, import and export music sheets - MVP
          </p>
        </div>
        <div className="header-actions">
          <button className="btn" onClick={handleNewScore}>
            New score
          </button>
          <button className="btn" onClick={handleLoadSample}>
            Load sample
          </button>
        </div>
      </header>

      <div className="toolbar">
        <PlaybackControls score={score} />
        <div className="toolbar-group">
          <MidiUploader onScoreImported={handleImported} />
          <button className="btn" onClick={handleExportMidi}>
            Export MIDI
          </button>
          <button className="btn" onClick={handleExportMusicXml}>
            Export MusicXML
          </button>
        </div>
        <div className="toolbar-group">
          <button className="btn" onClick={handleSave}>
            Save locally
          </button>
          <select
            className="load-select"
            value=""
            onChange={(event) => handleLoad(event.target.value)}
          >
            <option value="" disabled>
              Load saved…
            </option>
            {savedScores.map(({ name, savedAt }) => (
              <option key={name} value={name}>
                {name} ({new Date(savedAt).toLocaleString()})
              </option>
            ))}
          </select>
          {savedScores.length > 0 && (
            <select
              className="load-select"
              value=""
              onChange={(event) => handleDeleteSaved(event.target.value)}
            >
              <option value="" disabled>
                Delete saved…
              </option>
              {savedScores.map(({ name }) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {notice && <div className={`notice notice-${notice.kind}`}>{notice.text}</div>}

      <h2 className="score-title">{score.title}</h2>
      <ScoreViewer
        score={score}
        selectedNote={selectedNote}
        onSelectNote={setSelectedNote}
      />

      <ScoreEditor
        score={score}
        selectedNote={selectedNote}
        onChangeScore={handleChangeScore}
      />
    </main>
  );
}
