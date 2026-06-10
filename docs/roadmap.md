# Roadmap

## Phase 1 - MVP (done, this repository)

Manual score editing + MIDI as the interchange format.

- [x] Internal structured score model (JSON, beats-based)
- [x] Sheet music rendering in the browser (VexFlow)
- [x] Note editing: add, delete, transpose, duration, rests, tempo, 4/4
- [x] Playback (Tone.js synth)
- [x] MIDI import → score JSON (FastAPI + mido, sixteenth-note quantization)
- [x] MIDI export
- [x] MusicXML export (backend + in-browser fallback)
- [x] Local save/load (localStorage)
- [x] Backend tests (pytest) and docs

## Phase 2 - Audio-to-MIDI transcription (next)

Turn a recording (hummed melody, piano take, etc.) into an editable score.
**Strategy: integrate an existing pretrained model first; fine-tuning with
PyTorch comes later.** Full plan with milestones, API design and risks:
[`phase2-audio-to-midi.md`](phase2-audio-to-midi.md).

Summary:

1. Wire Spotify **Basic Pitch** (pretrained, lightweight, permissive
   license) into a new `/api/audio/transcribe` endpoint.
2. Reuse the existing pipeline: model output → MIDI events → the same
   `midi_parser`-style quantization → score JSON → rendered sheet music.
3. Add an `AudioUploader` component plus a "transcription review" UX
   (tempo guess, quantization strength, min-note-length filters).
4. Only after the integration proves its limits: collect data and fine-tune
   a PyTorch model for the app's target use cases (e.g. monophonic vocals).

## Phase 3 - Persistence and accounts

- Database-backed score storage (PostgreSQL; the `localStore.ts` module is
  the seam to swap) and a scores list/library UI.
- User authentication (deferred from MVP on purpose).
- Server-side rendering of score thumbnails.

## Phase 4 - Editor depth

- More time signatures (3/4, 6/8) and pickup measures.
- Triplets/tuplets, ties created by the user, articulations, dynamics.
- Multi-voice tracks and grand staff (piano left/right hand).
- Key detection on MIDI import; enharmonic spelling by key.
- Undo/redo, copy/paste, keyboard shortcuts, drag-to-move notes.
- Better playback: per-track instruments (samples), metronome, loop region.

## Phase 5 - Sharing and collaboration

- Shareable read-only score links.
- PDF export (engraving via the existing MusicXML path + a renderer).
- Real-time collaborative editing (CRDT) - explicitly out of MVP scope.

## Non-goals for now

- Payments and subscriptions.
- Full-band / multi-instrument audio transcription ("perfect transcription"
  is not promised at any phase; quantized approximation is the contract).
- Training large models from scratch.
