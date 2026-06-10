# AI Music Sheet Editor (MVP)

A web app for creating, editing, playing, importing and exporting music
sheets. The MVP focuses on **MIDI-to-sheet-music and manual editing**;
audio-to-sheet-music transcription is designed as a later module (see
[`docs/roadmap.md`](docs/roadmap.md) and
[`docs/phase2-audio-to-midi.md`](docs/phase2-audio-to-midi.md)).

## What it does

- Create a new score, or start from the built-in sample ("Ode to Joy").
- Render the score as engraved sheet music in the browser (VexFlow).
- Edit notes: add, delete, transpose (semitone/octave), change duration,
  move on the beat grid, add rests, change tempo. 4/4 time signature.
- Play the score with a polyphonic synth (Tone.js).
- Import a MIDI file: the backend parses it into the internal score JSON,
  quantizes it to a sixteenth-note grid and the frontend renders it.
- Export the score as **MIDI** and as **MusicXML**.
- Save and load scores locally (browser `localStorage`). No database yet.

What it deliberately does **not** do yet: user accounts, payments,
collaboration, AI model training, full-band audio transcription. Imported
MIDI is quantized to a sixteenth-note grid - transcription is approximate by
design, not note-perfect.

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | Next.js 14 + TypeScript (App Router) |
| Score rendering | VexFlow 4 (SVG) |
| Playback | Tone.js 15 |
| Backend | FastAPI + Python 3.11+ |
| MIDI parsing / writing | mido |
| MusicXML export | hand-written generator (no heavy deps) |

## Quick start

You need **Node.js 18+** and **Python 3.10+**.

### 1. Run the backend (port 8000)

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

Check it works: `curl http://localhost:8000/api/health` → `{"status":"ok"}`.
Interactive API docs: <http://localhost:8000/docs>.

### 2. Run the frontend (port 3000)

```bash
cd frontend
npm install
npm run dev
```

Open <http://localhost:3000>. The sample score should render immediately.

If your backend runs somewhere other than `http://localhost:8000`, set
`NEXT_PUBLIC_API_BASE` (e.g. in `frontend/.env.local`):

```
NEXT_PUBLIC_API_BASE=http://localhost:8000
```

### 3. Run the backend tests

```bash
cd backend
.venv/bin/python -m pytest tests/ -v
```

## How to use the editor

1. **Play** - press *Play* in the toolbar (browsers require one click before
   audio can start).
2. **Select a note** - click any note head in the sheet music. It turns blue
   and the *Selected note* panel activates.
3. **Edit** - transpose by semitone/octave, change the duration, nudge the
   note earlier/later on the sixteenth-note grid, or delete it.
4. **Add notes/rests** - choose pitch + duration in the *Add note or rest*
   panel. By default new entries append to the end of the track; untick the
   checkbox to type an exact start beat.
5. **Import MIDI** - *Import MIDI* uploads a `.mid`/`.midi` file to the
   backend, which returns the internal score JSON.
6. **Export** - *Export MIDI* / *Export MusicXML* download files generated
   by the backend (MusicXML falls back to an in-browser generator if the
   backend is offline). MusicXML files open in MuseScore, Finale, etc.
7. **Save locally** - stores the score JSON in your browser. Use the
   *Load saved…* dropdown to restore it later.

## Project structure

```
frontend/
  app/                  Next.js App Router pages + global styles
  components/
    ScoreViewer.tsx     VexFlow sheet music rendering + click-to-select
    ScoreEditor.tsx     note/score editing panel
    PlaybackControls.tsx Tone.js playback (play/pause/stop)
    MidiUploader.tsx    MIDI file upload widget
  lib/
    scoreTypes.ts       internal score model + pitch/beat helpers
    scoreLayout.ts      notes -> measures engine (chords, rests, ties)
    scoreToMusicXml.ts  client-side MusicXML generator
    scoreToPlayback.ts  score -> timed playback events
    apiClient.ts        backend API wrapper
    sampleScore.ts      built-in demo score
    localStore.ts       localStorage save/load
backend/
  app/
    main.py             FastAPI app + endpoints
    models.py           Pydantic score model + pitch helpers
    midi_parser.py      MIDI bytes -> score JSON (with quantization)
    midi_exporter.py    score JSON -> MIDI file
    musicxml_exporter.py score JSON -> MusicXML
  tests/test_api.py     endpoint + round-trip tests
  requirements.txt
docs/
  architecture.md       data model, data flow, design decisions
  roadmap.md            MVP status and next phases
  phase2-audio-to-midi.md  detailed plan for audio transcription
```

## The internal score model

Scores are stored as **structured data**, never as rendered notation:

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

All times are in beats (1 beat = 1 quarter note in 4/4). Everything else -
the SVG notation, the playback events, the MIDI file, the MusicXML file - is
derived from this JSON. See [`docs/architecture.md`](docs/architecture.md)
for the full reasoning and data-flow diagrams.

## API summary

| Method | Path | Body | Returns |
|---|---|---|---|
| GET | `/api/health` | - | `{"status": "ok"}` |
| POST | `/api/midi/import` | multipart `file` (.mid) | score JSON |
| POST | `/api/export/midi` | score JSON | `.mid` file download |
| POST | `/api/export/musicxml` | score JSON | `.musicxml` file download |
