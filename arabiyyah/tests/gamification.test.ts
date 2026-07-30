import { describe, expect, it } from "vitest";

import {
  evaluateAchievements,
  freezesEarned,
  levelForXp,
  levelProgress,
  recordStudyDay,
  studyDay,
  xpFor,
  xpForLevel,
  type StreakState,
} from "@/lib/gamification";

describe("xpFor", () => {
  it("pays more for harder work", () => {
    const easy = xpFor({ type: "exercise-correct", difficulty: 1 });
    const hard = xpFor({ type: "exercise-correct", difficulty: 5 });
    expect(hard).toBeGreaterThan(easy);
  });

  it("pays less when the student leaned on hints", () => {
    const unaided = xpFor({ type: "exercise-correct", difficulty: 2 });
    const hinted = xpFor({ type: "exercise-correct", difficulty: 2, hintsUsed: 2 });
    expect(hinted).toBeLessThan(unaided);
  });

  it("rewards recovering an item that was previously weak", () => {
    const ordinary = xpFor({ type: "revision-item", difficulty: 2 });
    const recovery = xpFor({ type: "revision-item", difficulty: 2, wasWeak: true });
    expect(recovery).toBeGreaterThan(ordinary);
  });

  it("scales with how well the work was done", () => {
    const perfect = xpFor({ type: "quiz-complete", score: 1 });
    const scraped = xpFor({ type: "quiz-complete", score: 0.4 });
    expect(perfect).toBeGreaterThan(scraped);
  });

  it("never pays zero", () => {
    expect(xpFor({ type: "exercise-attempt", score: 0, hintsUsed: 10 })).toBeGreaterThanOrEqual(1);
  });
});

describe("levels", () => {
  it("starts every student at level 1", () => {
    expect(levelForXp(0)).toBe(1);
    expect(xpForLevel(1)).toBe(0);
  });

  it("increases monotonically with XP", () => {
    let previous = 0;
    for (const xp of [0, 100, 500, 2000, 10_000]) {
      const level = levelForXp(xp);
      expect(level).toBeGreaterThanOrEqual(previous);
      previous = level;
    }
  });

  it("needs progressively more XP for each level", () => {
    const second = xpForLevel(3) - xpForLevel(2);
    const tenth = xpForLevel(11) - xpForLevel(10);
    expect(tenth).toBeGreaterThan(second);
  });

  it("reports progress within the current level", () => {
    const progress = levelProgress(xpForLevel(4));
    expect(progress.level).toBe(4);
    expect(progress.intoLevel).toBe(0);
    expect(progress.fraction).toBe(0);
  });
});

describe("studyDay", () => {
  it("uses the student's own timezone, not the server's", () => {
    // 22:00 UTC is already the next day in Melbourne.
    const instant = new Date("2026-03-01T22:00:00Z");
    expect(studyDay(instant, "UTC")).toBe("2026-03-01");
    expect(studyDay(instant, "Australia/Melbourne")).toBe("2026-03-02");
  });
});

describe("streaks", () => {
  const fresh: StreakState = { current: 0, longest: 0, lastStudyDay: null, freezes: 0 };

  it("starts a streak on the first study day", () => {
    expect(recordStudyDay(fresh, "2026-03-01")).toMatchObject({ current: 1, longest: 1 });
  });

  it("extends on consecutive days", () => {
    let state = recordStudyDay(fresh, "2026-03-01");
    state = recordStudyDay(state, "2026-03-02");
    state = recordStudyDay(state, "2026-03-03");
    expect(state.current).toBe(3);
    expect(state.longest).toBe(3);
  });

  it("is idempotent within the same day", () => {
    const first = recordStudyDay(fresh, "2026-03-01");
    expect(recordStudyDay(first, "2026-03-01")).toBe(first);
  });

  it("resets after a missed day when no freeze is available", () => {
    let state = recordStudyDay(fresh, "2026-03-01");
    state = recordStudyDay(state, "2026-03-02");
    state = recordStudyDay(state, "2026-03-05");
    expect(state.current).toBe(1);
    expect(state.longest).toBe(2);
  });

  it("spends a freeze to survive a single missed day", () => {
    let state: StreakState = { current: 5, longest: 5, lastStudyDay: "2026-03-01", freezes: 1 };
    state = recordStudyDay(state, "2026-03-03");
    expect(state.current).toBe(6);
    expect(state.freezes).toBe(0);
  });

  it("does not spend a freeze on a two-day gap", () => {
    let state: StreakState = { current: 5, longest: 5, lastStudyDay: "2026-03-01", freezes: 1 };
    state = recordStudyDay(state, "2026-03-04");
    expect(state.current).toBe(1);
    expect(state.freezes).toBe(1);
  });

  it("ignores an out-of-order event", () => {
    const state: StreakState = { current: 3, longest: 3, lastStudyDay: "2026-03-05", freezes: 0 };
    expect(recordStudyDay(state, "2026-03-01")).toBe(state);
  });

  it("earns one freeze per week, capped", () => {
    expect(freezesEarned(6)).toBe(0);
    expect(freezesEarned(7)).toBe(1);
    expect(freezesEarned(100)).toBe(3);
  });
});

describe("achievements", () => {
  const empty = {
    lessonsCompleted: 0,
    vocabularyMastered: 0,
    grammarMastered: 0,
    currentStreak: 0,
    perfectQuizzes: 0,
    speakingAttempts: 0,
    homeworkOnTime: 0,
  };

  it("earns nothing at the start", () => {
    expect(evaluateAchievements(empty).every((a) => !a.earned)).toBe(true);
  });

  it("earns the first-lesson badge after one lesson", () => {
    const achievements = evaluateAchievements({ ...empty, lessonsCompleted: 1 });
    expect(achievements.find((a) => a.id === "first-lesson")?.earned).toBe(true);
    expect(achievements.find((a) => a.id === "unit-one")?.earned).toBe(false);
  });

  it("reports partial progress towards unearned badges", () => {
    const achievements = evaluateAchievements({ ...empty, vocabularyMastered: 50 });
    expect(achievements.find((a) => a.id === "hundred-words")?.progress).toBeCloseTo(0.5);
  });

  it("caps progress at 1", () => {
    const achievements = evaluateAchievements({ ...empty, currentStreak: 500 });
    expect(achievements.find((a) => a.id === "week-streak")?.progress).toBe(1);
  });
});
