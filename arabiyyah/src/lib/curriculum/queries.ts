import type {
  Book,
  Conversation,
  Curriculum,
  Exercise,
  GrammarRule,
  Lesson,
  LoadedBook,
  Unit,
  VocabularyEntry,
} from "./schema";

/**
 * Pure read helpers over a loaded curriculum.
 *
 * Deliberately isomorphic: the same functions run in server components, in the
 * tutor's context builder and in unit tests, so there is exactly one definition
 * of "what has this student been taught".
 */

export function getLoadedBook(curriculum: Curriculum, bookId: string): LoadedBook | undefined {
  return curriculum.books.find((b) => b.book.id === bookId);
}

export function getBook(curriculum: Curriculum, bookId: string): Book | undefined {
  return getLoadedBook(curriculum, bookId)?.book;
}

export function listBooks(curriculum: Curriculum): Book[] {
  return curriculum.books.map((b) => b.book);
}

/** Lessons of a book in reading order. */
export function getLessons(curriculum: Curriculum, bookId: string): Lesson[] {
  return getLoadedBook(curriculum, bookId)?.lessons ?? [];
}

export function getLessonBySlug(
  curriculum: Curriculum,
  bookId: string,
  slug: string,
): Lesson | undefined {
  return getLessons(curriculum, bookId).find((l) => l.slug === slug);
}

export function getLessonById(curriculum: Curriculum, lessonId: string): Lesson | undefined {
  for (const { lessons } of curriculum.books) {
    const found = lessons.find((l) => l.id === lessonId);
    if (found) return found;
  }
  return undefined;
}

export function getUnit(book: Book, unitId: string): Unit | undefined {
  return book.units.find((u) => u.id === unitId);
}

/** Lessons of a unit, in reading order. */
export function getUnitLessons(curriculum: Curriculum, bookId: string, unitId: string): Lesson[] {
  return getLessons(curriculum, bookId).filter((l) => l.unitId === unitId);
}

export function nextLesson(curriculum: Curriculum, lesson: Lesson): Lesson | undefined {
  return getLessons(curriculum, lesson.bookId).find((l) => l.order > lesson.order);
}

export function previousLesson(curriculum: Curriculum, lesson: Lesson): Lesson | undefined {
  const before = getLessons(curriculum, lesson.bookId).filter((l) => l.order < lesson.order);
  return before[before.length - 1];
}

/**
 * Every lesson from the start of the book up to `order`.
 *
 * This is the single definition of "material the student has met", and every
 * scope decision in the app derives from it.
 */
export function lessonsUpTo(curriculum: Curriculum, bookId: string, order: number): Lesson[] {
  return getLessons(curriculum, bookId).filter((l) => l.order <= order);
}

// ---------------------------------------------------------------------------
// Flattening helpers
// ---------------------------------------------------------------------------

export function collectVocabulary(lessons: Lesson[]): VocabularyEntry[] {
  return lessons.flatMap((l) => l.vocabulary);
}

export function collectGrammar(lessons: Lesson[]): GrammarRule[] {
  return lessons.flatMap((l) => l.grammar);
}

export function collectConversations(lessons: Lesson[]): Conversation[] {
  return lessons.flatMap((l) => l.conversations);
}

export function collectExercises(lessons: Lesson[]): Exercise[] {
  return lessons.flatMap((l) => l.exercises);
}

/** Resolve the exercise ids a lesson nominates for its quiz or homework. */
export function resolveExercises(lesson: Lesson, ids: readonly string[]): Exercise[] {
  const byId = new Map(lesson.exercises.map((e) => [e.id, e]));
  return ids.flatMap((id) => {
    const found = byId.get(id);
    return found ? [found] : [];
  });
}

// ---------------------------------------------------------------------------
// Cross-curriculum lookup
// ---------------------------------------------------------------------------

export type CurriculumEntity =
  | { type: "lesson"; lesson: Lesson; value: Lesson }
  | { type: "vocabulary"; lesson: Lesson; value: VocabularyEntry }
  | { type: "grammar"; lesson: Lesson; value: GrammarRule }
  | { type: "conversation"; lesson: Lesson; value: Conversation }
  | { type: "exercise"; lesson: Lesson; value: Exercise };

/** Find any curriculum object by id, with the lesson that owns it. */
export function findEntity(curriculum: Curriculum, id: string): CurriculumEntity | undefined {
  for (const { lessons } of curriculum.books) {
    for (const lesson of lessons) {
      if (lesson.id === id) return { type: "lesson", lesson, value: lesson };
      const vocab = lesson.vocabulary.find((v) => v.id === id);
      if (vocab) return { type: "vocabulary", lesson, value: vocab };
      const grammar = lesson.grammar.find((g) => g.id === id);
      if (grammar) return { type: "grammar", lesson, value: grammar };
      const conversation = lesson.conversations.find((c) => c.id === id);
      if (conversation) return { type: "conversation", lesson, value: conversation };
      const exercise = lesson.exercises.find((e) => e.id === id);
      if (exercise) return { type: "exercise", lesson, value: exercise };
    }
  }
  return undefined;
}

/** A citation string students can check against their own copy of the book. */
export function citeLesson(book: Book, lesson: Lesson): string {
  const pages =
    lesson.pages.end && lesson.pages.end !== lesson.pages.start
      ? `pp. ${lesson.pages.start}–${lesson.pages.end}`
      : `p. ${lesson.pages.start}`;
  return `${book.volume}, ${lesson.title.english} (${pages})`;
}
