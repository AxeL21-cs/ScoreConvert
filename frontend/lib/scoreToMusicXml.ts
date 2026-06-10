/**
 * Client-side MusicXML (score-partwise 3.1) export.
 *
 * Mirrors /backend/app/musicxml_exporter.py so the export also works while
 * the backend is offline. Reuses the shared layout engine in scoreLayout.ts
 * for chords, rests, barline splits and ties.
 */

import { Measure, MeasureElement, layoutScore, pickClef } from "./scoreLayout";
import { Score } from "./scoreTypes";

/** Divisions per quarter note; 4 gives a sixteenth-note resolution. */
const DIVISIONS = 4;

const VEXFLOW_TO_XML_TYPE: Record<string, string> = {
  w: "whole",
  h: "half",
  q: "quarter",
  "8": "eighth",
  "16": "16th",
};

const KEY_TO_FIFTHS: Record<string, number> = {
  C: 0, G: 1, D: 2, A: 3, E: 4, B: 5, "F#": 6, "C#": 7,
  F: -1, Bb: -2, Eb: -3, Ab: -4, Db: -5, Gb: -6, Cb: -7,
};

const PITCH_RE = /^([A-Ga-g])([#b]{0,2})(-?\d+)$/;

export function scoreToMusicXml(score: Score): string {
  const tracks = score.tracks.length > 0
    ? score.tracks
    : [{ name: "Piano", instrument: "piano", notes: [] }];
  const layout = layoutScore({ ...score, tracks });
  const [numerator, denominator] = parseTimeSignature(score.timeSignature);

  const partListXml = tracks
    .map(
      (track, index) =>
        `    <score-part id="P${index + 1}">\n` +
        `      <part-name>${escapeXml(track.name)}</part-name>\n` +
        `    </score-part>`,
    )
    .join("\n");

  const partsXml = tracks
    .map((track, index) =>
      renderPart(layout[index], index, score, numerator, denominator, pickClef(track)),
    )
    .join("\n");

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 3.1 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">`,
    `<score-partwise version="3.1">`,
    `  <work>`,
    `    <work-title>${escapeXml(score.title)}</work-title>`,
    `  </work>`,
    `  <part-list>`,
    partListXml,
    `  </part-list>`,
    partsXml,
    `</score-partwise>`,
  ].join("\n");
}

function renderPart(
  measures: Measure[],
  partIndex: number,
  score: Score,
  numerator: number,
  denominator: number,
  clef: "treble" | "bass",
): string {
  const lines: string[] = [`  <part id="P${partIndex + 1}">`];

  measures.forEach((measure, measureIndex) => {
    lines.push(`    <measure number="${measureIndex + 1}">`);
    if (measureIndex === 0) {
      const fifths = KEY_TO_FIFTHS[score.keySignature] ?? 0;
      const [sign, line] = clef === "bass" ? ["F", "4"] : ["G", "2"];
      lines.push(
        `      <attributes>`,
        `        <divisions>${DIVISIONS}</divisions>`,
        `        <key><fifths>${fifths}</fifths></key>`,
        `        <time><beats>${numerator}</beats><beat-type>${denominator}</beat-type></time>`,
        `        <clef><sign>${sign}</sign><line>${line}</line></clef>`,
        `      </attributes>`,
        `      <direction placement="above">`,
        `        <direction-type>`,
        `          <metronome><beat-unit>quarter</beat-unit><per-minute>${score.tempo}</per-minute></metronome>`,
        `        </direction-type>`,
        `        <sound tempo="${score.tempo}"/>`,
        `      </direction>`,
      );
    }
    for (const element of measure.elements) {
      lines.push(renderElement(element));
    }
    lines.push(`    </measure>`);
  });

  lines.push(`  </part>`);
  return lines.join("\n");
}

function renderElement(element: MeasureElement): string {
  const duration = Math.max(1, Math.round(element.beats * DIVISIONS));
  const type = VEXFLOW_TO_XML_TYPE[element.vexflowDuration] ?? "quarter";
  const dot = element.dotted ? `        <dot/>\n` : "";

  if (element.isRest) {
    return (
      `      <note>\n` +
      `        <rest/>\n` +
      `        <duration>${duration}</duration>\n` +
      `        <type>${type}</type>\n${dot}` +
      `      </note>`
    );
  }

  return element.pitches
    .map((pitch, pitchIndex) => {
      const chordTag = pitchIndex > 0 ? `        <chord/>\n` : "";
      const tieTags =
        (element.tieToNext ? `        <tie type="start"/>\n` : "") +
        (element.tieFromPrevious ? `        <tie type="stop"/>\n` : "");
      const tiedNotations =
        element.tieToNext || element.tieFromPrevious
          ? `        <notations>\n` +
            (element.tieFromPrevious ? `          <tied type="stop"/>\n` : "") +
            (element.tieToNext ? `          <tied type="start"/>\n` : "") +
            `        </notations>\n`
          : "";
      return (
        `      <note>\n` +
        chordTag +
        renderPitch(pitch) +
        `        <duration>${duration}</duration>\n` +
        tieTags +
        `        <type>${type}</type>\n${dot}` +
        tiedNotations +
        `      </note>`
      );
    })
    .join("\n");
}

function renderPitch(pitch: string): string {
  const match = PITCH_RE.exec(pitch.trim());
  if (!match) throw new Error(`Invalid pitch name: ${pitch}`);
  const [, step, accidental, octave] = match;
  const alter =
    (accidental.match(/#/g) ?? []).length - (accidental.match(/b/g) ?? []).length;
  const alterTag = alter !== 0 ? `          <alter>${alter}</alter>\n` : "";
  return (
    `        <pitch>\n` +
    `          <step>${step.toUpperCase()}</step>\n` +
    alterTag +
    `          <octave>${octave}</octave>\n` +
    `        </pitch>\n`
  );
}

function parseTimeSignature(timeSignature: string): [number, number] {
  const [numerator, denominator] = timeSignature
    .split("/")
    .map((part) => parseInt(part, 10));
  if (!numerator || !denominator) return [4, 4];
  return [numerator, denominator];
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}
