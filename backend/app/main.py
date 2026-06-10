"""FastAPI application for the AI music sheet editor backend.

Endpoints (all JSON unless noted):

* ``GET  /api/health``           liveness check
* ``POST /api/midi/import``      multipart MIDI upload  -> Score JSON
* ``POST /api/export/midi``      Score JSON             -> .mid download
* ``POST /api/export/musicxml``  Score JSON             -> .musicxml download

Run locally with:
    uvicorn app.main:app --reload --port 8000
"""

from __future__ import annotations

import re

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response

from .midi_exporter import score_to_midi_bytes
from .midi_parser import parse_midi
from .models import Score
from .musicxml_exporter import score_to_musicxml

app = FastAPI(
    title="AI Music Sheet Editor API",
    description="MIDI import/export and MusicXML export for the score editor MVP.",
    version="0.1.0",
)

# The MVP has no auth, so a permissive CORS policy for local dev is fine.
# Tighten this before deploying anywhere public.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

MAX_UPLOAD_BYTES = 5 * 1024 * 1024  # 5 MB is plenty for any MIDI file


@app.get("/api/health")
def health() -> dict:
    return {"status": "ok"}


@app.post("/api/midi/import", response_model=Score)
async def import_midi(file: UploadFile = File(...)) -> Score:
    """Parse an uploaded .mid/.midi file into the internal score model."""
    data = await file.read()
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="MIDI file too large (max 5 MB).")
    if not data:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")
    try:
        return parse_midi(data, filename=file.filename or "Imported MIDI")
    except Exception as exc:  # mido raises plain OSError/ValueError on bad input
        raise HTTPException(
            status_code=400, detail=f"Could not parse MIDI file: {exc}"
        ) from exc


@app.post("/api/export/midi")
def export_midi(score: Score) -> Response:
    """Convert a score JSON payload into a downloadable MIDI file."""
    try:
        midi_bytes = score_to_midi_bytes(score)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    filename = _safe_filename(score.title, "mid")
    return Response(
        content=midi_bytes,
        media_type="audio/midi",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@app.post("/api/export/musicxml")
def export_musicxml(score: Score) -> Response:
    """Convert a score JSON payload into a downloadable MusicXML file."""
    try:
        xml = score_to_musicxml(score)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    filename = _safe_filename(score.title, "musicxml")
    return Response(
        content=xml,
        media_type="application/vnd.recordare.musicxml+xml",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


def _safe_filename(title: str, extension: str) -> str:
    stem = re.sub(r"[^A-Za-z0-9._-]+", "_", title).strip("_") or "score"
    return f"{stem}.{extension}"
