import {
  BookSchema,
  LessonSchema,
  type Book,
  type Curriculum,
  type Exercise,
  type Lesson,
  type LoadedBook,
} from "./schema";

/**
 * Structural validation is only half the job. Zod tells us a lesson file is
 * shaped correctly; these checks tell us the curriculum is *coherent* — that
 * every id a lesson points at actually exists, that the reading order is
 * unambiguous, and that no lesson depends on material taught after it.
 *
 * A curriculum that fails any `error` here is not served. That is deliberate:
 * a dangling grammar reference means the tutor could be asked to teach
 * something it has no source for, which is the one failure mode the platform
 * must never have.
 */

export type IssueSeverity = "error" | "warning";

export interface ValidationIssue {
  severity: IssueSeverity;
  /** Where the problem is, e.g. `aby-1/l03.json → exercises[4].targets[0]`. */
  location: string;
  message: string;
}

export interface ValidationResult {
  curriculum: Curriculum;
  issues: ValidationIssue[];
  /** True when no `error`-severity issue was found. */
  ok: boolean;
}

export interface RawBookInput {
  /** Path or label used in issue messages. */
  source: string;
  book: unknown;
  lessons: { source: string; data: unknown }[];
}

function err(location: string, message: string): ValidationIssue {
  return { severity: "error", location, message };
}

function warn(location: string, message: string): ValidationIssue {
  return { severity: "warning", location, message };
}

/** Every id a lesson defines, so cross-references can be resolved. */
function collectDefinedIds(lesson: Lesson): Set<string> {
  const ids = new Set<string>([lesson.id]);
  for (const v of lesson.vocabulary) ids.add(v.id);
  for (const g of lesson.grammar) ids.add(g.id);
  for (const c of lesson.conversations) ids.add(c.id);
  for (const e of lesson.exercises) ids.add(e.id);
  return ids;
}

function exerciseAnswerIsPresent(exercise: Exercise): boolean {
  switch (exercise.kind) {
    case "multiple-choice":
      return exercise.options.length > 0;
    case "match-pairs":
      return exercise.pairs.length > 0;
    case "arrange-sentence":
      return exercise.tokens.length > 0;
    case "speak":
      return exercise.target.trim().length > 0;
    case "write":
      return exercise.rubric.length > 0;
    default:
      return exercise.answer.accepted.length > 0;
  }
}

/**
 * Validate raw curriculum JSON into a `Curriculum`.
 *
 * Pure — takes already-read data so it can be unit tested and reused by the
 * ingestion CLI, the build-time check and the runtime loader alike.
 */
export function validateCurriculum(inputs: RawBookInput[]): ValidationResult {
  const issues: ValidationIssue[] = [];
  const books: LoadedBook[] = [];
  const globalIds = new Map<string, string>(); // id -> where it was first defined

  for (const input of inputs) {
    const bookParsed = BookSchema.safeParse(input.book);
    if (!bookParsed.success) {
      for (const problem of bookParsed.error.issues) {
        issues.push(err(`${input.source} → ${problem.path.join(".")}`, problem.message));
      }
      continue;
    }
    const book: Book = bookParsed.data;

    const lessons: Lesson[] = [];
    for (const raw of input.lessons) {
      const parsed = LessonSchema.safeParse(raw.data);
      if (!parsed.success) {
        for (const problem of parsed.error.issues) {
          issues.push(err(`${raw.source} → ${problem.path.join(".")}`, problem.message));
        }
        continue;
      }
      const lesson = parsed.data;

      if (lesson.bookId !== book.id) {
        issues.push(
          err(`${raw.source} → bookId`, `lesson claims book "${lesson.bookId}" but lives under "${book.id}"`),
        );
      }
      if (!book.units.some((u) => u.id === lesson.unitId)) {
        issues.push(err(`${raw.source} → unitId`, `unknown unit "${lesson.unitId}"`));
      }

      // Ids must be globally unique: the tutor resolves them without a book scope.
      for (const id of collectDefinedIds(lesson)) {
        const existing = globalIds.get(id);
        if (existing) {
          issues.push(err(`${raw.source} → ${id}`, `duplicate id, already defined in ${existing}`));
        } else {
          globalIds.set(id, raw.source);
        }
      }

      lessons.push(lesson);
    }

    lessons.sort((a, b) => a.order - b.order);

    // Ordering must be a strict sequence — "the next lesson" has to be unambiguous.
    const seenOrders = new Map<number, string>();
    const seenSlugs = new Map<string, string>();
    for (const lesson of lessons) {
      const clashingOrder = seenOrders.get(lesson.order);
      if (clashingOrder) {
        issues.push(
          err(`${book.id} → order ${lesson.order}`, `shared by "${clashingOrder}" and "${lesson.id}"`),
        );
      }
      seenOrders.set(lesson.order, lesson.id);

      const clashingSlug = seenSlugs.get(lesson.slug);
      if (clashingSlug) {
        issues.push(err(`${book.id} → slug ${lesson.slug}`, `shared by "${clashingSlug}" and "${lesson.id}"`));
      }
      seenSlugs.set(lesson.slug, lesson.id);
    }

    books.push({ book, lessons });
  }

  // Cross-lesson checks run once every id in every book is known.
  const lessonsById = new Map<string, { lesson: Lesson; source: string }>();
  for (const { lessons } of books) {
    for (const lesson of lessons) lessonsById.set(lesson.id, { lesson, source: lesson.id });
  }

  for (const { book, lessons } of books) {
    const exerciseIds = new Set<string>();
    for (const lesson of lessons) for (const e of lesson.exercises) exerciseIds.add(e.id);

    for (const lesson of lessons) {
      const where = `${book.id}/${lesson.slug}`;

      for (const prereq of lesson.prerequisites) {
        const target = lessonsById.get(prereq);
        if (!target) {
          issues.push(err(`${where} → prerequisites`, `unknown lesson "${prereq}"`));
        } else if (target.lesson.order >= lesson.order) {
          issues.push(
            err(
              `${where} → prerequisites`,
              `"${prereq}" is at order ${target.lesson.order}, which is not before ${lesson.order}`,
            ),
          );
        }
      }

      // Quiz and homework draw from the lesson's own exercise pool so that a
      // student can never be assessed on something the lesson did not present.
      const ownExerciseIds = new Set(lesson.exercises.map((e) => e.id));
      for (const [field, ids] of [
        ["quiz", lesson.quiz],
        ["homework", lesson.homework],
      ] as const) {
        for (const id of ids) {
          if (!ownExerciseIds.has(id)) {
            issues.push(err(`${where} → ${field}`, `"${id}" is not an exercise of this lesson`));
          }
        }
      }

      const knownVocab = new Set(lesson.vocabulary.map((v) => v.id));
      for (const v of lesson.vocabulary) {
        for (const rel of v.related) {
          if (!globalIds.has(rel)) {
            issues.push(warn(`${where} → ${v.id}.related`, `unresolved reference "${rel}"`));
          }
        }
      }

      for (const g of lesson.grammar) {
        for (const prereq of g.prerequisites) {
          if (!globalIds.has(prereq)) {
            issues.push(err(`${where} → ${g.id}.prerequisites`, `unknown rule "${prereq}"`));
          }
        }
      }

      for (const e of lesson.exercises) {
        if (!exerciseAnswerIsPresent(e)) {
          issues.push(err(`${where} → ${e.id}`, "exercise has no answerable content"));
        }
        if (e.kind === "multiple-choice" && e.correctIndex >= e.options.length) {
          issues.push(
            err(
              `${where} → ${e.id}.correctIndex`,
              `${e.correctIndex} is out of range for ${e.options.length} options`,
            ),
          );
        }
        for (const target of e.targets) {
          if (!globalIds.has(target)) {
            issues.push(warn(`${where} → ${e.id}.targets`, `unresolved reference "${target}"`));
          }
        }
      }

      // Pedagogical smoke tests. These are warnings: a thin lesson is a
      // reviewer's problem, not a reason to take the platform down.
      if (lesson.vocabulary.length === 0 && lesson.grammar.length === 0) {
        issues.push(warn(where, "lesson teaches neither vocabulary nor grammar"));
      }
      if (lesson.quiz.length === 0) {
        issues.push(warn(where, "lesson has no quiz"));
      }
      if (lesson.pages.start < 1 || lesson.pages.start > book.totalPages) {
        issues.push(warn(`${where} → pages`, `page ${lesson.pages.start} is outside the book`));
      }
      if (knownVocab.size !== lesson.vocabulary.length) {
        issues.push(err(where, "duplicate vocabulary ids within lesson"));
      }
    }
  }

  return {
    curriculum: { books },
    issues,
    ok: !issues.some((i) => i.severity === "error"),
  };
}

/** Human-readable report, used by the CLI and by build-time checks. */
export function formatIssues(issues: ValidationIssue[]): string {
  if (issues.length === 0) return "No issues found.";
  return issues
    .map((i) => `${i.severity === "error" ? "ERROR" : "warn "}  ${i.location}: ${i.message}`)
    .join("\n");
}
