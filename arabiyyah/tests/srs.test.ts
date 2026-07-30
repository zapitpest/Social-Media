import { describe, expect, it } from "vitest";

import {
  initialReviewState,
  MIN_EASE,
  qualityFromOutcome,
  retrievability,
  review,
  selectDue,
  type ReviewState,
} from "@/lib/srs/sm2";
import { buildRevisionQueue, summariseMastery, type MasteryRecord } from "@/lib/srs/queue";
import { buildScope } from "@/lib/curriculum/scope";

import { makeCurriculum, makeLesson, makeVocab } from "./helpers/curriculum";

const NOW = new Date("2026-03-01T09:00:00Z");
const daysLater = (n: number) => new Date(NOW.getTime() + n * 86_400_000);

describe("review scheduling", () => {
  it("starts a new item due immediately", () => {
    const state = initialReviewState(NOW);
    expect(state.dueAt).toEqual(NOW);
    expect(state.repetitions).toBe(0);
  });

  it("uses the classic 1-day then 6-day steps", () => {
    let state = initialReviewState(NOW);
    state = review(state, 5, NOW);
    expect(state.intervalDays).toBe(1);
    state = review(state, 5, daysLater(1));
    expect(state.intervalDays).toBe(6);
  });

  it("grows the interval by the ease factor thereafter", () => {
    let state = initialReviewState(NOW);
    state = review(state, 5, NOW);
    state = review(state, 5, daysLater(1));
    const beforeInterval = state.intervalDays;
    state = review(state, 5, daysLater(7));
    expect(state.intervalDays).toBeGreaterThan(beforeInterval);
  });

  it("gives a hesitant pass a shorter interval than a confident one", () => {
    let confident = initialReviewState(NOW);
    let hesitant = initialReviewState(NOW);
    confident = review(review(confident, 5, NOW), 5, daysLater(1));
    hesitant = review(review(hesitant, 5, NOW), 3, daysLater(1));
    expect(hesitant.intervalDays).toBeLessThan(confident.intervalDays);
  });

  it("damps rather than resets the interval on a lapse", () => {
    let state = initialReviewState(NOW);
    state = review(state, 5, NOW);
    state = review(state, 5, daysLater(1));
    state = review(state, 5, daysLater(7));
    const mature = state.intervalDays;

    state = review(state, 1, daysLater(30));
    // A long-known word that is briefly forgotten should not go back to day one.
    expect(state.intervalDays).toBeGreaterThan(1);
    expect(state.intervalDays).toBeLessThan(mature);
    expect(state.repetitions).toBe(0);
    expect(state.lapses).toBe(1);
  });

  it("damps harder each time an item lapses again", () => {
    let state: ReviewState = {
      repetitions: 3,
      intervalDays: 40,
      easeFactor: 2.5,
      lapses: 3,
      dueAt: NOW,
      lastReviewedAt: NOW,
    };
    state = review(state, 0, NOW);
    expect(state.intervalDays).toBeLessThanOrEqual(40 * 0.2);
  });

  it("never lets the ease factor fall below the floor", () => {
    let state = initialReviewState(NOW);
    for (let i = 0; i < 20; i++) state = review(state, 0, daysLater(i));
    expect(state.easeFactor).toBeGreaterThanOrEqual(MIN_EASE);
  });
});

describe("qualityFromOutcome", () => {
  it("scores an unaided correct answer top marks", () => {
    expect(qualityFromOutcome({ correct: true })).toBe(5);
  });

  it("docks marks for hints", () => {
    expect(qualityFromOutcome({ correct: true, hintsUsed: 1 })).toBe(4);
    expect(qualityFromOutcome({ correct: true, hintsUsed: 2 })).toBe(3);
  });

  it("docks a mark for a slow answer", () => {
    expect(qualityFromOutcome({ correct: true, responseMs: 30_000, expectedMs: 8000 })).toBe(4);
  });

  it("never drops a correct answer below a pass", () => {
    expect(
      qualityFromOutcome({ correct: true, hintsUsed: 5, responseMs: 120_000 }),
    ).toBeGreaterThanOrEqual(3);
  });

  it("treats a near miss as retrieval, not blackout", () => {
    expect(qualityFromOutcome({ correct: false, nearMiss: true })).toBe(2);
    expect(qualityFromOutcome({ correct: false })).toBe(0);
  });
});

describe("selectDue", () => {
  it("returns only due items, most overdue first", () => {
    const items = [
      { id: "a", review: { ...initialReviewState(NOW), dueAt: daysLater(-1) } },
      { id: "b", review: { ...initialReviewState(NOW), dueAt: daysLater(-10) } },
      { id: "c", review: { ...initialReviewState(NOW), dueAt: daysLater(5) } },
    ];
    expect(selectDue(items, NOW).map((i) => i.id)).toEqual(["b", "a"]);
  });
});

describe("retrievability", () => {
  it("is zero for an item never reviewed", () => {
    expect(retrievability(initialReviewState(NOW), NOW)).toBe(0);
  });

  it("decays as time passes since the last review", () => {
    const state = review(review(initialReviewState(NOW), 5, NOW), 5, daysLater(1));
    const soon = retrievability(state, daysLater(2));
    const later = retrievability(state, daysLater(40));
    expect(soon).toBeGreaterThan(later);
    expect(later).toBeGreaterThanOrEqual(0);
  });
});

// ---------------------------------------------------------------------------

const curriculum = makeCurriculum([
  makeLesson({
    id: "l1",
    order: 1,
    vocabulary: [makeVocab({ id: "v.a" }), makeVocab({ id: "v.b" })],
  }),
  makeLesson({ id: "l2", order: 2, vocabulary: [makeVocab({ id: "v.c" })] }),
  makeLesson({ id: "l3", order: 3, vocabulary: [makeVocab({ id: "v.future" })] }),
]);

const scope = buildScope(curriculum, { bookId: "test-book", lessonOrder: 2 });

function record(overrides: Partial<MasteryRecord> & { itemId: string }): MasteryRecord {
  return {
    itemType: "vocabulary",
    lessonId: "l1",
    review: initialReviewState(NOW),
    attempts: 0,
    correct: 0,
    lastIncorrectAt: null,
    ...overrides,
  };
}

describe("buildRevisionQueue", () => {
  it("never surfaces an item from a lesson the student has not reached", () => {
    const queue = buildRevisionQueue({
      scope,
      records: [record({ itemId: "v.future", lessonId: "l3" })],
      mode: { kind: "book" },
      now: NOW,
    });
    expect(queue).toEqual([]);
  });

  it("selects only weak vocabulary in weak-vocabulary mode", () => {
    const queue = buildRevisionQueue({
      scope,
      records: [
        record({ itemId: "v.a", attempts: 10, correct: 3 }),
        record({ itemId: "v.b", attempts: 10, correct: 10 }),
      ],
      mode: { kind: "weak-vocabulary" },
      now: NOW,
    });
    expect(queue.map((i) => i.itemId)).toEqual(["v.a"]);
  });

  it("needs enough attempts before calling something weak", () => {
    const queue = buildRevisionQueue({
      scope,
      records: [record({ itemId: "v.a", attempts: 1, correct: 0 })],
      mode: { kind: "weak-vocabulary" },
      now: NOW,
    });
    expect(queue).toEqual([]);
  });

  it("ranks the weakest and most overdue item first", () => {
    const queue = buildRevisionQueue({
      scope,
      records: [
        record({ itemId: "v.a", attempts: 10, correct: 9, review: { ...initialReviewState(NOW), dueAt: daysLater(-1) } }),
        record({ itemId: "v.b", attempts: 10, correct: 2, review: { ...initialReviewState(NOW), dueAt: daysLater(-9) } }),
      ],
      mode: { kind: "due" },
      now: NOW,
    });
    expect(queue[0]?.itemId).toBe("v.b");
  });

  it("picks up items answered incorrectly in mistakes mode", () => {
    const queue = buildRevisionQueue({
      scope,
      records: [
        record({ itemId: "v.a", lastIncorrectAt: daysLater(-1) }),
        record({ itemId: "v.b" }),
      ],
      mode: { kind: "mistakes" },
      now: NOW,
    });
    expect(queue.map((i) => i.itemId)).toEqual(["v.a"]);
  });

  it("scopes lesson mode to one lesson", () => {
    const queue = buildRevisionQueue({
      scope,
      records: [record({ itemId: "v.a", lessonId: "l1" }), record({ itemId: "v.c", lessonId: "l2" })],
      mode: { kind: "lesson", lessonId: "l2" },
      now: NOW,
    });
    expect(queue.map((i) => i.itemId)).toEqual(["v.c"]);
  });

  it("seeds unpractised items when full coverage is wanted", () => {
    const queue = buildRevisionQueue({
      scope,
      records: [],
      mode: { kind: "lesson", lessonId: "l1" },
      now: NOW,
      includeUnseen: true,
    });
    expect(queue.map((i) => i.itemId).sort()).toEqual(["v.a", "v.b"]);
    expect(queue[0]?.reason).toBe("not practised yet");
  });

  it("respects the limit", () => {
    const records = Array.from({ length: 50 }, (_, i) =>
      record({ itemId: i % 2 === 0 ? "v.a" : "v.b" }),
    );
    const queue = buildRevisionQueue({ scope, records, mode: { kind: "book" }, now: NOW, limit: 5 });
    expect(queue).toHaveLength(5);
  });
});

describe("summariseMastery", () => {
  it("counts an item as mastered only after repeated, reliable recall", () => {
    const summary = summariseMastery(
      [
        record({
          itemId: "v.a",
          attempts: 10,
          correct: 10,
          review: { ...initialReviewState(NOW), repetitions: 4, intervalDays: 12, lastReviewedAt: NOW },
        }),
        record({ itemId: "v.b", attempts: 1, correct: 1 }),
      ],
      "all",
      NOW,
    );
    expect(summary.mastered).toBe(1);
    expect(summary.total).toBe(2);
  });

  it("handles an empty record set", () => {
    expect(summariseMastery([], "all", NOW)).toEqual({
      total: 0,
      mastered: 0,
      learning: 0,
      weak: 0,
      dueNow: 0,
      retention: 0,
    });
  });
});

describe("first-encounter failures", () => {
  it("brings a never-learnt item back within the session, not tomorrow", () => {
    const failed = review(initialReviewState(NOW), 0, NOW);
    // Ten minutes, not a day: the student has not forgotten it, they have not
    // learnt it yet, and the session they are in is the place to fix that.
    expect(failed.dueAt.getTime() - NOW.getTime()).toBeLessThan(60 * 60 * 1000);
    expect(failed.intervalDays).toBe(0);
  });

  it("still schedules a first success a day out", () => {
    const passed = review(initialReviewState(NOW), 5, NOW);
    expect(passed.intervalDays).toBe(1);
    expect(passed.dueAt.getTime()).toBeGreaterThan(review(initialReviewState(NOW), 0, NOW).dueAt.getTime());
  });

  it("does not shortcut an item that was once known", () => {
    let state = review(initialReviewState(NOW), 5, NOW);
    state = review(state, 5, daysLater(1));
    const lapsed = review(state, 0, daysLater(7));
    expect(lapsed.intervalDays).toBeGreaterThanOrEqual(1);
  });
});
