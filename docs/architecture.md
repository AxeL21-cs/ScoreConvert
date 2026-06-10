# Architecture

## Guiding principle: structured score data

The single most important design rule of this app:

> **The score is never stored as rendered notation.** It is stored as a
> structured JSON model, and everything else (SVG sheet music, audio
> playback, MIDI files, MusicXML files) is *derived* from that model.

This keeps every feature decoupled: the renderer can be replaced, playback
can be improved and new exporters can be added without ever migrating saved
scores. It is also what makes the future AI module straightforward - an
audio-to-MIDI model only needs to produce this JSON to plug into the whole
app.

## The score model

Defined twice, intentionally kept in sync:

- TypeScript: `frontend/lib/scoreTypes.ts`
- Python (Pydantic): `backend/app/models.py`

```json
{
  "title": "Untitled Score",
  "tempo": 120,
  "timeSignature": "4/4",
  "keySignature": "C",
  "tracks": [
    {
      "name": "Piano",
      "instrument": "piano",
      "notes": [
        { "pitch": "C4", "startBeat": 0, "durationBeats": 1, "velocity": 80, "isRest": false }
      ]
    }
  ]
}
```

Conventions:

- **Beats, not ticks or seconds.** `startBeat` / `durationBeats` are in
  quarter-note beats. Tempo only matters at playback/export time, so changing
  the tempo never rewrites note data.
- **Pitch as scientific pitch names** (`"C4"`, `"F#3"`, `"Bb5"`), with
  C4 = MIDI 60. Helpers convert to MIDI numbers and VexFlow keys.
- **Sixteenth-note grid.** The MVP quantizes everything to 0.25-beat steps
  (`QUANT`). Supported durations: whole, dotted half, half, dotted quarter,
  quarter, dotted eighth, eighth, sixteenth.
- **Rests are explicit notes** with `isRest: true` and an empty pitch. They
  matter mainly for extending the score length; the layout engine also
  auto-fills any silent gap with rests when engraving.

## Data flow

```
                          ┌────────────────────────────┐
                          │   Score JSON (in React     │
                          │   state, single source     │
                          │   of truth)                │
                          └─────┬──────────┬───────────┘
            derives             │          │            derives
   ┌────────────────────────────┤          ├──────────────────────────┐
   ▼                            ▼          ▼                          ▼
scoreLayout.ts          scoreToPlayback.ts │                  localStore.ts
(measures, chords,      (timed events)     │                  (localStorage)
 rests, ties)                   │          │
   │                            ▼          ▼
   ▼                       Tone.js     apiClient.ts ──HTTP──► FastAPI backend
VexFlow SVG                (audio)                            ├ midi_parser.py
(ScoreViewer)                                                 ├ midi_exporter.py
                                                              └ musicxml_exporter.py
```

- **Editing** goes through pure functions in `lib/scoreEdit.ts` that return
  a new score plus the note to keep selected. Toolbar buttons and keyboard
  shortcuts call the same functions, and React re-renders the viewer from
  scratch each time. Score sizes in the MVP are small enough that full
  re-engraving is instant.
- **Selection** is a `{trackIndex, noteIndex}` reference into the model, set
  by clicking note heads in the SVG (the renderer attaches a transparent
  hit-area rectangle to every drawn note group).
- **Note input mode** (MuseScore's "N") maps the mouse position over the
  rendered staves back to music: the renderer records each stave's geometry,
  converts the y offset to a diatonic pitch (staff line/space, clef aware)
  and the x offset to a beat slot on the sixteenth grid, shows a ghost
  preview, and emits `onAddNoteAt(track, startBeat, pitch)` on click.
- **Playback highlighting** polls the Tone.js transport clock (50 ms
  interval) and derives the set of sounding notes from the playback plan, so
  the green highlights stay correct across pause/resume.

## The layout engine (`frontend/lib/scoreLayout.ts`)

The model stores a *flat list* of notes per track; engraving needs
*measures*. The shared layout engine bridges the two:

1. **Chord grouping** - notes with the same `startBeat` are drawn as one
   chord (chord length = shortest member).
2. **Overlap clipping** - if a note is still sounding when the next starts,
   it is visually shortened (the model keeps the full duration; only the
   engraving clips).
3. **Rest filling** - silent gaps become rests so every measure is full.
4. **Barline splitting + ties** - a note crossing a barline becomes two
   fragments joined by a tie.
5. **Duration decomposition** - odd lengths (e.g. 2.5 beats) are decomposed
   greedily into standard values (2 + 0.5, tied).

The backend's `musicxml_exporter.py` implements the same algorithm in Python
so server-side MusicXML matches what the user sees.

## Backend (`backend/app`)

| Module | Responsibility |
|---|---|
| `main.py` | FastAPI app, CORS, the four endpoints |
| `models.py` | Pydantic `Score`/`Track`/`Note` + pitch name ↔ MIDI helpers |
| `midi_parser.py` | mido-based MIDI → Score (note pairing, quantization, tempo/time-signature/track-name/program metadata) |
| `midi_exporter.py` | Score → format-1 MIDI file (meta track + one MIDI track per score track) |
| `musicxml_exporter.py` | Score → MusicXML 3.1 partwise (same layout pipeline as the frontend) |

`mido` was chosen over `music21`/`pretty_midi` because it is pure Python,
tiny, and the MVP only needs raw event access. `music21` becomes interesting
in Phase 2+ for key detection and smarter notation.

## Frontend (`frontend/`)

| Module | Responsibility |
|---|---|
| `app/page.tsx` | Owns all editor state; app bar, status bar, keyboard shortcuts, help modal |
| `components/ScoreViewer.tsx` | VexFlow SVG engraving, click-to-select, staff note input with ghost preview, playing highlights, ties, beams, clef heuristic |
| `components/ScoreEditor.tsx` | MuseScore-style toolbar: input-mode toggle, duration palette, dot, accidentals, rest, transpose, delete, key/track selects |
| `components/PlaybackControls.tsx` | Tone.js transport (play/pause/stop), tempo field, playing-note reporting |
| `components/MidiUploader.tsx` | Upload widget for `/api/midi/import` |
| `components/NoteIcon.tsx` | Hand-drawn SVG note-value glyphs for the palette |
| `lib/scoreEdit.ts` | Pure editing operations shared by toolbar and shortcuts |
| `lib/*` | Model types, layout, playback events, MusicXML generator, API client, local persistence, sample score |

Rendering choice: **VexFlow** rather than OpenSheetMusicDisplay because we
render from our own JSON model directly (OSMD wants MusicXML as input) and
need per-note click targets for editing.

## Known MVP limitations

These are deliberate, documented trade-offs - not bugs:

- 4/4 time signature only (the model carries other signatures; the UI locks
  editing to 4/4).
- Sixteenth-note quantization grid; no triplets/tuplets, no swing.
- Percussion (MIDI channel 10) is skipped on import.
- Overlapping notes in one track are clipped *visually*; full polyphonic
  voice separation is out of scope.
- One clef per track, picked by average pitch (no grand staff).
- Key signatures are honored in rendering/export, but imported MIDI is
  always spelled with sharps and labelled C major (no key detection).
- Local persistence only (`localStorage`); a database comes later.
- CORS on the backend is wide open for local development - tighten before
  deploying.
