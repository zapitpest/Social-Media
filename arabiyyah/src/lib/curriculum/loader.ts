import "server-only";

import fs from "node:fs";
import path from "node:path";

import { validateCurriculum, type RawBookInput, type ValidationResult } from "./validate";

/**
 * Reads the curriculum off disk and validates it.
 *
 * The curriculum is immutable for the lifetime of a deployment, so it is parsed
 * once and memoised. Keeping it in files rather than the database means the
 * book and the code are versioned together — a curriculum fix is a reviewable
 * pull request, not an untracked row edit.
 */

const CONTENT_ROOT = path.join(process.cwd(), "content", "books");

let cached: ValidationResult | null = null;

function readJson(file: string): unknown {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function enabledBookIds(): string[] | null {
  const raw = process.env.ENABLED_BOOKS?.trim();
  if (!raw) return null;
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function readBookInputs(): RawBookInput[] {
  if (!fs.existsSync(CONTENT_ROOT)) return [];

  const allowed = enabledBookIds();
  const inputs: RawBookInput[] = [];

  for (const dir of fs.readdirSync(CONTENT_ROOT, { withFileTypes: true })) {
    if (!dir.isDirectory()) continue;
    if (allowed && !allowed.includes(dir.name)) continue;

    const bookDir = path.join(CONTENT_ROOT, dir.name);
    const bookFile = path.join(bookDir, "book.json");
    if (!fs.existsSync(bookFile)) continue;

    const lessonsDir = path.join(bookDir, "lessons");
    const lessonFiles = fs.existsSync(lessonsDir)
      ? fs
          .readdirSync(lessonsDir)
          .filter((f) => f.endsWith(".json"))
          .sort()
      : [];

    inputs.push({
      source: `${dir.name}/book.json`,
      book: readJson(bookFile),
      lessons: lessonFiles.map((f) => ({
        source: `${dir.name}/lessons/${f}`,
        data: readJson(path.join(lessonsDir, f)),
      })),
    });
  }

  return inputs;
}

/** Load and validate the curriculum, memoised per process. */
export function loadCurriculum(): ValidationResult {
  if (cached) return cached;
  cached = validateCurriculum(readBookInputs());

  if (!cached.ok) {
    // Surface loudly in server logs — the app degrades to whatever validated,
    // but a curriculum error is always a deploy-blocking bug.
    const errors = cached.issues.filter((i) => i.severity === "error");
    console.error(
      `[curriculum] ${errors.length} validation error(s); affected content is unavailable:\n` +
        errors.map((e) => `  ${e.location}: ${e.message}`).join("\n"),
    );
  }

  return cached;
}

/** Test/CLI hook: drop the memoised curriculum. */
export function clearCurriculumCache(): void {
  cached = null;
}

/** Read raw inputs without validating. Used by the ingestion CLI. */
export function readRawCurriculum(): RawBookInput[] {
  return readBookInputs();
}
