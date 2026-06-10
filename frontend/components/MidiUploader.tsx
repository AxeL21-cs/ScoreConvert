"use client";

/**
 * MIDI import widget: sends a .mid/.midi file to the FastAPI backend, which
 * parses it into the internal score JSON and returns it. Quantization to a
 * sixteenth-note grid happens server-side (see backend/app/midi_parser.py).
 */

import { useRef, useState } from "react";

import { ApiError, importMidiFile } from "@/lib/apiClient";
import { Score } from "@/lib/scoreTypes";

interface MidiUploaderProps {
  onScoreImported: (score: Score) => void;
  onError: (message: string) => void;
}

export default function MidiUploader({
  onScoreImported,
  onError,
}: MidiUploaderProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isUploading, setIsUploading] = useState(false);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;

    if (!/\.midi?$/i.test(file.name)) {
      onError("Please choose a .mid or .midi file.");
      return;
    }

    setIsUploading(true);
    try {
      const score = await importMidiFile(file);
      onScoreImported(score);
    } catch (err) {
      if (err instanceof ApiError) {
        onError(err.message);
      } else {
        onError(
          "Could not reach the backend. Is it running on port 8000? " +
            "(uvicorn app.main:app --reload --port 8000)",
        );
      }
    } finally {
      setIsUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept=".mid,.midi,audio/midi"
        style={{ display: "none" }}
        onChange={(event) => handleFile(event.target.files?.[0])}
      />
      <button
        className="appbar-btn"
        onClick={() => inputRef.current?.click()}
        disabled={isUploading}
        title="Import a MIDI file as a new score"
      >
        {isUploading ? "Importing…" : "Import MIDI"}
      </button>
    </>
  );
}
