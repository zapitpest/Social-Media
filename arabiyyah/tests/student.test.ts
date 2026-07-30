import { describe, expect, it } from "vitest";

import { gradeExercise } from "@/lib/grading/grade";
import {
  applicableStages,
  completeStage,
  continueLesson,
  createStudent,
  lessonCompletion,
  lessonProgress,
  openLesson,
  recordAttempt,
  recordQuizResult,
  toggleFlashcardFlag,
  touchStudyDay,
  weakItemIds,
  type StudentState,
} from "@/lib/student/state";

import { loadShippedCurriculum } from "./helpers/curriculum";

const curriculum = loadShippedCurriculum();
const lessons = curriculum.books[0]!.lessons;
const lessonOne = lessons[0]!;
const lessonTwo = lessons[1]!;

function fresh(): StudentState {
  return createStudent({ id: "s1", bookId: "aby-1" });
}

describe("continueLesson", () => {
  it("offers lesson one to a new student", () => {
    expect(continueLesson(fresh(), curriculum)?.id).toBe(lessonOne.id);
  });

  it("keeps offering an unfinished lesson rather than moving on", () => {
    const state = openLesson(fresh(), lessonOne);
    expect(continueLesson(state, curriculum)?.id).toBe(lessonOne.id);
  });

  it("moves to the next lesson once the current one is complete", () => {
    let state = openLesson(fresh(), lessonOne);
    for (const stage of applicableStages(lessonOne)) state = completeStage(state, lessonOne, stage);
    expect(continueLesson(state, curriculum)?.id).toBe(lessonTwo.id);
  });
});

describe("openLesson", () => {
  it("advances the student's position, widening the tutor's scope", () => {
    const state = openLesson(fresh(), lessonTwo);
    expect(state.lessonOrder).toBe(2);
  });

  it("never moves the position backwards when revisiting an earlier lesson", () => {
    // Reviewing lesson 1 must not re-hide everything learnt since.
    const advanced = openLesson(fresh(), lessonTwo);
    expect(openLesson(advanced, lessonOne).lessonOrder).toBe(2);
  });
});

describe("completeStage", () => {
  it("marks a lesson complete only once every applicable stage is done", () => {
    let state = openLesson(fresh(), lessonOne);
    const stages = applicableStages(lessonOne);

    for (const stage of stages.slice(0, -1)) {
      state = completeStage(state, lessonOne, stage);
      expect(lessonProgress(state, lessonOne).status).toBe("in-progress");
    }

    state = completeStage(state, lessonOne, stages[stages.length - 1]!);
    expect(lessonProgress(state, lessonOne).status).toBe("completed");
    expect(lessonProgress(state, lessonOne).completedAt).not.toBeNull();
  });

  it("awards XP for finishing a lesson", () => {
    let state = openLesson(fresh(), lessonOne);
    const before = state.totalXp;
    for (const stage of applicableStages(lessonOne)) state = completeStage(state, lessonOne, stage);
    expect(state.totalXp).toBeGreaterThan(before);
  });

  it("excludes stages the lesson does not have from completion", () => {
    // Every stage present in the shipped lesson counts, and no more.
    const stages = applicableStages(lessonOne);
    let state = openLesson(fresh(), lessonOne);
    for (const stage of stages) state = completeStage(state, lessonOne, stage);
    expect(lessonCompletion(state, lessonOne)).toBe(1);
  });
});

describe("recordAttempt", () => {
  const exercise = lessonOne.exercises.find((e) => e.kind === "translate-to-arabic")!;

  it("creates spaced-repetition state for the items an exercise targets", () => {
    const graded = gradeExercise(exercise, { kind: "text", value: "السَّلَامُ عَلَيْكُمْ" });
    const state = recordAttempt(fresh(), { exercise, lesson: lessonOne, result: graded });

    for (const target of exercise.targets) {
      expect(state.mastery[target]).toBeDefined();
      expect(state.mastery[target]!.attempts).toBe(1);
      expect(state.mastery[target]!.correct).toBe(1);
    }
  });

  it("records an incorrect answer for the mistakes-only queue", () => {
    const graded = gradeExercise(exercise, { kind: "text", value: "كتاب" });
    const state = recordAttempt(fresh(), { exercise, lesson: lessonOne, result: graded });

    const target = exercise.targets[0]!;
    expect(state.mastery[target]!.correct).toBe(0);
    expect(state.mastery[target]!.lastIncorrectAt).not.toBeNull();
  });

  it("schedules a correct answer further out than an incorrect one", () => {
    const target = exercise.targets[0]!;
    const right = recordAttempt(fresh(), {
      exercise,
      lesson: lessonOne,
      result: gradeExercise(exercise, { kind: "text", value: "السَّلَامُ عَلَيْكُمْ" }),
    });
    const wrong = recordAttempt(fresh(), {
      exercise,
      lesson: lessonOne,
      result: gradeExercise(exercise, { kind: "text", value: "كتاب" }),
    });

    expect(right.mastery[target]!.review.dueAt.getTime()).toBeGreaterThan(
      wrong.mastery[target]!.review.dueAt.getTime(),
    );
  });

  it("pays less XP when hints were used", () => {
    const graded = gradeExercise(exercise, { kind: "text", value: "السَّلَامُ عَلَيْكُمْ" });
    const unaided = recordAttempt(fresh(), { exercise, lesson: lessonOne, result: graded });
    const hinted = recordAttempt(fresh(), {
      exercise,
      lesson: lessonOne,
      result: graded,
      hintsUsed: 2,
    });
    expect(hinted.totalXp).toBeLessThan(unaided.totalXp);
  });

  it("caps the attempt history so state cannot grow without bound", () => {
    let state = fresh();
    const graded = gradeExercise(exercise, { kind: "text", value: "x" });
    for (let i = 0; i < 250; i++) {
      state = recordAttempt(state, { exercise, lesson: lessonOne, result: graded });
    }
    expect(state.recentAttempts).toHaveLength(200);
  });
});

describe("weakItemIds", () => {
  it("surfaces the items with the worst accuracy", () => {
    const exercise = lessonOne.exercises.find((e) => e.kind === "translate-to-arabic")!;
    let state = fresh();
    const wrong = gradeExercise(exercise, { kind: "text", value: "كتاب" });
    for (let i = 0; i < 3; i++) {
      state = recordAttempt(state, { exercise, lesson: lessonOne, result: wrong });
    }
    expect(weakItemIds(state)).toContain(exercise.targets[0]);
  });

  it("stays empty for a student who has done nothing", () => {
    expect(weakItemIds(fresh())).toEqual([]);
  });
});

describe("recordQuizResult", () => {
  it("keeps the best score across retakes", () => {
    let state = openLesson(fresh(), lessonOne);
    state = recordQuizResult(state, lessonOne, 0.9);
    state = recordQuizResult(state, lessonOne, 0.4);
    expect(lessonProgress(state, lessonOne).bestQuizScore).toBe(0.9);
  });

  it("marks the quiz stage complete", () => {
    const state = recordQuizResult(openLesson(fresh(), lessonOne), lessonOne, 0.5);
    expect(lessonProgress(state, lessonOne).stages.quiz).toBe(true);
  });
});

describe("touchStudyDay", () => {
  it("starts a streak and awards XP for it", () => {
    const state = touchStudyDay(fresh(), "2026-03-01");
    expect(state.streak.current).toBe(1);
    expect(state.totalXp).toBeGreaterThan(0);
  });

  it("does nothing on a second visit the same day", () => {
    const first = touchStudyDay(fresh(), "2026-03-01");
    expect(touchStudyDay(first, "2026-03-01")).toBe(first);
  });

  it("grants a freeze after a full week", () => {
    let state = fresh();
    for (let day = 1; day <= 8; day++) {
      state = touchStudyDay(state, `2026-03-${String(day).padStart(2, "0")}`);
    }
    expect(state.streak.current).toBe(8);
    expect(state.streak.freezes).toBeGreaterThanOrEqual(1);
  });
});

describe("toggleFlashcardFlag", () => {
  it("toggles a favourite on and off", () => {
    const on = toggleFlashcardFlag(fresh(), "word-1", "favourite");
    expect(on.flashcards["word-1"]!.favourite).toBe(true);
    expect(toggleFlashcardFlag(on, "word-1", "favourite").flashcards["word-1"]!.favourite).toBe(false);
  });

  it("keeps favourite and difficult independent", () => {
    let state = toggleFlashcardFlag(fresh(), "word-1", "favourite");
    state = toggleFlashcardFlag(state, "word-1", "difficult");
    expect(state.flashcards["word-1"]).toMatchObject({ favourite: true, difficult: true });
  });
});
