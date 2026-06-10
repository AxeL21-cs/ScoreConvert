"""End-to-end tests for the FastAPI backend.

Covers the three core conversions:
* MIDI upload      -> internal score JSON
* score JSON       -> MIDI bytes (and back, as a round trip)
* score JSON       -> MusicXML
"""

import io
import xml.etree.ElementTree as ET

import mido
from fastapi.testclient import TestClient

from app.main import app
from app.models import midi_to_pitch, pitch_to_midi

client = TestClient(app)

SAMPLE_SCORE = {
    "title": "Test Score",
    "tempo": 100,
    "timeSignature": "4/4",
    "keySignature": "C",
    "tracks": [
        {
            "name": "Piano",
            "instrument": "piano",
            "notes": [
                {"pitch": "C4", "startBeat": 0, "durationBeats": 1, "velocity": 80, "isRest": False},
                {"pitch": "E4", "startBeat": 1, "durationBeats": 0.5, "velocity": 80, "isRest": False},
                {"pitch": "", "startBeat": 1.5, "durationBeats": 0.5, "velocity": 80, "isRest": True},
                {"pitch": "G4", "startBeat": 2, "durationBeats": 2, "velocity": 90, "isRest": False},
                # Crosses the barline between measures 1 and 2 -> must be tied.
                {"pitch": "A4", "startBeat": 3.5, "durationBeats": 1, "velocity": 90, "isRest": False},
            ],
        }
    ],
}


def _build_midi_bytes() -> bytes:
    """Create a tiny one-track MIDI file: C4 quarter, D4 quarter."""
    midi = mido.MidiFile(ticks_per_beat=480)
    track = mido.MidiTrack()
    track.append(mido.MetaMessage("set_tempo", tempo=mido.bpm2tempo(90), time=0))
    track.append(mido.MetaMessage("time_signature", numerator=4, denominator=4, time=0))
    track.append(mido.Message("note_on", note=60, velocity=80, time=0))
    track.append(mido.Message("note_off", note=60, velocity=0, time=480))
    track.append(mido.Message("note_on", note=62, velocity=70, time=0))
    track.append(mido.Message("note_off", note=62, velocity=0, time=480))
    midi.tracks.append(track)
    buffer = io.BytesIO()
    midi.save(file=buffer)
    return buffer.getvalue()


def test_health():
    assert client.get("/api/health").json() == {"status": "ok"}


def test_pitch_helpers():
    assert pitch_to_midi("C4") == 60
    assert pitch_to_midi("F#3") == 54
    assert pitch_to_midi("Bb5") == 82
    assert midi_to_pitch(60) == "C4"
    assert midi_to_pitch(61) == "C#4"


def test_midi_import():
    response = client.post(
        "/api/midi/import",
        files={"file": ("song.mid", _build_midi_bytes(), "audio/midi")},
    )
    assert response.status_code == 200, response.text
    score = response.json()
    assert score["title"] == "song"
    assert score["tempo"] == 90
    assert score["timeSignature"] == "4/4"
    notes = score["tracks"][0]["notes"]
    assert [(n["pitch"], n["startBeat"], n["durationBeats"]) for n in notes] == [
        ("C4", 0.0, 1.0),
        ("D4", 1.0, 1.0),
    ]


def test_midi_import_rejects_garbage():
    response = client.post(
        "/api/midi/import",
        files={"file": ("song.mid", b"not a midi file", "audio/midi")},
    )
    assert response.status_code == 400


def test_midi_export_round_trip():
    response = client.post("/api/export/midi", json=SAMPLE_SCORE)
    assert response.status_code == 200, response.text
    assert response.headers["content-type"].startswith("audio/midi")

    # Re-import what we exported and compare the sounding notes.
    reimport = client.post(
        "/api/midi/import",
        files={"file": ("roundtrip.mid", response.content, "audio/midi")},
    )
    assert reimport.status_code == 200, reimport.text
    notes = reimport.json()["tracks"][0]["notes"]
    expected = [
        (n["pitch"], n["startBeat"], n["durationBeats"])
        for n in SAMPLE_SCORE["tracks"][0]["notes"]
        if not n["isRest"]
    ]
    assert [(n["pitch"], n["startBeat"], n["durationBeats"]) for n in notes] == expected
    assert reimport.json()["tempo"] == 100


def test_musicxml_export():
    response = client.post("/api/export/musicxml", json=SAMPLE_SCORE)
    assert response.status_code == 200, response.text
    xml_text = response.text
    assert "score-partwise" in xml_text

    # Strip the DOCTYPE line so ElementTree can parse without fetching the DTD.
    body = "\n".join(
        line for line in xml_text.splitlines() if not line.startswith("<!DOCTYPE")
    )
    root = ET.fromstring(body)
    measures = root.findall("part/measure")
    assert len(measures) == 2  # the A4 note spills into measure 2

    # The note crossing the barline must produce a tie start + stop pair.
    ties = root.findall("part/measure/note/tie")
    tie_types = sorted(t.get("type") for t in ties)
    assert "start" in tie_types and "stop" in tie_types

    # Measure 1 should contain the eighth-note rest we put in the score.
    rests = measures[0].findall("note/rest")
    assert len(rests) >= 1
