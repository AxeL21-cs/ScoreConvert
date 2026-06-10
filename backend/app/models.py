"""Pydantic models for the internal score format.

The score is stored as *structured data*, never as rendered notation.
All time values are expressed in beats (one beat = one quarter note in 4/4),
which keeps the model independent from MIDI ticks and rendering details.

This module also contains the pitch-name <-> MIDI-number helpers, since the
"C4" / "F#3" pitch spelling is part of the score model's contract.
"""

from __future__ import annotations

import re
from typing import List

from pydantic import BaseModel, Field

# ---------------------------------------------------------------------------
# Score model
# ---------------------------------------------------------------------------


class Note(BaseModel):
    """A single note or rest inside a track.

    * ``pitch``         scientific pitch name, e.g. "C4", "F#3", "Bb5".
                        Ignored (empty string) when ``isRest`` is true.
    * ``startBeat``     position from the start of the score, in beats.
    * ``durationBeats`` length in beats (1.0 = quarter note in 4/4).
    * ``velocity``      MIDI velocity 1-127 (loudness).
    """

    pitch: str = ""
    startBeat: float = Field(0.0, ge=0.0)
    durationBeats: float = Field(1.0, gt=0.0)
    velocity: int = Field(80, ge=1, le=127)
    isRest: bool = False


class Track(BaseModel):
    name: str = "Piano"
    instrument: str = "piano"
    notes: List[Note] = Field(default_factory=list)


class Score(BaseModel):
    title: str = "Untitled Score"
    tempo: float = Field(120.0, gt=0)
    timeSignature: str = "4/4"
    keySignature: str = "C"
    tracks: List[Track] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Pitch helpers
# ---------------------------------------------------------------------------

# Semitone offset of each natural step within an octave.
_STEP_TO_SEMITONE = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}

# When converting MIDI numbers back to names we spell black keys as sharps.
_SEMITONE_TO_NAME = [
    "C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B",
]

_PITCH_RE = re.compile(r"^([A-Ga-g])([#b]{0,2})(-?\d+)$")


def pitch_to_midi(pitch: str) -> int:
    """Convert a pitch name like ``"C#4"`` to a MIDI note number (C4 = 60)."""
    match = _PITCH_RE.match(pitch.strip())
    if not match:
        raise ValueError(f"Invalid pitch name: {pitch!r}")
    step, accidental, octave = match.groups()
    semitone = _STEP_TO_SEMITONE[step.upper()]
    semitone += accidental.count("#") - accidental.count("b")
    midi = (int(octave) + 1) * 12 + semitone
    if not 0 <= midi <= 127:
        raise ValueError(f"Pitch out of MIDI range: {pitch!r} -> {midi}")
    return midi


def midi_to_pitch(midi: int) -> str:
    """Convert a MIDI note number to a pitch name, spelling sharps (60 -> C4)."""
    if not 0 <= midi <= 127:
        raise ValueError(f"MIDI note out of range: {midi}")
    octave = midi // 12 - 1
    return f"{_SEMITONE_TO_NAME[midi % 12]}{octave}"
