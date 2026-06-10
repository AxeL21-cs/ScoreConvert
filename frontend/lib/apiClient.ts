/**
 * Thin client for the FastAPI backend.
 *
 * Set NEXT_PUBLIC_API_BASE to point at a non-default backend location;
 * it defaults to the local dev server started with
 * `uvicorn app.main:app --reload --port 8000`.
 */

import { Score } from "./scoreTypes";

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE?.replace(/\/$/, "") ?? "http://localhost:8000";

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function raiseForStatus(response: Response): Promise<void> {
  if (response.ok) return;
  let detail = `${response.status} ${response.statusText}`;
  try {
    const body = await response.json();
    if (typeof body?.detail === "string") detail = body.detail;
  } catch {
    // Non-JSON error body - keep the status text.
  }
  throw new ApiError(detail, response.status);
}

export async function checkBackendHealth(): Promise<boolean> {
  try {
    const response = await fetch(`${API_BASE}/api/health`, { cache: "no-store" });
    return response.ok;
  } catch {
    return false;
  }
}

/** Upload a .mid/.midi file; the backend returns the parsed Score JSON. */
export async function importMidiFile(file: File): Promise<Score> {
  const formData = new FormData();
  formData.append("file", file);
  const response = await fetch(`${API_BASE}/api/midi/import`, {
    method: "POST",
    body: formData,
  });
  await raiseForStatus(response);
  return (await response.json()) as Score;
}

/** Ask the backend to render the score as a MIDI file and download it. */
export async function exportScoreAsMidi(score: Score): Promise<Blob> {
  const response = await fetch(`${API_BASE}/api/export/midi`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(score),
  });
  await raiseForStatus(response);
  return response.blob();
}

/** Ask the backend to render the score as MusicXML. */
export async function exportScoreAsMusicXml(score: Score): Promise<Blob> {
  const response = await fetch(`${API_BASE}/api/export/musicxml`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(score),
  });
  await raiseForStatus(response);
  return response.blob();
}

/** Trigger a browser download for a blob. */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export function safeFilename(title: string, extension: string): string {
  const stem = title.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^_+|_+$/g, "");
  return `${stem || "score"}.${extension}`;
}
