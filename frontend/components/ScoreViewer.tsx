"use client";

/**
 * Renders the score as engraved sheet music using VexFlow.
 *
 * The component never mutates the score: it derives measures from the
 * structured model via the shared layout engine (lib/scoreLayout.ts), draws
 * them into an SVG, and reports clicks on note heads through onSelectNote
 * so the editor panel can act on the underlying model data.
 */

import { useEffect, useRef } from "react";
import {
  Accidental,
  Beam,
  Dot,
  Formatter,
  Renderer,
  Stave,
  StaveNote,
  StaveTie,
  Voice,
} from "vexflow";

import { MeasureElement, layoutScore, pickClef } from "@/lib/scoreLayout";
import { NoteRef, Score, beatsPerMeasure } from "@/lib/scoreTypes";

interface ScoreViewerProps {
  score: Score;
  selectedNote: NoteRef | null;
  onSelectNote: (ref: NoteRef | null) => void;
}

const MEASURES_PER_LINE = 4;
const MEASURE_WIDTH = 280;
const FIRST_MEASURE_EXTRA = 70; // room for clef + key + time signature
const STAVE_HEIGHT = 110;
const LINE_GAP = 30;
const LEFT_MARGIN = 20;
const TOP_MARGIN = 30;

const SELECTED_STYLE = { fillStyle: "#2563eb", strokeStyle: "#2563eb" };

interface RenderedNote {
  staveNote: StaveNote;
  element: MeasureElement;
  line: number;
}

export default function ScoreViewer({
  score,
  selectedNote,
  onSelectNote,
}: ScoreViewerProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    container.innerHTML = "";

    const measureBeats = beatsPerMeasure(score.timeSignature);
    const trackMeasures = layoutScore(score);
    const measureCount = trackMeasures[0]?.length ?? 0;
    if (measureCount === 0) return;

    const lineCount = Math.ceil(measureCount / MEASURES_PER_LINE);
    const trackCount = score.tracks.length;
    const systemHeight = trackCount * STAVE_HEIGHT + LINE_GAP;
    const totalWidth =
      LEFT_MARGIN * 2 +
      FIRST_MEASURE_EXTRA +
      MEASURE_WIDTH * Math.min(MEASURES_PER_LINE, measureCount);
    const totalHeight = TOP_MARGIN + lineCount * systemHeight;

    const renderer = new Renderer(container, Renderer.Backends.SVG);
    renderer.resize(totalWidth, totalHeight);
    const context = renderer.getContext();

    score.tracks.forEach((track, trackIndex) => {
      const clef = pickClef(track);
      const measures = trackMeasures[trackIndex];
      const rendered: RenderedNote[] = [];

      measures.forEach((measure, measureIndex) => {
        const line = Math.floor(measureIndex / MEASURES_PER_LINE);
        const positionInLine = measureIndex % MEASURES_PER_LINE;
        const isLineStart = positionInLine === 0;

        const x =
          LEFT_MARGIN +
          positionInLine * MEASURE_WIDTH +
          (isLineStart ? 0 : FIRST_MEASURE_EXTRA);
        const y = TOP_MARGIN + line * systemHeight + trackIndex * STAVE_HEIGHT;
        const width = MEASURE_WIDTH + (isLineStart ? FIRST_MEASURE_EXTRA : 0);

        const stave = new Stave(x, y, width);
        if (isLineStart) {
          stave.addClef(clef);
          if (measureIndex === 0) {
            stave.addKeySignature(score.keySignature || "C");
            stave.addTimeSignature(score.timeSignature || "4/4");
          }
        }
        stave.setContext(context).draw();

        const staveNotes = measure.elements.map((element) =>
          buildStaveNote(element, clef, trackIndex, selectedNote),
        );

        if (staveNotes.length === 0) return;

        const beams = Beam.generateBeams(staveNotes);
        const voice = new Voice({
          num_beats: measureBeats,
          beat_value: 4,
        }).setMode(Voice.Mode.SOFT);
        voice.addTickables(staveNotes);
        new Formatter()
          .joinVoices([voice])
          .format([voice], width - (isLineStart ? FIRST_MEASURE_EXTRA + 30 : 40));
        voice.draw(context, stave);
        beams.forEach((beam) => beam.setContext(context).draw());

        measure.elements.forEach((element, i) => {
          rendered.push({ staveNote: staveNotes[i], element, line });
        });
      });

      drawTies(context, rendered);
      attachClickHandlers(rendered, trackIndex, onSelectNote);
    });

    // Clicking empty space clears the selection.
    const handleBackgroundClick = (event: MouseEvent) => {
      if (event.target === container.querySelector("svg")) onSelectNote(null);
    };
    container.addEventListener("click", handleBackgroundClick);
    return () => container.removeEventListener("click", handleBackgroundClick);
  }, [score, selectedNote, onSelectNote]);

  return (
    <div className="score-viewer">
      <div ref={containerRef} className="score-viewer-canvas" />
      <p className="score-viewer-hint">
        Click a note to select it, then edit it in the panel below.
      </p>
    </div>
  );
}

function buildStaveNote(
  element: MeasureElement,
  clef: "treble" | "bass",
  trackIndex: number,
  selectedNote: NoteRef | null,
): StaveNote {
  const isRest = element.isRest;
  const keys = isRest
    ? [clef === "bass" ? "d/3" : "b/4"]
    : element.pitches.map(pitchToVexflowKey);
  const duration = element.vexflowDuration + (isRest ? "r" : "");

  const staveNote = new StaveNote({ keys, duration, clef, auto_stem: true });

  if (!isRest) {
    element.pitches.forEach((pitch, keyIndex) => {
      const accidental = extractAccidental(pitch);
      if (accidental) {
        staveNote.addModifier(new Accidental(accidental), keyIndex);
      }
    });
  }
  if (element.dotted) {
    Dot.buildAndAttach([staveNote], { all: true });
  }

  const isSelected =
    selectedNote !== null &&
    selectedNote.trackIndex === trackIndex &&
    element.noteIndexes.includes(selectedNote.noteIndex);
  if (isSelected) {
    staveNote.setStyle(SELECTED_STYLE);
  }
  return staveNote;
}

/** "C#4" -> "c#/4" (VexFlow key syntax). */
function pitchToVexflowKey(pitch: string): string {
  const match = /^([A-Ga-g])([#b]{0,2})(-?\d+)$/.exec(pitch.trim());
  if (!match) throw new Error(`Invalid pitch name: ${pitch}`);
  const [, step, accidental, octave] = match;
  return `${step.toLowerCase()}${accidental}/${octave}`;
}

function extractAccidental(pitch: string): string | null {
  const match = /^[A-Ga-g]([#b]{1,2})/.exec(pitch.trim());
  return match ? match[1] : null;
}

/** Draw ties between fragments of notes that were split at barlines. */
function drawTies(
  context: ReturnType<Renderer["getContext"]>,
  rendered: RenderedNote[],
) {
  for (let i = 0; i < rendered.length - 1; i += 1) {
    const current = rendered[i];
    const next = rendered[i + 1];
    if (!current.element.tieToNext || current.element.isRest) continue;

    const indices = current.element.pitches.map((_, index) => index);
    if (current.line === next.line) {
      new StaveTie({
        first_note: current.staveNote,
        last_note: next.staveNote,
        first_indices: indices,
        last_indices: indices,
      })
        .setContext(context)
        .draw();
    } else {
      // Tie across a line break: draw the two hanging halves.
      new StaveTie({ first_note: current.staveNote, first_indices: indices })
        .setContext(context)
        .draw();
      new StaveTie({ last_note: next.staveNote, last_indices: indices })
        .setContext(context)
        .draw();
    }
  }
}

/** Make every drawn note clickable so users can select it for editing. */
function attachClickHandlers(
  rendered: RenderedNote[],
  trackIndex: number,
  onSelectNote: (ref: NoteRef | null) => void,
) {
  for (const { staveNote, element } of rendered) {
    if (element.isRest || element.noteIndexes.length === 0) continue;
    const svgElement = staveNote.getSVGElement();
    if (!svgElement) continue;

    // SVG groups only receive clicks on painted children, so add an
    // invisible rectangle over the note's bounding box as a fat hit area.
    const bounds = staveNote.getBoundingBox();
    if (bounds) {
      const hitArea = document.createElementNS(
        "http://www.w3.org/2000/svg",
        "rect",
      );
      const padding = 4;
      hitArea.setAttribute("x", String(bounds.getX() - padding));
      hitArea.setAttribute("y", String(bounds.getY() - padding));
      hitArea.setAttribute("width", String(bounds.getW() + padding * 2));
      hitArea.setAttribute("height", String(bounds.getH() + padding * 2));
      hitArea.setAttribute("fill", "transparent");
      hitArea.setAttribute("stroke", "none");
      hitArea.style.pointerEvents = "all";
      svgElement.appendChild(hitArea);
    }

    svgElement.style.cursor = "pointer";
    svgElement.addEventListener("click", (event) => {
      event.stopPropagation();
      onSelectNote({ trackIndex, noteIndex: element.noteIndexes[0] });
    });
  }
}
