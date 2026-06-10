"use client";

/**
 * Renders the score as engraved sheet music using VexFlow.
 *
 * Interaction model (inspired by Flat.io / MuseScore):
 * - Click a note head to select it (blue). The toolbar then operates on it.
 * - In note-input mode, a ghost note follows the cursor over the staff,
 *   snapped to the pitch line and the sixteenth-note grid; clicking places
 *   a note there. Clicking a beat where a note already starts builds a chord.
 * - Notes currently sounding during playback are highlighted in green.
 *
 * The component never mutates the score: it derives measures from the
 * structured model via the shared layout engine (lib/scoreLayout.ts) and
 * reports user intent through callbacks.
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
import { NoteRef, QUANT, Score, beatsPerMeasure } from "@/lib/scoreTypes";

interface ScoreViewerProps {
  score: Score;
  selectedNote: NoteRef | null;
  playingNotes: NoteRef[];
  inputMode: boolean;
  inputAccidental: string;
  onSelectNote: (ref: NoteRef | null) => void;
  onAddNoteAt: (trackIndex: number, startBeat: number, pitch: string) => void;
}

const MEASURES_PER_LINE = 4;
const MEASURE_WIDTH = 260;
const FIRST_MEASURE_EXTRA = 70; // room for clef + key + time signature
const STAVE_HEIGHT = 110;
const LINE_GAP = 30;
const LEFT_MARGIN = 16;
const TOP_MARGIN = 24;

const SELECTED_STYLE = { fillStyle: "#2563eb", strokeStyle: "#2563eb" };
const PLAYING_STYLE = { fillStyle: "#16a34a", strokeStyle: "#16a34a" };

const LETTERS = ["C", "D", "E", "F", "G", "A", "B"];
// Diatonic index of the TOP staff line (line 0): F5 for treble, A3 for bass.
const LINE_ZERO_DIATONIC = { treble: 5 * 7 + 3, bass: 3 * 7 + 5 };

interface RenderedNote {
  staveNote: StaveNote;
  element: MeasureElement;
  line: number;
}

/** Geometry of one drawn measure-stave, for mouse -> music mapping. */
interface StaveZone {
  trackIndex: number;
  measureIndex: number;
  clef: "treble" | "bass";
  topY: number; // y of staff line 0
  bottomY: number; // y of staff line 4
  x: number;
  width: number;
  noteStartX: number;
  noteEndX: number;
}

export default function ScoreViewer({
  score,
  selectedNote,
  playingNotes,
  inputMode,
  inputAccidental,
  onSelectNote,
  onAddNoteAt,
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
    const staveZones: StaveZone[] = [];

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
          if (trackIndex === 0 && measureIndex > 0) {
            stave.setMeasure(measureIndex + 1); // measure number at line starts
          }
        }
        stave.setContext(context).draw();

        staveZones.push({
          trackIndex,
          measureIndex,
          clef,
          topY: stave.getYForLine(0),
          bottomY: stave.getYForLine(4),
          x,
          width,
          noteStartX: stave.getNoteStartX(),
          noteEndX: stave.getNoteEndX(),
        });

        const staveNotes = measure.elements.map((element) =>
          buildStaveNote(element, clef, trackIndex, selectedNote, playingNotes),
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

    const svg = container.querySelector("svg");
    if (!svg) return;

    // ----------------------------------------------------------------
    // Note input mode: ghost preview + click-to-place
    // ----------------------------------------------------------------

    const cleanups: (() => void)[] = [];

    if (inputMode) {
      svg.classList.add("input-mode");
      const ghost = createGhost(svg);

      const locate = (event: MouseEvent) => {
        const rect = svg.getBoundingClientRect();
        const px = event.clientX - rect.left;
        const py = event.clientY - rect.top;
        const zone = staveZones.find(
          (z) =>
            px >= z.x &&
            px <= z.x + z.width &&
            py >= z.topY - 28 &&
            py <= z.bottomY + 28,
        );
        if (!zone) return null;

        const halfStep = (zone.bottomY - zone.topY) / 8;
        const steps = Math.round((py - zone.topY) / halfStep);
        const diatonic = LINE_ZERO_DIATONIC[zone.clef] - steps;
        if (diatonic < 7 || diatonic > 7 * 8) return null; // C1..C8 guard
        const letter = LETTERS[((diatonic % 7) + 7) % 7];
        const octave = Math.floor(diatonic / 7);
        const pitch = `${letter}${inputAccidental}${octave}`;

        const span = zone.noteEndX - zone.noteStartX;
        const frac = Math.min(
          Math.max((px - zone.noteStartX) / span, 0),
          0.999,
        );
        const slots = measureBeats / QUANT;
        const slot = Math.floor(frac * slots);
        const beatInMeasure = slot * QUANT;
        const ghostX = zone.noteStartX + (slot / slots) * span + 6;
        const ghostY = zone.topY + steps * halfStep;
        return {
          zone,
          pitch,
          startBeat: zone.measureIndex * measureBeats + beatInMeasure,
          ghostX,
          ghostY,
        };
      };

      const handleMove = (event: MouseEvent) => {
        const hit = locate(event);
        if (!hit) {
          ghost.group.setAttribute("visibility", "hidden");
          return;
        }
        ghost.group.setAttribute("visibility", "visible");
        ghost.head.setAttribute("cx", String(hit.ghostX));
        ghost.head.setAttribute("cy", String(hit.ghostY));
        ghost.head.setAttribute(
          "transform",
          `rotate(-20 ${hit.ghostX} ${hit.ghostY})`,
        );
        ghost.label.setAttribute("x", String(hit.ghostX));
        ghost.label.setAttribute("y", String(hit.ghostY - 14));
        ghost.label.textContent = hit.pitch;
      };

      const handleLeave = () => ghost.group.setAttribute("visibility", "hidden");

      const handleClick = (event: MouseEvent) => {
        const hit = locate(event);
        if (hit) onAddNoteAt(hit.zone.trackIndex, hit.startBeat, hit.pitch);
      };

      svg.addEventListener("mousemove", handleMove);
      svg.addEventListener("mouseleave", handleLeave);
      svg.addEventListener("click", handleClick);
      cleanups.push(() => {
        svg.removeEventListener("mousemove", handleMove);
        svg.removeEventListener("mouseleave", handleLeave);
        svg.removeEventListener("click", handleClick);
      });
    } else {
      // Clicking empty space clears the selection.
      const handleBackgroundClick = (event: MouseEvent) => {
        if (event.target === svg) onSelectNote(null);
      };
      svg.addEventListener("click", handleBackgroundClick);
      cleanups.push(() => svg.removeEventListener("click", handleBackgroundClick));
    }

    return () => cleanups.forEach((fn) => fn());
  }, [
    score,
    selectedNote,
    playingNotes,
    inputMode,
    inputAccidental,
    onSelectNote,
    onAddNoteAt,
  ]);

  return (
    <div
      className={`score-viewer-canvas ${inputMode ? "score-viewer-input" : ""}`}
      ref={containerRef}
    />
  );
}

// ---------------------------------------------------------------------------
// VexFlow note construction
// ---------------------------------------------------------------------------

function buildStaveNote(
  element: MeasureElement,
  clef: "treble" | "bass",
  trackIndex: number,
  selectedNote: NoteRef | null,
  playingNotes: NoteRef[],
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

  const matches = (ref: NoteRef) =>
    ref.trackIndex === trackIndex && element.noteIndexes.includes(ref.noteIndex);
  const isPlaying = playingNotes.some(matches);
  const isSelected = selectedNote !== null && matches(selectedNote);
  if (isPlaying) {
    staveNote.setStyle(PLAYING_STYLE);
  } else if (isSelected) {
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

    svgElement.classList.add("note-hit");
    svgElement.addEventListener("click", (event) => {
      event.stopPropagation();
      onSelectNote({ trackIndex, noteIndex: element.noteIndexes[0] });
    });
  }
}

/** Translucent preview note that follows the cursor in input mode. */
function createGhost(svg: SVGElement) {
  const ns = "http://www.w3.org/2000/svg";
  const group = document.createElementNS(ns, "g");
  group.setAttribute("visibility", "hidden");
  group.style.pointerEvents = "none";

  const head = document.createElementNS(ns, "ellipse");
  head.setAttribute("rx", "6.2");
  head.setAttribute("ry", "4.6");
  head.setAttribute("fill", "rgba(37, 99, 235, 0.55)");

  const label = document.createElementNS(ns, "text");
  label.setAttribute("text-anchor", "middle");
  label.setAttribute("font-size", "11");
  label.setAttribute("font-family", "system-ui, sans-serif");
  label.setAttribute("fill", "#2563eb");
  label.setAttribute("font-weight", "600");

  group.appendChild(head);
  group.appendChild(label);
  svg.appendChild(group);
  return { group, head, label };
}
