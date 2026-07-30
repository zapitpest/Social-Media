import { describe, expect, it } from "vitest";

import { validateCurriculum, type RawBookInput } from "@/lib/curriculum/validate";
import { searchCurriculum, searchByPage } from "@/lib/curriculum/search";
import { resolveExercises, citeLesson, getUnitLessons } from "@/lib/curriculum/queries";
import { ingestBundle, TranscriptionBundleSchema } from "@/lib/curriculum/ingest";

import { loadShippedCurriculum, makeExercise, makeLesson, makeVocab } from "./helpers/curriculum";

const book = {
  id: "b1",
  title: { arabic: "كتاب", english: "Book" },
  volume: "Book 1",
  level: "beginner",
  publisher: "Test",
  totalPages: 50,
  units: [
    { id: "b1.u1", order: 1, title: { arabic: "و", english: "Unit" }, description: "A unit." },
  ],
};

function validate(lessons: unknown[], bookOverride: unknown = book) {
  const input: RawBookInput = {
    source: "b1/book.json",
    book: bookOverride,
    lessons: lessons.map((data, i) => ({ source: `b1/lessons/l${i}.json`, data })),
  };
  return validateCurriculum([input]);
}

const goodLesson = {
  ...makeLesson({ id: "b1.l1", order: 1 }),
  bookId: "b1",
  unitId: "b1.u1",
  vocabulary: [makeVocab({ id: "b1.l1.v.a" })],
  exercises: [makeExercise({ id: "b1.l1.e.1" })],
  quiz: ["b1.l1.e.1"],
};

describe("validateCurriculum", () => {
  it("accepts a coherent book", () => {
    const result = validate([goodLesson]);
    expect(result.ok).toBe(true);
    expect(result.curriculum.books[0]?.lessons).toHaveLength(1);
  });

  it("rejects a lesson whose bookId does not match its folder", () => {
    const result = validate([{ ...goodLesson, bookId: "other" }]);
    expect(result.ok).toBe(false);
    expect(result.issues.some((i) => i.message.includes("lesson claims book"))).toBe(true);
  });

  it("rejects an unknown unit", () => {
    const result = validate([{ ...goodLesson, unitId: "b1.u9" }]);
    expect(result.issues.some((i) => i.message.includes("unknown unit"))).toBe(true);
  });

  it("rejects duplicate ids across lessons", () => {
    const other = { ...goodLesson, id: "b1.l2", order: 2, slug: "lesson-2" };
    const result = validate([goodLesson, other]);
    expect(result.ok).toBe(false);
    expect(result.issues.some((i) => i.message.includes("duplicate id"))).toBe(true);
  });

  it("rejects two lessons claiming the same position in the book", () => {
    const clash = { ...goodLesson, id: "b1.l2", slug: "lesson-2", vocabulary: [], exercises: [], quiz: [] };
    const result = validate([goodLesson, clash]);
    expect(result.issues.some((i) => i.message.includes("shared by"))).toBe(true);
  });

  it("rejects a prerequisite that comes later in the book", () => {
    const first = { ...goodLesson, prerequisites: ["b1.l2"] };
    const second = {
      ...makeLesson({ id: "b1.l2", order: 2 }),
      bookId: "b1",
      unitId: "b1.u1",
      slug: "lesson-2",
    };
    const result = validate([first, second]);
    expect(result.ok).toBe(false);
    expect(result.issues.some((i) => i.message.includes("not before"))).toBe(true);
  });

  it("rejects a quiz that references an exercise from another lesson", () => {
    const result = validate([{ ...goodLesson, quiz: ["b1.l9.e.1"] }]);
    expect(result.ok).toBe(false);
    expect(result.issues.some((i) => i.message.includes("not an exercise of this lesson"))).toBe(true);
  });

  it("rejects a multiple-choice answer index that is out of range", () => {
    const lesson = {
      ...goodLesson,
      exercises: [
        makeExercise({
          id: "b1.l1.e.mc",
          kind: "multiple-choice",
          prompt: "?",
          options: ["a", "b"],
          correctIndex: 5,
        }),
      ],
      quiz: ["b1.l1.e.mc"],
    };
    const result = validate([lesson]);
    expect(result.ok).toBe(false);
    expect(result.issues.some((i) => i.message.includes("out of range"))).toBe(true);
  });

  it("warns, but does not fail, on a lesson with no quiz", () => {
    const result = validate([{ ...goodLesson, quiz: [] }]);
    expect(result.ok).toBe(true);
    expect(result.issues.some((i) => i.severity === "warning" && i.message.includes("no quiz"))).toBe(
      true,
    );
  });

  it("warns about a page reference outside the book", () => {
    const result = validate([{ ...goodLesson, pages: { start: 999 } }]);
    expect(result.issues.some((i) => i.message.includes("outside the book"))).toBe(true);
  });

  it("reports a malformed lesson without taking the whole book down", () => {
    const result = validate([goodLesson, { id: "broken" }]);
    expect(result.ok).toBe(false);
    expect(result.curriculum.books[0]?.lessons).toHaveLength(1);
  });
});

describe("resolveExercises", () => {
  it("resolves ids in the order given and skips unknown ones", () => {
    const lesson = {
      ...goodLesson,
      exercises: [makeExercise({ id: "a" }), makeExercise({ id: "b" })],
    };
    expect(resolveExercises(lesson, ["b", "missing", "a"]).map((e) => e.id)).toEqual(["b", "a"]);
  });
});

describe("citeLesson", () => {
  const shipped = loadShippedCurriculum();

  it("produces a citation a student can check against the printed book", () => {
    const loaded = shipped.books[0]!;
    const citation = citeLesson(loaded.book, loaded.lessons[0]!);
    expect(citation).toContain("Book 1");
    expect(citation).toMatch(/pp?\. \d+/);
  });
});

describe("search", () => {
  const shipped = loadShippedCurriculum();

  it("finds a word by its English meaning", () => {
    const results = searchCurriculum(shipped, "teacher");
    expect(results.length).toBeGreaterThan(0);
    expect(results[0]?.type).toBe("vocabulary");
  });

  it("finds a word by unvocalised Arabic", () => {
    const results = searchCurriculum(shipped, "طالب");
    expect(results.some((r) => r.id.includes("talib"))).toBe(true);
  });

  it("finds a word typed with harakat", () => {
    const results = searchCurriculum(shipped, "طَالِبٌ");
    expect(results.length).toBeGreaterThan(0);
  });

  it("finds a word by transliteration", () => {
    expect(searchCurriculum(shipped, "ustadh").length).toBeGreaterThan(0);
  });

  it("tolerates a missing hamza", () => {
    expect(searchCurriculum(shipped, "استاذ").length).toBeGreaterThan(0);
  });

  it("returns nothing for an empty query", () => {
    expect(searchCurriculum(shipped, "   ")).toEqual([]);
  });

  it("can be limited to the student's own scope", () => {
    const beyond = searchCurriculum(shipped, "family", { maxLessonOrder: 1 });
    expect(beyond.every((r) => r.lessonOrder <= 1)).toBe(true);
  });

  it("can be filtered by type", () => {
    const results = searchCurriculum(shipped, "nisba", { types: ["grammar"] });
    expect(results.every((r) => r.type === "grammar")).toBe(true);
  });

  it("respects the result limit", () => {
    expect(searchCurriculum(shipped, "a", { limit: 3 }).length).toBeLessThanOrEqual(3);
  });

  it("looks up what the book teaches on a given page", () => {
    const results = searchByPage(shipped, 2);
    expect(results.length).toBeGreaterThan(0);
    expect(results.every((r) => r.page.start <= 2 && (r.page.end ?? r.page.start) >= 2)).toBe(true);
  });
});

describe("getUnitLessons", () => {
  const shipped = loadShippedCurriculum();

  it("returns a unit's lessons in reading order", () => {
    const lessons = getUnitLessons(shipped, "aby-1", "aby-1.u1");
    expect(lessons.map((l) => l.order)).toEqual([1, 2, 3]);
  });
});

// ---------------------------------------------------------------------------

describe("ingestion", () => {
  const bundle = {
    bookId: "b1",
    sourceStatus: "draft" as const,
    pages: [
      {
        page: 4,
        blocks: [
          {
            type: "lesson-heading" as const,
            arabic: "الدرس",
            english: "The Lesson",
            unitId: "b1.u1",
            chapter: "Unit 1, Lesson 1",
            order: 1,
          },
          { type: "objective" as const, text: "Greet someone." },
          { type: "introduction" as const, text: "Arabic greetings come in pairs." },
          {
            type: "vocabulary" as const,
            harakat: "كِتَابٌ",
            english: "book",
            partOfSpeech: "noun" as const,
          },
          {
            type: "exercise" as const,
            kind: "translate-to-arabic",
            skill: "vocabulary" as const,
            prompt: "book",
            answers: ["كِتَابٌ"],
            sets: ["quiz" as const],
          },
        ],
      },
    ],
  };

  it("turns transcribed blocks into a validated lesson", () => {
    const result = ingestBundle(TranscriptionBundleSchema.parse(bundle));
    expect(result.ok).toBe(true);
    expect(result.lessons).toHaveLength(1);

    const lesson = result.lessons[0]!;
    expect(lesson.vocabulary).toHaveLength(1);
    expect(lesson.quiz).toEqual([lesson.exercises[0]!.id]);
    expect(lesson.sourceStatus).toBe("draft");
  });

  it("derives the unvocalised form and a transliteration", () => {
    const result = ingestBundle(TranscriptionBundleSchema.parse(bundle));
    const word = result.lessons[0]!.vocabulary[0]!;
    expect(word.arabic).toBe("كتاب");
    expect(word.transliteration).toBe("kitābun");
  });

  it("flags auto-generated transliteration for human review", () => {
    const result = ingestBundle(TranscriptionBundleSchema.parse(bundle));
    expect(result.notes.some((n) => n.message.includes("needs review"))).toBe(true);
  });

  it("marks generated lessons as needing a second reader", () => {
    const result = ingestBundle(TranscriptionBundleSchema.parse(bundle));
    expect(result.lessons[0]!.reviewNotes.join(" ")).toContain("second reader");
  });

  it("refuses to drop content it cannot place", () => {
    const orphaned = {
      ...bundle,
      pages: [{ page: 1, blocks: [{ type: "objective" as const, text: "Orphan." }] }],
    };
    const result = ingestBundle(TranscriptionBundleSchema.parse(orphaned));
    expect(result.ok).toBe(false);
    expect(result.notes.some((n) => n.message.includes("before any lesson heading"))).toBe(true);
  });

  it("rejects an unknown exercise kind rather than guessing", () => {
    const bad = {
      ...bundle,
      pages: [
        {
          page: 4,
          blocks: [
            bundle.pages[0]!.blocks[0]!,
            bundle.pages[0]!.blocks[1]!,
            bundle.pages[0]!.blocks[2]!,
            {
              type: "exercise" as const,
              kind: "sing-a-song",
              skill: "speaking" as const,
              prompt: "?",
            },
          ],
        },
      ],
    };
    const result = ingestBundle(TranscriptionBundleSchema.parse(bad));
    expect(result.ok).toBe(false);
    expect(result.notes.some((n) => n.message.includes("Unknown exercise kind"))).toBe(true);
  });

  it("rejects a fill-blank prompt with no gap marked", () => {
    const bad = {
      ...bundle,
      pages: [
        {
          page: 4,
          blocks: [
            bundle.pages[0]!.blocks[0]!,
            bundle.pages[0]!.blocks[1]!,
            bundle.pages[0]!.blocks[2]!,
            {
              type: "exercise" as const,
              kind: "fill-blank",
              skill: "grammar" as const,
              prompt: "no gap here",
              answers: ["x"],
            },
          ],
        },
      ],
    };
    const result = ingestBundle(TranscriptionBundleSchema.parse(bad));
    expect(result.notes.some((n) => n.message.includes("___"))).toBe(true);
  });

  it("spans a lesson across every page its blocks appear on", () => {
    const multi = {
      ...bundle,
      pages: [
        bundle.pages[0]!,
        {
          page: 9,
          blocks: [
            {
              type: "vocabulary" as const,
              harakat: "قَلَمٌ",
              english: "pen",
              partOfSpeech: "noun" as const,
            },
          ],
        },
      ],
    };
    const result = ingestBundle(TranscriptionBundleSchema.parse(multi));
    expect(result.lessons[0]!.pages).toEqual({ start: 4, end: 9 });
  });
});
