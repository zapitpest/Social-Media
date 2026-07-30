import { describe, expect, it } from "vitest";

import { gradeExercise, summariseAttempt, type GradedAnswer } from "@/lib/grading/grade";
import type { Exercise } from "@/lib/curriculum/schema";

import { makeExercise } from "./helpers/curriculum";

const base = { page: { start: 1 }, sourceStatus: "placeholder" as const, hints: [], targets: [] };

describe("text answers", () => {
  const exercise = makeExercise({
    id: "e1",
    kind: "translate-to-arabic",
    prompt: "teacher",
    answer: { accepted: ["أُسْتَاذٌ", "مُدَرِّسٌ"], canonical: "أُسْتَاذٌ" },
  });

  it("accepts an exact match with full marks", () => {
    const result = gradeExercise(exercise, { kind: "text", value: "أُسْتَاذٌ" });
    expect(result.correct).toBe(true);
    expect(result.score).toBe(1);
    expect(result.nearMiss).toBe(false);
  });

  it("accepts any of the listed alternatives", () => {
    expect(gradeExercise(exercise, { kind: "text", value: "مُدَرِّسٌ" }).correct).toBe(true);
  });

  it("accepts an unvocalised answer but names the gap", () => {
    const result = gradeExercise(exercise, { kind: "text", value: "أستاذ" });
    expect(result.correct).toBe(true);
    expect(result.nearMiss).toBe(true);
    expect(result.discrepancies).toContain("harakat");
    expect(result.score).toBeLessThan(1);
  });

  it("accepts a bare alif for a hamzated one", () => {
    // Students type what their keyboard gives them; this is not a vocabulary error.
    expect(gradeExercise(exercise, { kind: "text", value: "استاذ" }).correct).toBe(true);
  });

  it("marks a wrong answer without saying 'wrong'", () => {
    const result = gradeExercise(exercise, { kind: "text", value: "كتاب" });
    expect(result.correct).toBe(false);
    expect(result.feedback.toLowerCase()).not.toContain("wrong");
    expect(result.feedback.toLowerCase()).not.toContain("incorrect");
  });

  it("gives partial credit and specific feedback for a near miss", () => {
    const result = gradeExercise(exercise, { kind: "text", value: "أُسْتَاذْ" });
    expect(result.score).toBeGreaterThan(0);
  });

  it("invites an attempt rather than marking a blank answer", () => {
    const result = gradeExercise(exercise, { kind: "text", value: "   " });
    expect(result.correct).toBe(false);
    expect(result.score).toBe(0);
    expect(result.feedback).toMatch(/have a go/i);
  });

  it("trims surrounding whitespace", () => {
    expect(gradeExercise(exercise, { kind: "text", value: "  أُسْتَاذٌ  " }).score).toBe(1);
  });
});

describe("multiple choice", () => {
  const exercise: Exercise = {
    ...base,
    id: "e2",
    kind: "multiple-choice",
    skill: "grammar",
    difficulty: 1,
    prompt: "Which is feminine?",
    options: ["طَالِبٌ", "طَالِبَةٌ"],
    correctIndex: 1,
  };

  it("marks the right option correct", () => {
    expect(gradeExercise(exercise, { kind: "choice", index: 1 }).correct).toBe(true);
  });

  it("marks a wrong option incorrect and names the canonical answer", () => {
    const result = gradeExercise(exercise, { kind: "choice", index: 0 });
    expect(result.correct).toBe(false);
    expect(result.canonical).toBe("طَالِبَةٌ");
  });

  it("rejects a response of the wrong shape", () => {
    expect(gradeExercise(exercise, { kind: "text", value: "طَالِبَةٌ" }).correct).toBe(false);
  });
});

describe("arrange sentence", () => {
  const exercise: Exercise = {
    ...base,
    id: "e3",
    kind: "arrange-sentence",
    skill: "grammar",
    difficulty: 2,
    prompt: "Arrange.",
    tokens: ["أَنَا", "طَالِبٌ"],
  };

  it("accepts the correct order", () => {
    const result = gradeExercise(exercise, { kind: "ordering", tokens: ["أَنَا", "طَالِبٌ"] });
    expect(result.correct).toBe(true);
    expect(result.score).toBe(1);
  });

  it("gives partial credit for a partly correct order", () => {
    const result = gradeExercise(exercise, { kind: "ordering", tokens: ["طَالِبٌ", "أَنَا"] });
    expect(result.correct).toBe(false);
    expect(result.score).toBe(0);
    expect(result.discrepancies).toContain("word-order");
  });

  it("ignores harakat differences in the tokens", () => {
    const result = gradeExercise(exercise, { kind: "ordering", tokens: ["أنا", "طالب"] });
    expect(result.correct).toBe(true);
  });
});

describe("match pairs", () => {
  const exercise: Exercise = {
    ...base,
    id: "e4",
    kind: "match-pairs",
    skill: "vocabulary",
    difficulty: 2,
    prompt: "Match.",
    pairs: [
      { left: "أَبٌ", right: "father" },
      { left: "أُمٌّ", right: "mother" },
    ],
  };

  it("marks a complete match correct", () => {
    const result = gradeExercise(exercise, {
      kind: "pairs",
      pairs: [
        { left: "أَبٌ", right: "father" },
        { left: "أُمٌّ", right: "mother" },
      ],
    });
    expect(result.correct).toBe(true);
    expect(result.score).toBe(1);
  });

  it("scores a half-finished match proportionally", () => {
    const result = gradeExercise(exercise, {
      kind: "pairs",
      pairs: [
        { left: "أَبٌ", right: "father" },
        { left: "أُمٌّ", right: "father" },
      ],
    });
    expect(result.score).toBe(0.5);
    expect(result.feedback).toContain("1 of 2");
  });
});

describe("open-ended work", () => {
  it("defers writing to the AI marker", () => {
    const exercise: Exercise = {
      ...base,
      id: "e5",
      kind: "write",
      skill: "writing",
      difficulty: 3,
      prompt: "Introduce yourself.",
      rubric: ["Uses اِسْمِي."],
    };
    expect(gradeExercise(exercise, { kind: "text", value: "اِسْمِي خَالِدٌ" }).requiresAiReview).toBe(
      true,
    );
  });

  it("defers speaking to the speech pipeline", () => {
    const exercise: Exercise = {
      ...base,
      id: "e6",
      kind: "speak",
      skill: "speaking",
      difficulty: 2,
      prompt: "Say it.",
      target: "السَّلَامُ عَلَيْكُمْ",
    };
    expect(gradeExercise(exercise, { kind: "text", value: "" }).requiresAiReview).toBe(true);
  });
});

describe("summariseAttempt", () => {
  const graded = (correct: boolean, score: number): GradedAnswer => ({
    correct,
    nearMiss: false,
    score,
    discrepancies: [],
    feedback: "",
    canonical: "",
    requiresAiReview: false,
  });

  it("aggregates scores into a percentage", () => {
    const summary = summariseAttempt([graded(true, 1), graded(true, 0.9), graded(false, 0)]);
    expect(summary.total).toBe(3);
    expect(summary.correct).toBe(2);
    expect(summary.percentage).toBe(63);
  });

  it("handles an empty attempt", () => {
    expect(summariseAttempt([])).toEqual({ score: 0, correct: 0, total: 0, percentage: 0 });
  });
});
