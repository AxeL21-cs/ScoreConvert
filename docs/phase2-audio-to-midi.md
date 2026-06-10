# Phase 2 plan: audio-to-MIDI transcription

Goal: a user records or uploads audio (hummed melody, piano take, guitar
riff) and gets an **editable score**, using the exact same internal score
JSON and editor built in the MVP.

Guiding principles:

1. **Existing model first.** Integrate a pretrained model end-to-end before
   any training work. Most of the product value is in the pipeline and the
   correction UX, not in model quality deltas.
2. **Audio → MIDI → score, never audio → notation directly.** The MVP
   already turns MIDI events into quantized score JSON; transcription only
   has to produce note events.
3. **Honest output.** Transcription is approximate. The product promise is
   "a good starting point you can fix in the editor", not perfection.

---

## Stage A - Pretrained model integration

### Model choice

Use **Spotify Basic Pitch** (`basic-pitch` on PyPI) as the first engine:

- Pretrained, no training required; lightweight (runs on CPU);
  Apache-2.0 licensed.
- Polyphonic + instrument-agnostic, with pitch-bend awareness.
- Outputs note events (onset, duration, pitch, confidence) directly - maps
  1:1 onto our pipeline.

Alternatives to keep on the bench:

- `crepe` (monophonic pitch tracking; great for voice/humming, needs our own
  onset segmentation).
- Magenta **Onsets & Frames** / **MT3** (stronger for piano/multi-instrument
  but much heavier).

### Backend work

- New module `backend/app/audio_transcriber.py`:
  - `transcribe_audio(data: bytes, options) -> Score`
  - Pipeline: decode audio (ffmpeg/librosa) → Basic Pitch inference → note
    events → tempo estimate (librosa beat tracker) → beats conversion →
    the same sixteenth-note quantization used by `midi_parser.py` → `Score`.
- New endpoint `POST /api/audio/transcribe` (multipart upload, `.wav`,
  `.mp3`, `.m4a`; size cap ~20 MB).
  - Inference can take seconds: run in a worker thread first; if needed,
    move to a job queue with polling (`POST` returns a job id,
    `GET /api/audio/transcribe/{job_id}` returns status/result).
- Options surfaced to the client: `tempoOverride`, `onsetThreshold`,
  `minNoteLengthBeats`, `monophonic` (post-filter that keeps the strongest
  concurrent note - very effective for hummed melodies).
- Keep heavy deps isolated: a separate `requirements-audio.txt` (or extras)
  so the core MVP backend stays slim; the API degrades gracefully with
  `501` when audio deps are not installed.

### Frontend work

- `AudioUploader.tsx` next to `MidiUploader.tsx` (same pattern), plus
  optional in-browser recording via `MediaRecorder`.
- A "review imported transcription" panel: show detected tempo, let the
  user re-run with different thresholds/quantization without re-uploading
  (cache the raw model output server-side per upload).
- Progress/long-request UX (spinner → job polling).

### Stage A acceptance criteria

- Hum a simple melody into a phone, upload the recording, get sheet music
  with mostly-correct pitches at a reasonable tempo.
- A simple monophonic piano recording transcribes recognizably.
- Bad input (noise, silence, speech) fails gracefully with a clear message.
- Every transcription is fully editable with the existing editor tools.

---

## Stage B - Evaluation harness (before any training)

You cannot improve what you cannot measure. Before touching PyTorch:

- Assemble a small benchmark set: 20-50 clips with ground-truth MIDI
  (public sets: MAESTRO for piano, MIR-1K / vocadito for vocals, plus
  self-recorded clips matching the product's target users).
- Metrics via `mir_eval.transcription`: onset/offset F1, pitch accuracy;
  plus a "post-quantization note match" metric that scores what the user
  actually sees in the editor.
- Script: `python -m eval.run --engine basic_pitch --dataset ./benchmark`
  producing a table per engine/option set. This also tunes Stage A's
  default thresholds objectively.

---

## Stage C - PyTorch fine-tuning (only if Stage B shows real gaps)

Scope the model narrowly to the app's dominant use case (likely monophonic
voice/humming) rather than competing with general transcription models.

1. **Data**: start with public datasets; augment (pitch shift, time
   stretch, noise, room IRs). Later, add opt-in user-submitted recordings
   with corrected scores from the editor - the editor itself is the
   labeling tool.
2. **Model**: start from Basic Pitch's architecture (CQT/harmonic stacking
   frontend, small CNN, onset/frame/pitch heads) reimplemented or ported in
   PyTorch; or fine-tune a CREPE-style backbone with an added onset head.
   Keep it small enough for CPU inference.
3. **Training**: standard supervised setup - frame-level pitch +
   onset losses (BCE), evaluated with the Stage B harness after each run.
4. **Serving**: export to ONNX; swap engines behind the
   `audio_transcriber.py` interface so the API and frontend do not change
   at all. A/B the new engine against Basic Pitch on the benchmark before
   making it the default.

---

## Risks and mitigations

| Risk | Mitigation |
|---|---|
| Inference too slow for request/response | Job queue + polling; cap clip length (e.g. 60 s) |
| Tempo estimation wrong → garbage rhythm | Let users tap/enter tempo and re-quantize from cached raw notes |
| Polyphonic output unreadable as notation | `monophonic` filter on by default for voice; chord grouping already exists |
| Heavy deps bloat the MVP backend | Separate requirements/extras; `501` fallback keeps core app working |
| Users expect perfection | UI copy frames output as a draft; editor is the correction tool |

## Explicit non-goals for Phase 2

- Full-band / drum transcription.
- Training from scratch or large GPU clusters.
- Real-time (streaming) transcription - batch clips only.
