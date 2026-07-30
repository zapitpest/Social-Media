import { normalizeArabic, similarity } from "@/lib/arabic/normalize";

import type { Curriculum, Lesson, PageRef } from "./schema";

/**
 * Curriculum search.
 *
 * Students search in three registers — Arabic script (with or without
 * harakat), transliteration, and English — often in the same query, so every
 * indexed field is matched against a single normalised query string rather
 * than routed by script detection.
 */

export type SearchResultType = "lesson" | "vocabulary" | "grammar" | "conversation" | "exercise";

export interface SearchResult {
  type: SearchResultType;
  id: string;
  title: string;
  subtitle: string;
  lessonSlug: string;
  lessonTitle: string;
  lessonOrder: number;
  bookId: string;
  page: PageRef;
  score: number;
}

interface IndexRow {
  type: SearchResultType;
  id: string;
  title: string;
  subtitle: string;
  page: PageRef;
  lesson: Lesson;
  /** Pre-normalised haystack, joined with `|`. */
  haystack: string;
}

/**
 * Fold a query or an indexed field into a single comparable form.
 *
 * Beyond Arabic normalisation this strips the scholarly apparatus from
 * transliteration — macrons, dots, ʾ and ʿ — because nobody searching for
 * "ustadh" is going to type "ustādh".
 */
function normalizeQuery(input: string): string {
  return normalizeArabic(input, { foldTaMarbuta: true })
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[ʾʿ']/g, "")
    .trim();
}

function buildIndex(curriculum: Curriculum): IndexRow[] {
  const rows: IndexRow[] = [];

  const push = (row: Omit<IndexRow, "haystack">, fields: (string | undefined)[]) => {
    rows.push({
      ...row,
      haystack: fields
        .filter((f): f is string => Boolean(f))
        .map((f) => normalizeQuery(f))
        .join(" | "),
    });
  };

  for (const { lessons } of curriculum.books) {
    for (const lesson of lessons) {
      push(
        {
          type: "lesson",
          id: lesson.id,
          title: `${lesson.title.english} · ${lesson.title.arabic}`,
          subtitle: lesson.objectives[0] ?? lesson.chapter,
          page: lesson.pages,
          lesson,
        },
        [lesson.title.english, lesson.title.arabic, lesson.chapter, ...lesson.objectives],
      );

      for (const v of lesson.vocabulary) {
        push(
          {
            type: "vocabulary",
            id: v.id,
            title: v.harakat,
            subtitle: `${v.english} · ${v.transliteration}`,
            page: v.page,
            lesson,
          },
          [v.arabic, v.harakat, v.transliteration, v.english, v.plural, ...v.tags],
        );
      }

      for (const g of lesson.grammar) {
        push(
          {
            type: "grammar",
            id: g.id,
            title: g.title,
            subtitle: g.rule,
            page: g.page,
            lesson,
          },
          [g.title, g.rule, ...g.explanation, ...g.examples.map((e) => e.english)],
        );
      }

      for (const c of lesson.conversations) {
        push(
          {
            type: "conversation",
            id: c.id,
            title: c.title,
            subtitle: c.situation,
            page: c.page,
            lesson,
          },
          [c.title, c.situation, ...c.turns.flatMap((t) => [t.arabic, t.harakat, t.english])],
        );
      }

      for (const e of lesson.exercises) {
        push(
          {
            type: "exercise",
            id: e.id,
            title: e.prompt,
            subtitle: `${e.kind.replace(/-/g, " ")} · ${e.skill}`,
            page: e.page,
            lesson,
          },
          [e.prompt, e.explanation],
        );
      }
    }
  }

  return rows;
}

let indexCache: { curriculum: Curriculum; rows: IndexRow[] } | null = null;

function getIndex(curriculum: Curriculum): IndexRow[] {
  if (indexCache && indexCache.curriculum === curriculum) return indexCache.rows;
  const rows = buildIndex(curriculum);
  indexCache = { curriculum, rows };
  return rows;
}

export interface SearchOptions {
  types?: SearchResultType[];
  /** Restrict to lessons at or before this order — a student's own scope. */
  maxLessonOrder?: number;
  limit?: number;
  bookId?: string;
}

/**
 * Score a row against a query.
 *
 * Exact and prefix matches dominate; fuzzy similarity only rescues genuine
 * near-misses (typos, a missing hamza) rather than returning half the book.
 */
function scoreRow(row: IndexRow, query: string): number {
  if (row.haystack.includes(query)) {
    // Whole-field match beats a match buried inside a longer field.
    const fields = row.haystack.split(" | ");
    if (fields.some((f) => f === query)) return 1;
    if (fields.some((f) => f.startsWith(query))) return 0.85;
    return 0.7;
  }

  let best = 0;
  for (const field of row.haystack.split(" | ")) {
    const score = similarity(field, query);
    if (score > best) best = score;
  }
  return best >= 0.72 ? best * 0.6 : 0;
}

export function searchCurriculum(
  curriculum: Curriculum,
  rawQuery: string,
  options: SearchOptions = {},
): SearchResult[] {
  const query = normalizeQuery(rawQuery);
  if (query.length === 0) return [];

  const { types, maxLessonOrder, limit = 30, bookId } = options;

  const results: SearchResult[] = [];
  for (const row of getIndex(curriculum)) {
    if (types && !types.includes(row.type)) continue;
    if (bookId && row.lesson.bookId !== bookId) continue;
    if (maxLessonOrder !== undefined && row.lesson.order > maxLessonOrder) continue;

    const score = scoreRow(row, query);
    if (score <= 0) continue;

    results.push({
      type: row.type,
      id: row.id,
      title: row.title,
      subtitle: row.subtitle,
      lessonSlug: row.lesson.slug,
      lessonTitle: row.lesson.title.english,
      lessonOrder: row.lesson.order,
      bookId: row.lesson.bookId,
      page: row.page,
      score,
    });
  }

  return results
    .sort((a, b) => b.score - a.score || a.lessonOrder - b.lessonOrder)
    .slice(0, limit);
}

/** Look up what the book teaches on a given printed page. */
export function searchByPage(curriculum: Curriculum, page: number): SearchResult[] {
  const covers = (ref: PageRef) => page >= ref.start && page <= (ref.end ?? ref.start);

  return getIndex(curriculum)
    .filter((row) => covers(row.page))
    .map((row) => ({
      type: row.type,
      id: row.id,
      title: row.title,
      subtitle: row.subtitle,
      lessonSlug: row.lesson.slug,
      lessonTitle: row.lesson.title.english,
      lessonOrder: row.lesson.order,
      bookId: row.lesson.bookId,
      page: row.page,
      score: 1,
    }));
}
