/**
 * Spaced repetition, SM-2 with the adjustments language learning needs.
 *
 * Three departures from textbook SM-2:
 *
 *  - An item that has never been recalled successfully is not scheduled a day
 *    out when it is missed. It has not been forgotten, it has not been learnt,
 *    and the session the student is currently in is where that gets fixed.
 *  - A lapse does not reset the interval to 1 day outright. Vocabulary a
 *    student has known for months and briefly blanks on does not need to be
 *    relearned from scratch, so lapsed intervals are damped rather than reset;
 *    repeated lapses ratchet the damping down.
 *  - Quality is derived from observable behaviour (correctness, hints,
 *    hesitation) rather than asked for. Students are poor judges of their own
 *    recall, and a self-report dialog after every card is friction.
 */

/** SM-2 quality: 0 = blackout, 3 = correct but hard, 5 = instant recall. */
export type ReviewQuality = 0 | 1 | 2 | 3 | 4 | 5;

export interface ReviewState {
  /** Consecutive successful reviews. Reset on a lapse. */
  repetitions: number;
  /** Days until the next review. */
  intervalDays: number;
  /** SM-2 ease factor, clamped to [1.3, 2.8]. */
  easeFactor: number;
  /** Total times this item has been forgotten. */
  lapses: number;
  dueAt: Date;
  lastReviewedAt: Date | null;
}

/** How long a never-yet-learnt item waits before it comes back in-session. */
export const RELEARN_MINUTES = 10;

export const MIN_EASE = 1.3;
export const MAX_EASE = 2.8;
const DAY_MS = 24 * 60 * 60 * 1000;

export function initialReviewState(now: Date = new Date()): ReviewState {
  return {
    repetitions: 0,
    intervalDays: 0,
    easeFactor: 2.5,
    lapses: 0,
    dueAt: now,
    lastReviewedAt: null,
  };
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + Math.round(days * DAY_MS));
}

function clampEase(ease: number): number {
  return Math.min(MAX_EASE, Math.max(MIN_EASE, ease));
}

/**
 * Apply a review outcome and return the next state.
 *
 * Pure: takes `now` explicitly so scheduling is deterministic under test.
 */
export function review(state: ReviewState, quality: ReviewQuality, now: Date = new Date()): ReviewState {
  const passed = quality >= 3;

  // Standard SM-2 ease adjustment.
  const easeFactor = clampEase(
    state.easeFactor + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02)),
  );

  if (!passed) {
    const lapses = state.lapses + 1;

    // An item that has never been recalled successfully is not "forgotten" —
    // it has not been learnt yet. Sending it away for a day would waste the
    // session the student is in, so it comes back within it.
    if (state.repetitions === 0) {
      return {
        repetitions: 0,
        intervalDays: 0,
        easeFactor,
        lapses,
        dueAt: new Date(now.getTime() + RELEARN_MINUTES * 60_000),
        lastReviewedAt: now,
      };
    }

    // Damped relearning: keep a fraction of what was already earned, but give
    // less credit to items that keep slipping.
    const retention = Math.max(0.15, 0.5 - lapses * 0.1);
    const intervalDays = Math.max(1, Math.round(state.intervalDays * retention));
    return {
      repetitions: 0,
      intervalDays,
      easeFactor,
      lapses,
      dueAt: addDays(now, intervalDays),
      lastReviewedAt: now,
    };
  }

  const repetitions = state.repetitions + 1;
  let intervalDays: number;
  if (repetitions === 1) {
    intervalDays = 1;
  } else if (repetitions === 2) {
    intervalDays = 6;
  } else {
    intervalDays = Math.round(state.intervalDays * easeFactor);
  }

  // A hesitant pass should not earn a full-length interval.
  if (quality === 3) intervalDays = Math.max(1, Math.round(intervalDays * 0.8));

  return {
    repetitions,
    intervalDays,
    easeFactor,
    lapses: state.lapses,
    dueAt: addDays(now, intervalDays),
    lastReviewedAt: now,
  };
}

export interface OutcomeSignals {
  correct: boolean;
  /** Hints revealed before answering. */
  hintsUsed?: number;
  /** How long the student took, in milliseconds. */
  responseMs?: number;
  /** Expected time for a confident answer to this item type. */
  expectedMs?: number;
  /** Set when the answer was right except for harakat, spelling and the like. */
  nearMiss?: boolean;
}

/**
 * Turn observable behaviour into an SM-2 quality.
 *
 * A near miss is graded 2 rather than 0: the student clearly retrieved the
 * word, so treating it as a blackout would over-drill something they nearly
 * know, while a pass would let a real spelling error go unpractised.
 */
export function qualityFromOutcome(signals: OutcomeSignals): ReviewQuality {
  const { correct, hintsUsed = 0, responseMs, expectedMs = 8000, nearMiss = false } = signals;

  if (!correct) return nearMiss ? 2 : hintsUsed > 0 ? 1 : 0;

  let quality = 5;
  if (hintsUsed >= 2) quality -= 2;
  else if (hintsUsed === 1) quality -= 1;

  if (responseMs !== undefined) {
    if (responseMs > expectedMs * 2) quality -= 1;
    else if (responseMs < expectedMs * 0.5 && quality === 5) quality = 5;
  }

  return Math.max(3, Math.min(5, quality)) as ReviewQuality;
}

/** Items due at or before `now`, hardest-first. */
export function selectDue<T extends { review: ReviewState }>(items: T[], now: Date = new Date()): T[] {
  return items
    .filter((item) => item.review.dueAt.getTime() <= now.getTime())
    .sort((a, b) => {
      const overdueA = now.getTime() - a.review.dueAt.getTime();
      const overdueB = now.getTime() - b.review.dueAt.getTime();
      // Most overdue first; ties broken by weakest ease.
      return overdueB - overdueA || a.review.easeFactor - b.review.easeFactor;
    });
}

/**
 * Estimated probability the student still knows the item, using an exponential
 * forgetting curve whose decay is set by the item's own ease factor.
 *
 * Used for the mastery dashboard and to pick "forgotten words" for revision.
 */
export function retrievability(state: ReviewState, now: Date = new Date()): number {
  if (!state.lastReviewedAt || state.intervalDays === 0) return 0;
  const elapsedDays = (now.getTime() - state.lastReviewedAt.getTime()) / DAY_MS;
  if (elapsedDays <= 0) return 1;
  // Stability scales with the interval the item earned.
  const stability = Math.max(0.5, state.intervalDays * (state.easeFactor / 2.5));
  return Math.exp(-elapsedDays / stability);
}
