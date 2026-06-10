/**
 * Local persistence (browser localStorage).
 *
 * The MVP stores scores client-side only; swapping this module for API calls
 * is the intended path once a database is added (see /docs/roadmap.md).
 */

import { Score } from "./scoreTypes";

const STORAGE_KEY = "music-sheet-editor.scores";

interface SavedEntry {
  score: Score;
  savedAt: string; // ISO timestamp
}

type SavedScores = Record<string, SavedEntry>;

function readAll(): SavedScores {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as SavedScores) : {};
  } catch {
    return {};
  }
}

function writeAll(scores: SavedScores): void {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(scores));
}

export interface SavedScoreInfo {
  name: string;
  savedAt: string;
}

export function listSavedScores(): SavedScoreInfo[] {
  return Object.entries(readAll())
    .map(([name, entry]) => ({ name, savedAt: entry.savedAt }))
    .sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}

export function saveScoreLocally(name: string, score: Score): void {
  const scores = readAll();
  scores[name] = { score, savedAt: new Date().toISOString() };
  writeAll(scores);
}

export function loadScoreLocally(name: string): Score | null {
  return readAll()[name]?.score ?? null;
}

export function deleteScoreLocally(name: string): void {
  const scores = readAll();
  delete scores[name];
  writeAll(scores);
}
