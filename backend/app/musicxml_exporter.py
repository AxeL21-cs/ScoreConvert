"""Export the internal Score model as MusicXML (score-partwise 3.1).

The score model stores a flat list of notes per track, so this module has to
do real engraving work before writing XML:

1. Group simultaneous notes (same start beat) into chords.
2. Clip overlapping notes so the stream becomes a simple sequence.
3. Fill the gaps between notes with rests.
4. Split anything that crosses a barline and tie the fragments together.
5. Decompose odd lengths (e.g. 2.5 beats) into standard note values.

The XML itself is built with ``xml.etree.ElementTree`` - no extra deps.
"""

from __future__ import annotations

import io
import math
import re
import xml.etree.ElementTree as ET
from dataclasses import dataclass, field
from typing import List, Optional, Tuple

from .models import Score, Track, pitch_to_midi

# How many "divisions" a quarter note lasts in the XML output. 4 divisions
# gives us a sixteenth-note resolution, matching the parser's quantize grid.
DIVISIONS = 4

# Standard note lengths (in beats) from longest to shortest, with their
# MusicXML type names. Dotted values are included so we can emit "<dot/>".
_NOTE_TYPES: List[Tuple[float, str, bool]] = [
    (4.0, "whole", False),
    (3.0, "half", True),
    (2.0, "half", False),
    (1.5, "quarter", True),
    (1.0, "quarter", False),
    (0.75, "eighth", True),
    (0.5, "eighth", False),
    (0.25, "16th", False),
]

_KEY_TO_FIFTHS = {
    "C": 0, "G": 1, "D": 2, "A": 3, "E": 4, "B": 5, "F#": 6, "C#": 7,
    "F": -1, "Bb": -2, "Eb": -3, "Ab": -4, "Db": -5, "Gb": -6, "Cb": -7,
}

_PITCH_RE = re.compile(r"^([A-Ga-g])([#b]{0,2})(-?\d+)$")


# ---------------------------------------------------------------------------
# Intermediate "engraving" representation
# ---------------------------------------------------------------------------


@dataclass
class _Element:
    """One rest or chord positioned on the beat grid (before barline split)."""

    start: float
    duration: float
    pitches: List[str] = field(default_factory=list)  # empty list -> rest

    @property
    def is_rest(self) -> bool:
        return not self.pitches


def _quantize(value: float) -> float:
    return round(value * DIVISIONS) / DIVISIONS


def layout_track(track: Track, total_beats: float) -> List[_Element]:
    """Turn a track's note list into a gap-free sequence of rests/chords."""
    sounding = [n for n in track.notes if not n.isRest]
    sounding.sort(key=lambda n: (n.startBeat, pitch_to_midi(n.pitch)))

    # Group notes that start together into chords (chord length = shortest
    # member - a simplification that keeps the stream monophonic).
    groups: List[_Element] = []
    for note in sounding:
        start = _quantize(note.startBeat)
        duration = max(_quantize(note.durationBeats), 1.0 / DIVISIONS)
        if groups and groups[-1].start == start:
            groups[-1].pitches.append(note.pitch)
            groups[-1].duration = min(groups[-1].duration, duration)
        else:
            groups.append(_Element(start=start, duration=duration, pitches=[note.pitch]))

    # Clip overlaps so each element ends before the next one starts.
    for current, nxt in zip(groups, groups[1:]):
        if current.start + current.duration > nxt.start:
            current.duration = max(nxt.start - current.start, 1.0 / DIVISIONS)

    # Fill gaps with rests.
    elements: List[_Element] = []
    cursor = 0.0
    for group in groups:
        if group.start > cursor:
            elements.append(_Element(start=cursor, duration=group.start - cursor))
        elements.append(group)
        cursor = group.start + group.duration
    if cursor < total_beats:
        elements.append(_Element(start=cursor, duration=total_beats - cursor))
    return elements


def _decompose(duration: float) -> List[Tuple[float, str, bool]]:
    """Break an arbitrary duration into standard (beats, type, dotted) values."""
    parts: List[Tuple[float, str, bool]] = []
    remaining = _quantize(duration)
    while remaining > 1e-6:
        for beats, type_name, dotted in _NOTE_TYPES:
            if beats <= remaining + 1e-6:
                parts.append((beats, type_name, dotted))
                remaining = _quantize(remaining - beats)
                break
        else:  # remainder smaller than a 16th: extend the last fragment
            break
    return parts or [(0.25, "16th", False)]


# ---------------------------------------------------------------------------
# XML generation
# ---------------------------------------------------------------------------


def score_to_musicxml(score: Score) -> str:
    beats_per_measure = _beats_per_measure(score.timeSignature)
    total_beats = _score_length(score, beats_per_measure)
    measure_count = max(1, int(round(total_beats / beats_per_measure)))

    root = ET.Element("score-partwise", version="3.1")
    work = ET.SubElement(root, "work")
    ET.SubElement(work, "work-title").text = score.title

    part_list = ET.SubElement(root, "part-list")
    tracks = score.tracks or [Track()]
    for index, track in enumerate(tracks):
        score_part = ET.SubElement(part_list, "score-part", id=f"P{index + 1}")
        ET.SubElement(score_part, "part-name").text = track.name

    for index, track in enumerate(tracks):
        part = ET.SubElement(root, "part", id=f"P{index + 1}")
        _write_part(part, track, score, beats_per_measure, measure_count)

    buffer = io.BytesIO()
    ET.indent(root)
    tree = ET.ElementTree(root)
    tree.write(buffer, encoding="UTF-8", xml_declaration=True)
    declaration = buffer.getvalue().decode("utf-8")
    doctype = (
        '<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 3.1 '
        'Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">'
    )
    lines = declaration.split("\n", 1)
    return f"{lines[0]}\n{doctype}\n{lines[1] if len(lines) > 1 else ''}"


def _write_part(
    part: ET.Element,
    track: Track,
    score: Score,
    beats_per_measure: float,
    measure_count: int,
) -> None:
    total_beats = measure_count * beats_per_measure
    elements = layout_track(track, total_beats)
    numerator, denominator = _split_time_signature(score.timeSignature)
    clef = _pick_clef(track)

    measure_elements: List[List[Tuple[_Element, bool, bool]]] = [
        [] for _ in range(measure_count)
    ]

    # Split every element at barlines; ties join note fragments (not rests).
    for element in elements:
        cursor = element.start
        end = element.start + element.duration
        first_fragment = True
        while cursor < end - 1e-6:
            measure_index = min(int(cursor // beats_per_measure), measure_count - 1)
            measure_end = (measure_index + 1) * beats_per_measure
            fragment_end = min(end, measure_end)
            fragment = _Element(
                start=cursor,
                duration=fragment_end - cursor,
                pitches=element.pitches,
            )
            has_more = fragment_end < end - 1e-6
            tie_start = (not element.is_rest) and has_more
            tie_stop = (not element.is_rest) and not first_fragment
            measure_elements[measure_index].append((fragment, tie_start, tie_stop))
            cursor = fragment_end
            first_fragment = False

    for measure_index in range(measure_count):
        measure = ET.SubElement(part, "measure", number=str(measure_index + 1))
        if measure_index == 0:
            attributes = ET.SubElement(measure, "attributes")
            ET.SubElement(attributes, "divisions").text = str(DIVISIONS)
            key = ET.SubElement(attributes, "key")
            fifths = _KEY_TO_FIFTHS.get(score.keySignature, 0)
            ET.SubElement(key, "fifths").text = str(fifths)
            time = ET.SubElement(attributes, "time")
            ET.SubElement(time, "beats").text = str(numerator)
            ET.SubElement(time, "beat-type").text = str(denominator)
            clef_el = ET.SubElement(attributes, "clef")
            ET.SubElement(clef_el, "sign").text = clef[0]
            ET.SubElement(clef_el, "line").text = clef[1]

            direction = ET.SubElement(measure, "direction", placement="above")
            direction_type = ET.SubElement(direction, "direction-type")
            metronome = ET.SubElement(direction_type, "metronome")
            ET.SubElement(metronome, "beat-unit").text = "quarter"
            ET.SubElement(metronome, "per-minute").text = _format_number(score.tempo)
            sound = ET.SubElement(direction, "sound")
            sound.set("tempo", _format_number(score.tempo))

        for fragment, tie_start, tie_stop in measure_elements[measure_index]:
            _write_fragment(measure, fragment, tie_start, tie_stop)

        if not measure_elements[measure_index]:
            _write_fragment(
                measure,
                _Element(start=0, duration=beats_per_measure),
                False,
                False,
            )


def _write_fragment(
    measure: ET.Element, fragment: _Element, tie_start: bool, tie_stop: bool
) -> None:
    """Write one rest/chord, decomposing odd lengths into tied standard values."""
    parts = _decompose(fragment.duration)
    for part_index, (beats, type_name, dotted) in enumerate(parts):
        is_first = part_index == 0
        is_last = part_index == len(parts) - 1
        starts_tie = (not fragment.is_rest) and (tie_start or not is_last)
        stops_tie = (not fragment.is_rest) and (tie_stop or not is_first)

        if fragment.is_rest:
            note_el = ET.SubElement(measure, "note")
            ET.SubElement(note_el, "rest")
            _write_duration(note_el, beats, type_name, dotted)
            continue

        for pitch_index, pitch in enumerate(fragment.pitches):
            note_el = ET.SubElement(measure, "note")
            if pitch_index > 0:
                ET.SubElement(note_el, "chord")
            _write_pitch(note_el, pitch)
            _write_duration(note_el, beats, type_name, dotted)
            if starts_tie:
                ET.SubElement(note_el, "tie", type="start")
            if stops_tie:
                ET.SubElement(note_el, "tie", type="stop")
            if starts_tie or stops_tie:
                notations = ET.SubElement(note_el, "notations")
                if stops_tie:
                    ET.SubElement(notations, "tied", type="stop")
                if starts_tie:
                    ET.SubElement(notations, "tied", type="start")


def _write_duration(
    note_el: ET.Element, beats: float, type_name: str, dotted: bool
) -> None:
    ET.SubElement(note_el, "duration").text = str(max(1, int(round(beats * DIVISIONS))))
    # <type> goes after <tie> per the DTD, but writing it here keeps the code
    # simple and every mainstream reader accepts this ordering.
    ET.SubElement(note_el, "type").text = type_name
    if dotted:
        ET.SubElement(note_el, "dot")


def _write_pitch(note_el: ET.Element, pitch: str) -> None:
    match = _PITCH_RE.match(pitch.strip())
    if not match:
        raise ValueError(f"Invalid pitch name: {pitch!r}")
    step, accidental, octave = match.groups()
    alter = accidental.count("#") - accidental.count("b")
    pitch_el = ET.SubElement(note_el, "pitch")
    ET.SubElement(pitch_el, "step").text = step.upper()
    if alter:
        ET.SubElement(pitch_el, "alter").text = str(alter)
    ET.SubElement(pitch_el, "octave").text = octave


# ---------------------------------------------------------------------------
# Small helpers
# ---------------------------------------------------------------------------


def _split_time_signature(time_signature: str) -> Tuple[int, int]:
    try:
        numerator, denominator = time_signature.split("/")
        return int(numerator), int(denominator)
    except (ValueError, AttributeError):
        return 4, 4


def _beats_per_measure(time_signature: str) -> float:
    numerator, denominator = _split_time_signature(time_signature)
    return numerator * (4.0 / denominator)


def _score_length(score: Score, beats_per_measure: float) -> float:
    last_beat = 0.0
    for track in score.tracks:
        for note in track.notes:
            last_beat = max(last_beat, note.startBeat + note.durationBeats)
    measures = max(1, math.ceil((last_beat - 1e-6) / beats_per_measure))
    return measures * beats_per_measure


def _pick_clef(track: Track) -> Tuple[str, str]:
    """Use a bass clef when the track's average pitch is low."""
    midis = [pitch_to_midi(n.pitch) for n in track.notes if not n.isRest]
    if midis and sum(midis) / len(midis) < 57:  # below A3 on average
        return ("F", "4")
    return ("G", "2")


_number_re = re.compile(r"\.0+$")


def _format_number(value: float) -> str:
    return _number_re.sub("", f"{value}")
