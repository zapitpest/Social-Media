import { arabicTokens, normalizeArabic } from "@/lib/arabic/normalize";

import { collectGrammar, collectVocabulary, getLessons, lessonsUpTo } from "./queries";
import type { Conversation, Curriculum, GrammarRule, Lesson, VocabularyEntry } from "./schema";

/**
 * Curriculum scope — the mechanism behind the platform's core promise: the AI
 * never teaches Arabic the student has not reached in the book.
 *
 * Scope is computed, not prompted. The tutor's system prompt describes the
 * boundary in words, but `checkScope` mechanically verifies every candidate
 * reply against the vocabulary the book has actually introduced, so a model
 * that ignores its instructions still cannot smuggle unseen words into a
 * lesson.
 */

/** Where a student currently is in a book. */
export interface StudyPosition {
  bookId: string;
  /** `order` of the lesson currently being studied. */
  lessonOrder: number;
}

export interface CurriculumScope {
  bookId: string;
  currentLesson: Lesson | undefined;
  /** Current lesson plus everything before it. */
  lessons: Lesson[];
  vocabulary: VocabularyEntry[];
  grammar: GrammarRule[];
  conversations: Conversation[];
  /** Ids of every in-scope curriculum object, for O(1) membership tests. */
  ids: ReadonlySet<string>;
  /** Normalised Arabic word forms the student has legitimately met. */
  lexicon: ReadonlySet<string>;
}

/**
 * Words that are structural rather than taught: they appear throughout the
 * book from the first page and flagging them as "out of scope" would be noise.
 */
const FUNCTION_WORDS = [
  "ال",
  "و",
  "يا",
  "ما",
  "من",
  "في",
  "هذا",
  "هذه",
  "أنا",
  "أنت",
  "هو",
  "هي",
  "نعم",
  "لا",
].map((w) => normalizeArabic(w));

/**
 * Strip the definite article.
 *
 * A student who has met بَيْتٌ has met الْبَيْتُ — the article is taught as
 * grammar, not as a separate word, so treating the two as different entries
 * would have the guard rejecting the book's own sentences.
 */
function withoutArticle(token: string): string {
  return token.startsWith("ال") && token.length > 3 ? token.slice(2) : token;
}

/**
 * Every word form reachable from a set of lessons: headwords, plurals, and the
 * words used in the book's own example sentences and dialogues. Sentences count
 * because a student who has read a dialogue has met its words in context.
 */
function buildLexicon(lessons: Lesson[]): Set<string> {
  const lexicon = new Set<string>(FUNCTION_WORDS);

  const add = (text: string | undefined) => {
    if (!text) return;
    for (const token of arabicTokens(text)) {
      lexicon.add(token);
      lexicon.add(withoutArticle(token));
    }
  };

  for (const lesson of lessons) {
    for (const v of lesson.vocabulary) {
      add(v.arabic);
      add(v.harakat);
      add(v.plural);
      add(v.example?.arabic);
      add(v.example?.harakat);
    }
    for (const g of lesson.grammar) {
      for (const ex of g.examples) {
        add(ex.arabic);
        add(ex.harakat);
      }
    }
    for (const c of lesson.conversations) {
      for (const turn of c.turns) {
        add(turn.arabic);
        add(turn.harakat);
      }
    }
    for (const e of lesson.exercises) {
      switch (e.kind) {
        case "arrange-sentence":
          for (const token of e.tokens) add(token);
          break;
        case "multiple-choice":
          for (const option of e.options) add(option);
          break;
        case "match-pairs":
          for (const pair of e.pairs) {
            add(pair.left);
            add(pair.right);
          }
          break;
        case "speak":
          add(e.target);
          break;
        case "write":
          add(e.modelAnswer);
          break;
        default:
          for (const accepted of e.answer.accepted) add(accepted);
          add(e.answer.canonical);
      }
      add(e.prompt);
    }
  }

  return lexicon;
}

/** Build the scope for a student at `position`. */
export function buildScope(curriculum: Curriculum, position: StudyPosition): CurriculumScope {
  const lessons = lessonsUpTo(curriculum, position.bookId, position.lessonOrder);
  const currentLesson = lessons.find((l) => l.order === position.lessonOrder);

  const vocabulary = collectVocabulary(lessons);
  const grammar = collectGrammar(lessons);
  const conversations = lessons.flatMap((l) => l.conversations);

  const ids = new Set<string>();
  for (const lesson of lessons) {
    ids.add(lesson.id);
    for (const v of lesson.vocabulary) ids.add(v.id);
    for (const g of lesson.grammar) ids.add(g.id);
    for (const c of lesson.conversations) ids.add(c.id);
    for (const e of lesson.exercises) ids.add(e.id);
  }

  return {
    bookId: position.bookId,
    currentLesson,
    lessons,
    vocabulary,
    grammar,
    conversations,
    ids,
    lexicon: buildLexicon(lessons),
  };
}

/** Scope covering an explicit set of lessons, e.g. a revision session on one unit. */
export function buildScopeForLessons(lessons: Lesson[], bookId: string): CurriculumScope {
  const ordered = [...lessons].sort((a, b) => a.order - b.order);
  const last = ordered[ordered.length - 1];
  const ids = new Set<string>();
  for (const lesson of ordered) {
    ids.add(lesson.id);
    for (const v of lesson.vocabulary) ids.add(v.id);
    for (const g of lesson.grammar) ids.add(g.id);
    for (const c of lesson.conversations) ids.add(c.id);
    for (const e of lesson.exercises) ids.add(e.id);
  }
  return {
    bookId,
    currentLesson: last,
    lessons: ordered,
    vocabulary: collectVocabulary(ordered),
    grammar: collectGrammar(ordered),
    conversations: ordered.flatMap((l) => l.conversations),
    ids,
    lexicon: buildLexicon(ordered),
  };
}

export function isInScope(scope: CurriculumScope, id: string): boolean {
  return scope.ids.has(id);
}

export interface ScopeCheck {
  ok: boolean;
  /** Arabic words in the text that the book has not introduced yet. */
  unknownWords: string[];
}

/**
 * Check candidate tutor output against the student's lexicon.
 *
 * Only Arabic tokens are examined — English scaffolding ("try again", "notice
 * the ending") is always allowed, since teaching *about* Arabic in English is
 * not the same as teaching unseen Arabic.
 */
export function checkScope(text: string, scope: CurriculumScope): ScopeCheck {
  const unknown = new Set<string>();
  for (const token of arabicTokens(text)) {
    if (scope.lexicon.has(token) || scope.lexicon.has(withoutArticle(token))) continue;
    unknown.add(token);
  }
  return { ok: unknown.size === 0, unknownWords: [...unknown] };
}

/** One-line description of the boundary, for prompts and UI. */
export function describeScope(scope: CurriculumScope): string {
  const current = scope.currentLesson;
  if (!current) return "No lesson in scope.";
  const first = scope.lessons[0];
  const range =
    scope.lessons.length === 1
      ? `lesson ${current.order}`
      : `lessons ${first?.order ?? 1}–${current.order}`;
  return `${range} (${scope.vocabulary.length} words, ${scope.grammar.length} grammar rules), up to book page ${
    current.pages.end ?? current.pages.start
  }`;
}

/** How far through a book a position is, 0–1. */
export function bookProgress(curriculum: Curriculum, position: StudyPosition): number {
  const all = getLessons(curriculum, position.bookId);
  if (all.length === 0) return 0;
  return Math.min(1, position.lessonOrder / all.length);
}
