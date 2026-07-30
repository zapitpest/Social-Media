import fs from "node:fs";
import path from "node:path";

import { validateCurriculum, type RawBookInput } from "@/lib/curriculum/validate";
import type { Curriculum, Exercise, Lesson, VocabularyEntry } from "@/lib/curriculum/schema";

/** Read the curriculum that actually ships, for integration tests. */
export function loadShippedCurriculum(): Curriculum {
  const root = path.join(process.cwd(), "content", "books");
  const inputs: RawBookInput[] = fs
    .readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((dir) => {
      const lessonsDir = path.join(root, dir.name, "lessons");
      return {
        source: dir.name,
        book: JSON.parse(fs.readFileSync(path.join(root, dir.name, "book.json"), "utf8")),
        lessons: fs
          .readdirSync(lessonsDir)
          .filter((f) => f.endsWith(".json"))
          .sort()
          .map((f) => ({
            source: `${dir.name}/${f}`,
            data: JSON.parse(fs.readFileSync(path.join(lessonsDir, f), "utf8")),
          })),
      };
    });

  const result = validateCurriculum(inputs);
  if (!result.ok) {
    throw new Error(`Shipped curriculum is invalid:\n${JSON.stringify(result.issues, null, 2)}`);
  }
  return result.curriculum;
}

// ---------------------------------------------------------------------------
// Synthetic fixtures, for tests that need precise control over the data
// ---------------------------------------------------------------------------

export function makeVocab(overrides: Partial<VocabularyEntry> & { id: string }): VocabularyEntry {
  return {
    arabic: "كتاب",
    harakat: "كِتَابٌ",
    transliteration: "kitābun",
    english: "book",
    partOfSpeech: "noun",
    related: [],
    page: { start: 1 },
    tags: [],
    sourceStatus: "placeholder",
    ...overrides,
  };
}

export function makeExercise(overrides: Partial<Exercise> & { id: string }): Exercise {
  return {
    kind: "translate-to-arabic",
    skill: "vocabulary",
    difficulty: 1,
    hints: [],
    targets: [],
    page: { start: 1 },
    sourceStatus: "placeholder",
    prompt: "book",
    answer: { accepted: ["كِتَابٌ"], canonical: "كِتَابٌ" },
    ...overrides,
  } as Exercise;
}

export function makeLesson(overrides: Partial<Lesson> & { id: string; order: number }): Lesson {
  return {
    bookId: "test-book",
    unitId: "test-book.u1",
    chapter: "Unit 1",
    slug: `lesson-${overrides.order}`,
    title: { arabic: "درس", english: "Lesson" },
    pages: { start: overrides.order, end: overrides.order },
    objectives: ["Learn something."],
    estimatedMinutes: 20,
    difficulty: 1,
    prerequisites: [],
    introduction: ["Some teaching text."],
    vocabulary: [],
    grammar: [],
    conversations: [],
    exercises: [],
    quiz: [],
    homework: [],
    sourceStatus: "placeholder",
    reviewNotes: [],
    ...overrides,
  };
}

export function makeCurriculum(lessons: Lesson[]): Curriculum {
  return {
    books: [
      {
        book: {
          id: "test-book",
          title: { arabic: "كتاب", english: "Test Book" },
          volume: "Book 1",
          level: "beginner",
          publisher: "Test",
          totalPages: 100,
          units: [
            {
              id: "test-book.u1",
              order: 1,
              title: { arabic: "وحدة", english: "Unit One" },
              description: "A unit.",
            },
          ],
        },
        lessons: [...lessons].sort((a, b) => a.order - b.order),
      },
    ],
  };
}
