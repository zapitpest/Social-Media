import type { CurriculumScope } from "@/lib/curriculum/scope";

import { retrievability, type ReviewState } from "./sm2";

/**
 * Revision queue construction.
 *
 * Revision is where a language platform earns or loses its students, so the
 * queue is built from three signals rather than one: what is due (spacing),
 * what is weak (accuracy), and what is fading (retrievability). Each mode
 * weights them differently, but all three are always available so a queue is
 * never padded with items the student already knows cold.
 */

export type MasteryItemType = "vocabulary" | "grammar";

export interface MasteryRecord {
  itemId: string;
  itemType: MasteryItemType;
  lessonId: string;
  review: ReviewState;
  attempts: number;
  correct: number;
  lastIncorrectAt: Date | null;
}

export type RevisionMode =
  | { kind: "due" }
  | { kind: "lesson"; lessonId: string }
  | { kind: "previous-lesson" }
  | { kind: "week" }
  | { kind: "unit"; unitId: string }
  | { kind: "book" }
  | { kind: "weak-vocabulary" }
  | { kind: "weak-grammar" }
  | { kind: "mistakes" }
  | { kind: "forgotten" };

export interface RevisionItem {
  itemId: string;
  itemType: MasteryItemType;
  lessonId: string;
  /** Higher means more worth revising now. */
  priority: number;
  /** Why this item was chosen, shown to the student in the queue header. */
  reason: string;
}

export interface BuildQueueParams {
  scope: CurriculumScope;
  records: MasteryRecord[];
  mode: RevisionMode;
  now?: Date;
  limit?: number;
  /** Ids that are in scope but have never been reviewed, so they can be seeded. */
  includeUnseen?: boolean;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function accuracy(record: MasteryRecord): number {
  if (record.attempts === 0) return 0;
  return record.correct / record.attempts;
}

/** Items whose accuracy is poor *and* which have been attempted enough to judge. */
function isWeak(record: MasteryRecord): boolean {
  return record.attempts >= 3 && accuracy(record) < 0.7;
}

function overdueDays(record: MasteryRecord, now: Date): number {
  return Math.max(0, (now.getTime() - record.review.dueAt.getTime()) / DAY_MS);
}

/**
 * Base priority combining the three signals. Modes add their own bonus on top
 * rather than replacing this, so a mode-selected item that is also overdue and
 * weak still sorts above one that is merely on-topic.
 */
function basePriority(record: MasteryRecord, now: Date): number {
  const overdue = Math.min(10, overdueDays(record, now)) / 10;
  const weakness = 1 - accuracy(record);
  const fading = 1 - retrievability(record.review, now);
  const lapsePenalty = Math.min(0.3, record.review.lapses * 0.05);
  return overdue * 0.4 + weakness * 0.35 + fading * 0.25 + lapsePenalty;
}

function matchesMode(
  record: MasteryRecord,
  mode: RevisionMode,
  scope: CurriculumScope,
  now: Date,
): { include: boolean; bonus: number; reason: string } {
  const lessonOf = (id: string) => scope.lessons.find((l) => l.id === id);

  switch (mode.kind) {
    case "due":
      return {
        include: record.review.dueAt.getTime() <= now.getTime(),
        bonus: 0.2,
        reason: "due for review",
      };

    case "lesson":
      return {
        include: record.lessonId === mode.lessonId,
        bonus: 0.3,
        reason: "from this lesson",
      };

    case "previous-lesson": {
      const current = scope.currentLesson;
      const previous = current
        ? scope.lessons.filter((l) => l.order < current.order).slice(-1)[0]
        : undefined;
      return {
        include: previous !== undefined && record.lessonId === previous.id,
        bonus: 0.3,
        reason: "from your last lesson",
      };
    }

    case "week": {
      const reviewedAt = record.review.lastReviewedAt;
      const withinWeek = reviewedAt !== null && now.getTime() - reviewedAt.getTime() <= 7 * DAY_MS;
      return { include: withinWeek, bonus: 0.15, reason: "studied this week" };
    }

    case "unit": {
      const lesson = lessonOf(record.lessonId);
      return {
        include: lesson?.unitId === mode.unitId,
        bonus: 0.2,
        reason: "from this unit",
      };
    }

    case "book":
      return { include: true, bonus: 0, reason: "from the whole book" };

    case "weak-vocabulary":
      return {
        include: record.itemType === "vocabulary" && isWeak(record),
        bonus: 0.5,
        reason: "a word you keep missing",
      };

    case "weak-grammar":
      return {
        include: record.itemType === "grammar" && isWeak(record),
        bonus: 0.5,
        reason: "a rule you keep missing",
      };

    case "mistakes":
      return {
        include: record.lastIncorrectAt !== null,
        bonus: 0.4,
        reason: "you answered this incorrectly",
      };

    case "forgotten":
      return {
        include: retrievability(record.review, now) < 0.6 && record.review.repetitions > 0,
        bonus: 0.45,
        reason: "fading from memory",
      };
  }
}

/**
 * Build an ordered revision queue.
 *
 * Only items inside the student's curriculum scope are ever returned — a
 * revision session cannot surface a word from a lesson the student has not
 * reached, even if a stale mastery record for it exists.
 */
export function buildRevisionQueue(params: BuildQueueParams): RevisionItem[] {
  const { scope, records, mode, now = new Date(), limit = 20, includeUnseen = false } = params;

  const items: RevisionItem[] = [];
  const seen = new Set<string>();

  for (const record of records) {
    if (!scope.ids.has(record.itemId)) continue;

    const match = matchesMode(record, mode, scope, now);
    if (!match.include) continue;

    seen.add(record.itemId);
    items.push({
      itemId: record.itemId,
      itemType: record.itemType,
      lessonId: record.lessonId,
      priority: basePriority(record, now) + match.bonus,
      reason: match.reason,
    });
  }

  if (includeUnseen) {
    // Never-studied items belong in lesson- and unit-scoped revision, where the
    // student expects full coverage rather than only what they have practised.
    const wantsCoverage =
      mode.kind === "lesson" || mode.kind === "unit" || mode.kind === "book" || mode.kind === "due";

    if (wantsCoverage) {
      for (const lesson of scope.lessons) {
        if (mode.kind === "lesson" && lesson.id !== mode.lessonId) continue;
        if (mode.kind === "unit" && lesson.unitId !== mode.unitId) continue;

        for (const entry of lesson.vocabulary) {
          if (seen.has(entry.id)) continue;
          items.push({
            itemId: entry.id,
            itemType: "vocabulary",
            lessonId: lesson.id,
            priority: 0.5,
            reason: "not practised yet",
          });
        }
        for (const rule of lesson.grammar) {
          if (seen.has(rule.id)) continue;
          items.push({
            itemId: rule.id,
            itemType: "grammar",
            lessonId: lesson.id,
            priority: 0.45,
            reason: "not practised yet",
          });
        }
      }
    }
  }

  return items.sort((a, b) => b.priority - a.priority).slice(0, limit);
}

export interface MasterySummary {
  total: number;
  mastered: number;
  learning: number;
  weak: number;
  dueNow: number;
  /** Mean retrievability across all tracked items, 0–1. */
  retention: number;
}

/** Aggregate mastery for the dashboard gauges. */
export function summariseMastery(
  records: MasteryRecord[],
  type: MasteryItemType | "all" = "all",
  now: Date = new Date(),
): MasterySummary {
  const relevant = type === "all" ? records : records.filter((r) => r.itemType === type);
  if (relevant.length === 0) {
    return { total: 0, mastered: 0, learning: 0, weak: 0, dueNow: 0, retention: 0 };
  }

  let mastered = 0;
  let weak = 0;
  let dueNow = 0;
  let retentionSum = 0;

  for (const record of relevant) {
    // "Mastered" means it has survived three spaced reviews and is still
    // answered reliably — not merely that it was once correct.
    if (record.review.repetitions >= 3 && accuracy(record) >= 0.85) mastered++;
    else if (isWeak(record)) weak++;
    if (record.review.dueAt.getTime() <= now.getTime()) dueNow++;
    retentionSum += retrievability(record.review, now);
  }

  return {
    total: relevant.length,
    mastered,
    learning: relevant.length - mastered - weak,
    weak,
    dueNow,
    retention: retentionSum / relevant.length,
  };
}
