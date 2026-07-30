import { describe, expect, it } from "vitest";

import {
  bookProgress,
  buildScope,
  buildScopeForLessons,
  checkScope,
  describeScope,
  isInScope,
} from "@/lib/curriculum/scope";
import { lessonsUpTo, nextLesson, previousLesson, findEntity } from "@/lib/curriculum/queries";

import { loadShippedCurriculum, makeCurriculum, makeLesson, makeVocab } from "./helpers/curriculum";

/**
 * Scope is the platform's central promise — the tutor never teaches ahead of
 * the book — so these tests are the ones that matter most.
 */

const curriculum = makeCurriculum([
  makeLesson({
    id: "l1",
    order: 1,
    vocabulary: [
      makeVocab({ id: "v.kitab", arabic: "كتاب", harakat: "كِتَابٌ", english: "book" }),
      makeVocab({ id: "v.qalam", arabic: "قلم", harakat: "قَلَمٌ", english: "pen" }),
    ],
  }),
  makeLesson({
    id: "l2",
    order: 2,
    vocabulary: [makeVocab({ id: "v.bayt", arabic: "بيت", harakat: "بَيْتٌ", english: "house" })],
  }),
  makeLesson({
    id: "l3",
    order: 3,
    vocabulary: [
      makeVocab({ id: "v.madrasa", arabic: "مدرسة", harakat: "مَدْرَسَةٌ", english: "school" }),
    ],
  }),
]);

describe("lessonsUpTo", () => {
  it("includes the current lesson and everything before it", () => {
    expect(lessonsUpTo(curriculum, "test-book", 2).map((l) => l.id)).toEqual(["l1", "l2"]);
  });

  it("returns nothing before the first lesson", () => {
    expect(lessonsUpTo(curriculum, "test-book", 0)).toEqual([]);
  });

  it("is empty for an unknown book", () => {
    expect(lessonsUpTo(curriculum, "nope", 5)).toEqual([]);
  });
});

describe("buildScope", () => {
  it("collects vocabulary from the current lesson and earlier ones only", () => {
    const scope = buildScope(curriculum, { bookId: "test-book", lessonOrder: 2 });
    expect(scope.vocabulary.map((v) => v.id)).toEqual(["v.kitab", "v.qalam", "v.bayt"]);
    expect(scope.currentLesson?.id).toBe("l2");
  });

  it("excludes ids from later lessons", () => {
    const scope = buildScope(curriculum, { bookId: "test-book", lessonOrder: 2 });
    expect(isInScope(scope, "v.bayt")).toBe(true);
    expect(isInScope(scope, "v.madrasa")).toBe(false);
    expect(isInScope(scope, "l3")).toBe(false);
  });
});

describe("checkScope", () => {
  const scope = buildScope(curriculum, { bookId: "test-book", lessonOrder: 2 });

  it("accepts text built from words the student has met", () => {
    expect(checkScope("هذا كتاب", scope).ok).toBe(true);
  });

  it("accepts a word written with harakat when the lexicon holds it bare", () => {
    expect(checkScope("كِتَابٌ", scope).ok).toBe(true);
  });

  it("rejects a word from a later lesson", () => {
    const result = checkScope("هذه مدرسة كبيرة جدا", scope);
    expect(result.ok).toBe(false);
    expect(result.unknownWords).toContain("مدرسه");
  });

  it("ignores English scaffolding entirely", () => {
    // Teaching *about* Arabic in English is always allowed.
    expect(checkScope("Excellent. Now try the same sentence again.", scope).ok).toBe(true);
  });

  it("allows common function words that appear throughout the book", () => {
    expect(checkScope("أنا في البيت", scope).ok).toBe(true);
  });
});

describe("buildScopeForLessons", () => {
  it("scopes to an explicit lesson set, ignoring reading order", () => {
    const lessons = curriculum.books[0]!.lessons.filter((l) => l.order !== 2);
    const scope = buildScopeForLessons(lessons, "test-book");
    expect(isInScope(scope, "v.bayt")).toBe(false);
    expect(isInScope(scope, "v.madrasa")).toBe(true);
    expect(scope.currentLesson?.id).toBe("l3");
  });
});

describe("describeScope", () => {
  it("names the lesson range and the page reached", () => {
    const scope = buildScope(curriculum, { bookId: "test-book", lessonOrder: 3 });
    expect(describeScope(scope)).toContain("lessons 1–3");
  });

  it("handles a student on the very first lesson", () => {
    const scope = buildScope(curriculum, { bookId: "test-book", lessonOrder: 1 });
    expect(describeScope(scope)).toContain("lesson 1");
  });
});

describe("bookProgress", () => {
  it("reports the fraction of the book reached", () => {
    expect(bookProgress(curriculum, { bookId: "test-book", lessonOrder: 3 })).toBeCloseTo(1);
    expect(bookProgress(curriculum, { bookId: "test-book", lessonOrder: 1 })).toBeCloseTo(1 / 3);
  });
});

describe("navigation", () => {
  it("walks forwards and backwards through the book", () => {
    const lesson = curriculum.books[0]!.lessons[1]!;
    expect(nextLesson(curriculum, lesson)?.id).toBe("l3");
    expect(previousLesson(curriculum, lesson)?.id).toBe("l1");
  });

  it("stops at the ends", () => {
    const lessons = curriculum.books[0]!.lessons;
    expect(nextLesson(curriculum, lessons[2]!)).toBeUndefined();
    expect(previousLesson(curriculum, lessons[0]!)).toBeUndefined();
  });
});

describe("the curriculum that actually ships", () => {
  const shipped = loadShippedCurriculum();

  it("validates", () => {
    expect(shipped.books.length).toBeGreaterThan(0);
  });

  it("never lets lesson 1 see lesson 2's vocabulary", () => {
    const scope = buildScope(shipped, { bookId: "aby-1", lessonOrder: 1 });
    // مِصْرِيٌّ ("Egyptian") is taught in lesson 2.
    expect(checkScope("أنا مصري", scope).ok).toBe(false);
  });

  it("lets lesson 2 use lesson 1's vocabulary", () => {
    const scope = buildScope(shipped, { bookId: "aby-1", lessonOrder: 2 });
    expect(checkScope("أنا طالب. أنا مصري.", scope).ok).toBe(true);
  });

  it("resolves any curriculum id back to its owning lesson", () => {
    const entity = findEntity(shipped, "aby-1.u1.l02.v.misri");
    expect(entity?.type).toBe("vocabulary");
    expect(entity?.lesson.slug).toBe("where-are-you-from");
  });

  it("keeps every exercise inside the scope of its own lesson", () => {
    // A lesson may never quiz a student on words it has not itself introduced.
    for (const { book, lessons } of shipped.books) {
      for (const lesson of lessons) {
        const scope = buildScope(shipped, { bookId: book.id, lessonOrder: lesson.order });
        for (const exercise of lesson.exercises) {
          const texts = [exercise.prompt];
          if ("answer" in exercise) texts.push(exercise.answer.canonical);
          if ("target" in exercise) texts.push(exercise.target);
          if ("tokens" in exercise) texts.push(exercise.tokens.join(" "));

          for (const text of texts) {
            const result = checkScope(text, scope);
            expect(
              result.ok,
              `${exercise.id} uses out-of-scope words: ${result.unknownWords.join(", ")}`,
            ).toBe(true);
          }
        }
      }
    }
  });
});
