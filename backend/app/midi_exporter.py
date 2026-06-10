"""Export the internal Score model as a standard MIDI file (format 1).

Track 0 carries the tempo / time-signature metadata; each score track becomes
its own MIDI track. Rests produce no MIDI events (silence is implicit).
"""

from __future__ import annotations

import io
from typing import List, Tuple

import mido

from .models import Score, pitch_to_midi

TICKS_PER_BEAT = 480

# Reverse of the parser's family mapping: pick a representative GM program.
_INSTRUMENT_TO_PROGRAM = {
    "piano": 0,
    "chromatic percussion": 11,
    "organ": 19,
    "guitar": 24,
    "bass": 33,
    "strings": 48,
    "ensemble": 48,
    "brass": 61,
    "reed": 65,
    "pipe": 73,
    "synth lead": 80,
    "synth pad": 88,
    "synth effects": 96,
    "ethnic": 104,
    "percussive": 112,
    "sound effects": 120,
}


def score_to_midi_bytes(score: Score) -> bytes:
    """Render a :class:`Score` to the bytes of a .mid file."""
    midi_file = mido.MidiFile(type=1, ticks_per_beat=TICKS_PER_BEAT)

    numerator, denominator = _parse_time_signature(score.timeSignature)

    meta_track = mido.MidiTrack()
    meta_track.append(mido.MetaMessage("track_name", name=score.title, time=0))
    meta_track.append(
        mido.MetaMessage("set_tempo", tempo=mido.bpm2tempo(score.tempo), time=0)
    )
    meta_track.append(
        mido.MetaMessage(
            "time_signature", numerator=numerator, denominator=denominator, time=0
        )
    )
    meta_track.append(mido.MetaMessage("end_of_track", time=0))
    midi_file.tracks.append(meta_track)

    for track_index, track in enumerate(score.tracks):
        midi_track = mido.MidiTrack()
        # Channel 9 is reserved for percussion; skip over it.
        channel = track_index if track_index < 9 else track_index + 1
        channel = min(channel, 15)

        midi_track.append(mido.MetaMessage("track_name", name=track.name, time=0))
        program = _INSTRUMENT_TO_PROGRAM.get(track.instrument.lower(), 0)
        midi_track.append(
            mido.Message("program_change", channel=channel, program=program, time=0)
        )

        # Build (absolute_tick, order, message) tuples, then convert to deltas.
        # ``order`` makes note_off sort before note_on at the same tick so
        # back-to-back repeated notes do not swallow each other.
        events: List[Tuple[int, int, mido.Message]] = []
        for note in track.notes:
            if note.isRest:
                continue
            midi_note = pitch_to_midi(note.pitch)
            start_tick = int(round(note.startBeat * TICKS_PER_BEAT))
            end_tick = start_tick + max(
                1, int(round(note.durationBeats * TICKS_PER_BEAT))
            )
            events.append(
                (
                    start_tick,
                    1,
                    mido.Message(
                        "note_on",
                        channel=channel,
                        note=midi_note,
                        velocity=note.velocity,
                        time=0,
                    ),
                )
            )
            events.append(
                (
                    end_tick,
                    0,
                    mido.Message(
                        "note_off",
                        channel=channel,
                        note=midi_note,
                        velocity=0,
                        time=0,
                    ),
                )
            )

        events.sort(key=lambda item: (item[0], item[1]))
        previous_tick = 0
        for absolute_tick, _, message in events:
            message.time = absolute_tick - previous_tick
            previous_tick = absolute_tick
            midi_track.append(message)

        midi_track.append(mido.MetaMessage("end_of_track", time=0))
        midi_file.tracks.append(midi_track)

    buffer = io.BytesIO()
    midi_file.save(file=buffer)
    return buffer.getvalue()


def _parse_time_signature(time_signature: str) -> Tuple[int, int]:
    try:
        numerator, denominator = time_signature.split("/")
        return int(numerator), int(denominator)
    except (ValueError, AttributeError):
        return 4, 4
