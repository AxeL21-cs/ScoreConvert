"""Convert an uploaded MIDI file into the internal Score JSON model.

Strategy (kept deliberately simple for the MVP):

1. Read the file with ``mido`` and compute absolute tick positions.
2. Pair ``note_on`` / ``note_off`` events into notes.
3. Convert ticks -> beats using the file's ``ticks_per_beat``.
4. Quantize starts and durations to a sixteenth-note grid (0.25 beats) so the
   result renders cleanly as sheet music.
5. Read tempo / time-signature / track-name / program-change metadata.

Known MVP limitations (documented in /docs/architecture.md):
* Percussion (MIDI channel 10) is skipped - it has no pitch meaning.
* Overlapping notes are kept in the model; the renderer clips overlaps and
  groups simultaneous notes of equal duration into chords.
"""

from __future__ import annotations

import io
from typing import Dict, List, Tuple

import mido

from .models import Note, Score, Track, midi_to_pitch

# Sixteenth-note grid: the smallest rhythmic unit the MVP supports.
QUANT = 0.25

# Minimal General MIDI program -> human readable instrument name mapping.
_GM_FAMILIES: List[Tuple[range, str]] = [
    (range(0, 8), "piano"),
    (range(8, 16), "chromatic percussion"),
    (range(16, 24), "organ"),
    (range(24, 32), "guitar"),
    (range(32, 40), "bass"),
    (range(40, 48), "strings"),
    (range(48, 56), "ensemble"),
    (range(56, 64), "brass"),
    (range(64, 72), "reed"),
    (range(72, 80), "pipe"),
    (range(80, 88), "synth lead"),
    (range(88, 96), "synth pad"),
    (range(96, 104), "synth effects"),
    (range(104, 112), "ethnic"),
    (range(112, 120), "percussive"),
    (range(120, 128), "sound effects"),
]


def _program_to_instrument(program: int) -> str:
    for programs, name in _GM_FAMILIES:
        if program in programs:
            return name
    return "piano"


def _quantize(beats: float) -> float:
    return round(beats / QUANT) * QUANT


def parse_midi(data: bytes, filename: str = "Imported MIDI") -> Score:
    """Parse raw MIDI bytes into a :class:`Score`."""
    midi_file = mido.MidiFile(file=io.BytesIO(data))
    ticks_per_beat = midi_file.ticks_per_beat or 480

    tempo_bpm = 120.0
    time_signature = "4/4"
    found_tempo = False
    found_time_signature = False

    tracks: List[Track] = []

    for track_index, midi_track in enumerate(midi_file.tracks):
        track_name = ""
        instrument = "piano"
        notes: List[Note] = []
        # Map (channel, midi note) -> (start_tick, velocity) of pending note_on.
        open_notes: Dict[Tuple[int, int], Tuple[int, int]] = {}
        absolute_tick = 0

        for message in midi_track:
            absolute_tick += message.time

            if message.type == "set_tempo" and not found_tempo:
                tempo_bpm = round(mido.tempo2bpm(message.tempo), 2)
                found_tempo = True
            elif message.type == "time_signature" and not found_time_signature:
                time_signature = f"{message.numerator}/{message.denominator}"
                found_time_signature = True
            elif message.type == "track_name" and not track_name:
                track_name = message.name.strip()
            elif message.type == "program_change":
                instrument = _program_to_instrument(message.program)
            elif message.type == "note_on" and message.velocity > 0:
                if message.channel == 9:
                    continue  # percussion channel carries no pitch information
                open_notes[(message.channel, message.note)] = (
                    absolute_tick,
                    message.velocity,
                )
            elif message.type == "note_off" or (
                message.type == "note_on" and message.velocity == 0
            ):
                key = (message.channel, message.note)
                if key not in open_notes:
                    continue
                start_tick, velocity = open_notes.pop(key)
                start_beat = _quantize(start_tick / ticks_per_beat)
                duration = _quantize((absolute_tick - start_tick) / ticks_per_beat)
                notes.append(
                    Note(
                        pitch=midi_to_pitch(message.note),
                        startBeat=start_beat,
                        durationBeats=max(duration, QUANT),
                        velocity=velocity,
                        isRest=False,
                    )
                )

        if notes:
            notes.sort(key=lambda n: (n.startBeat, n.pitch))
            tracks.append(
                Track(
                    name=track_name or f"Track {track_index + 1}",
                    instrument=instrument,
                    notes=notes,
                )
            )

    if not tracks:
        tracks.append(Track(name="Track 1", instrument="piano", notes=[]))

    title = filename.rsplit(".", 1)[0] if filename else "Imported MIDI"
    return Score(
        title=title or "Imported MIDI",
        tempo=tempo_bpm,
        timeSignature=time_signature,
        keySignature="C",
        tracks=tracks,
    )
