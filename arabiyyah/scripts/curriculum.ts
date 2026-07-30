#!/usr/bin/env tsx
/**
 * Curriculum CLI.
 *
 *   npm run curriculum:validate            check every book under content/
 *   npm run curriculum:stats               coverage report per lesson
 *   npm run curriculum:ingest -- <bundle>  transcription bundle -> lesson JSON
 *
 * `validate` exits non-zero on any error, so it can gate CI and deploys.
 */

import fs from "node:fs";
import path from "node:path";

import { ingestBundle, TranscriptionBundleSchema, formatNotes } from "../src/lib/curriculum/ingest";
import { validateCurriculum, formatIssues, type RawBookInput } from "../src/lib/curriculum/validate";

const CONTENT_ROOT = path.join(process.cwd(), "content", "books");

function readBooks(): RawBookInput[] {
  if (!fs.existsSync(CONTENT_ROOT)) {
    console.error(`No content directory at ${CONTENT_ROOT}`);
    process.exit(1);
  }

  return fs
    .readdirSync(CONTENT_ROOT, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .flatMap((dir) => {
      const bookFile = path.join(CONTENT_ROOT, dir.name, "book.json");
      if (!fs.existsSync(bookFile)) return [];

      const lessonsDir = path.join(CONTENT_ROOT, dir.name, "lessons");
      const lessonFiles = fs.existsSync(lessonsDir)
        ? fs.readdirSync(lessonsDir).filter((f) => f.endsWith(".json")).sort()
        : [];

      return [
        {
          source: `${dir.name}/book.json`,
          book: JSON.parse(fs.readFileSync(bookFile, "utf8")),
          lessons: lessonFiles.map((f) => ({
            source: `${dir.name}/lessons/${f}`,
            data: JSON.parse(fs.readFileSync(path.join(lessonsDir, f), "utf8")),
          })),
        },
      ];
    });
}

function commandValidate(): void {
  const result = validateCurriculum(readBooks());
  const errors = result.issues.filter((i) => i.severity === "error");
  const warnings = result.issues.filter((i) => i.severity === "warning");

  console.log(formatIssues(result.issues));
  console.log("");
  console.log(
    `${result.curriculum.books.length} book(s), ` +
      `${result.curriculum.books.reduce((n, b) => n + b.lessons.length, 0)} lesson(s), ` +
      `${errors.length} error(s), ${warnings.length} warning(s).`,
  );

  process.exit(result.ok ? 0 : 1);
}

function commandStats(): void {
  const { curriculum, ok } = validateCurriculum(readBooks());

  for (const { book, lessons } of curriculum.books) {
    console.log(`\n${book.title.english} — ${book.volume} (${book.id})`);
    console.log("─".repeat(78));
    console.log(
      ["#".padEnd(4), "Lesson".padEnd(30), "Pages".padEnd(10), "Vocab".padEnd(7), "Gram".padEnd(6), "Conv".padEnd(6), "Exer".padEnd(6), "Source"].join(""),
    );

    let vocab = 0;
    let grammar = 0;
    let exercises = 0;
    const statuses = new Map<string, number>();

    for (const lesson of lessons) {
      vocab += lesson.vocabulary.length;
      grammar += lesson.grammar.length;
      exercises += lesson.exercises.length;
      statuses.set(lesson.sourceStatus, (statuses.get(lesson.sourceStatus) ?? 0) + 1);

      const pages = lesson.pages.end ? `${lesson.pages.start}–${lesson.pages.end}` : `${lesson.pages.start}`;
      console.log(
        [
          String(lesson.order).padEnd(4),
          lesson.title.english.slice(0, 29).padEnd(30),
          pages.padEnd(10),
          String(lesson.vocabulary.length).padEnd(7),
          String(lesson.grammar.length).padEnd(6),
          String(lesson.conversations.length).padEnd(6),
          String(lesson.exercises.length).padEnd(6),
          lesson.sourceStatus,
        ].join(""),
      );
    }

    console.log("─".repeat(78));
    console.log(`Totals: ${vocab} words, ${grammar} rules, ${exercises} exercises`);
    console.log(
      `Provenance: ${[...statuses.entries()].map(([status, n]) => `${n} ${status}`).join(", ")}`,
    );

    const placeholders = statuses.get("placeholder") ?? 0;
    if (placeholders > 0) {
      console.log(
        `\n⚠  ${placeholders} lesson(s) are PLACEHOLDER content, not transcribed from the book.\n` +
          `   Run the ingestion pipeline against a real transcription before teaching from this.`,
      );
    }
  }

  process.exit(ok ? 0 : 1);
}

function commandIngest(bundlePath: string | undefined): void {
  if (!bundlePath) {
    console.error("Usage: npm run curriculum:ingest -- <bundle.json> [--out <dir>]");
    process.exit(1);
  }

  const outFlag = process.argv.indexOf("--out");
  const outDir =
    outFlag !== -1 ? process.argv[outFlag + 1] : path.join(CONTENT_ROOT, "ingested", "lessons");

  const raw = JSON.parse(fs.readFileSync(bundlePath, "utf8"));
  const bundle = TranscriptionBundleSchema.safeParse(raw);

  if (!bundle.success) {
    console.error("The transcription bundle does not match the expected format:\n");
    for (const issue of bundle.error.issues) {
      console.error(`  ${issue.path.join(".")}: ${issue.message}`);
    }
    process.exit(1);
  }

  const result = ingestBundle(bundle.data);
  console.log(formatNotes(result.notes));
  console.log("");

  if (!result.ok) {
    console.error(`Ingestion failed: ${result.notes.filter((n) => n.severity === "error").length} error(s). Nothing written.`);
    process.exit(1);
  }

  if (!outDir) {
    console.error("No output directory resolved.");
    process.exit(1);
  }

  fs.mkdirSync(outDir, { recursive: true });
  for (const lesson of result.lessons) {
    const file = path.join(outDir, `${String(lesson.order).padStart(2, "0")}-${lesson.slug}.json`);
    fs.writeFileSync(file, `${JSON.stringify(lesson, null, 2)}\n`, "utf8");
    console.log(`wrote ${file}`);
  }

  console.log(
    `\n${result.lessons.length} lesson(s) written as "${bundle.data.sourceStatus}".\n` +
      `Next: a second reader checks each file against the book and promotes sourceStatus to "verified".`,
  );
}

const [, , command, ...rest] = process.argv;

switch (command) {
  case "validate":
    commandValidate();
    break;
  case "stats":
    commandStats();
    break;
  case "ingest":
    commandIngest(rest.find((arg) => !arg.startsWith("--")));
    break;
  default:
    console.error(`Unknown command "${command ?? ""}".\n`);
    console.error("Commands: validate | stats | ingest <bundle.json> [--out <dir>]");
    process.exit(1);
}
