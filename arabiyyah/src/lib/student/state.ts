import type { Curriculum, Exercise, Lesson } from "@/lib/curriculum/schema";
import { getLessonById, getLessons } from "@/lib/curriculum/queries";
import type { GradedAnswer } from "@/lib/grading/grade";
import {
  evaluateAchievements,
  freezesEarned,
  recordStudyDay,
  xpFor,
  type StreakState,
  type XpEventType,
} from "@/lib/gamification";
import type { MasteryRecord } from "@/lib/srs/queue";
import { initialReviewState, qualityFromOutcome, review } from "@/lib/srs/sm2";

/**
 * Student state and the transitions over it.
 *
 * Every mutation is a pure function from state to state. Persistence is a
 * separate concern (`store.ts`), which means the rules that decide when a
 * lesson is finished, how much XP an answer is worth and when a word is due
 * again can be tested without a database — and stay identical whether the
 * platform is running against Postgres or in offline mode.
 */

export type LessonStage =
  | "learn"
  | "vocabulary"
  | "dialogue"
  | "grammar"
  | "writing"
  | "speaking"
  | "quiz";

export const LESSON_STAGES: LessonStage[] = [
  "learn",
  "vocabulary",
  "dialogue",
  "grammar",
  "writing",
  "speaking",
  "quiz",
];

export interface LessonProgress {
  lessonId: string;
  lessonOrder: number;
  status: "not-started" | "in-progress" | "completed";
  stages: Partial<Record<LessonStage, boolean>>;
  bestQuizScore: number | null;
  secondsStudied: number;
  completedAt: string | null;
}

export interface FlashcardState {
  itemId: string;
  favourite: boolean;
  difficult: boolean;
  note?: string;
}

export interface AttemptRecord {
  exerciseId: string;
  lessonId: string;
  correct: boolean;
  score: number;
  at: string;
}

export interface StudentState {
  id: string;
  displayName: string;
  bookId: string;
  /** Where the student is in the book. Drives the tutor's curriculum scope. */
  lessonOrder: number;
  timeZone: string;

  progress: Record<string, LessonProgress>;
  mastery: Record<string, MasteryRecord>;
  flashcards: Record<string, FlashcardState>;
  recentAttempts: AttemptRecord[];

  totalXp: number;
  coins: number;
  streak: StreakState;

  preferences: {
    showTransliteration: boolean;
    showHarakat: boolean;
    dailyGoalMinutes: number;
  };
}

export function createStudent(params: {
  id: string;
  displayName?: string;
  bookId: string;
  timeZone?: string;
}): StudentState {
  return {
    id: params.id,
    displayName: params.displayName ?? "Student",
    bookId: params.bookId,
    lessonOrder: 1,
    timeZone: params.timeZone ?? "UTC",
    progress: {},
    mastery: {},
    flashcards: {},
    recentAttempts: [],
    totalXp: 0,
    coins: 0,
    streak: { current: 0, longest: 0, lastStudyDay: null, freezes: 0 },
    preferences: { showTransliteration: true, showHarakat: true, dailyGoalMinutes: 20 },
  };
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

export function lessonProgress(state: StudentState, lesson: Lesson): LessonProgress {
  return (
    state.progress[lesson.id] ?? {
      lessonId: lesson.id,
      lessonOrder: lesson.order,
      status: "not-started",
      stages: {},
      bestQuizScore: null,
      secondsStudied: 0,
      completedAt: null,
    }
  );
}

/** 0–1 completion of a lesson, by stage. */
export function lessonCompletion(state: StudentState, lesson: Lesson): number {
  const progress = lessonProgress(state, lesson);
  const applicable = applicableStages(lesson);
  if (applicable.length === 0) return progress.status === "completed" ? 1 : 0;
  const done = applicable.filter((stage) => progress.stages[stage]).length;
  return done / applicable.length;
}

/**
 * Stages a lesson actually has.
 *
 * A lesson with no dialogue should not sit permanently at 6/7 complete, so
 * stages the content does not support are excluded from the denominator.
 */
export function applicableStages(lesson: Lesson): LessonStage[] {
  return LESSON_STAGES.filter((stage) => {
    switch (stage) {
      case "learn":
        return lesson.introduction.length > 0;
      case "vocabulary":
        return lesson.vocabulary.length > 0;
      case "dialogue":
        return lesson.conversations.length > 0;
      case "grammar":
        return lesson.grammar.length > 0;
      case "writing":
        return lesson.exercises.some((e) => e.kind === "write");
      case "speaking":
        return lesson.exercises.some((e) => e.kind === "speak");
      case "quiz":
        return lesson.quiz.length > 0;
    }
  });
}

/** The lesson a student should open when they press "Continue". */
export function continueLesson(state: StudentState, curriculum: Curriculum): Lesson | undefined {
  const lessons = getLessons(curriculum, state.bookId);

  // An unfinished lesson at or before the current position comes first.
  const unfinished = lessons.find(
    (lesson) =>
      lesson.order <= state.lessonOrder && lessonProgress(state, lesson).status !== "completed",
  );
  if (unfinished) return unfinished;

  return lessons.find((lesson) => lesson.order > state.lessonOrder) ?? lessons[lessons.length - 1];
}

export function masteryRecords(state: StudentState): MasteryRecord[] {
  return Object.values(state.mastery);
}

/** Curriculum ids the student is currently weakest on. */
export function weakItemIds(state: StudentState, limit = 5): string[] {
  return masteryRecords(state)
    .filter((r) => r.attempts >= 2 && r.correct / r.attempts < 0.7)
    .sort((a, b) => a.correct / a.attempts - b.correct / b.attempts)
    .slice(0, limit)
    .map((r) => r.itemId);
}

export function achievementContext(state: StudentState) {
  const records = masteryRecords(state);
  const mastered = (type: MasteryRecord["itemType"]) =>
    records.filter(
      (r) => r.itemType === type && r.review.repetitions >= 3 && r.correct / Math.max(1, r.attempts) >= 0.85,
    ).length;

  return {
    lessonsCompleted: Object.values(state.progress).filter((p) => p.status === "completed").length,
    vocabularyMastered: mastered("vocabulary"),
    grammarMastered: mastered("grammar"),
    currentStreak: state.streak.current,
    perfectQuizzes: Object.values(state.progress).filter((p) => p.bestQuizScore === 1).length,
    speakingAttempts: state.recentAttempts.filter((a) => a.exerciseId.includes("speak")).length,
    homeworkOnTime: 0,
  };
}

export function achievements(state: StudentState) {
  return evaluateAchievements(achievementContext(state));
}

// ---------------------------------------------------------------------------
// Transitions
// ---------------------------------------------------------------------------

function awardXp(state: StudentState, type: XpEventType, options: Parameters<typeof xpFor>[0]) {
  const amount = xpFor({ ...options, type });
  return {
    ...state,
    totalXp: state.totalXp + amount,
    coins: state.coins + Math.ceil(amount / 5),
  };
}

function withProgress(
  state: StudentState,
  lesson: Lesson,
  update: (current: LessonProgress) => LessonProgress,
): StudentState {
  const current = lessonProgress(state, lesson);
  return { ...state, progress: { ...state.progress, [lesson.id]: update(current) } };
}

/** Called whenever the student does anything, to keep the streak alive. */
export function touchStudyDay(state: StudentState, day: string): StudentState {
  const streak = recordStudyDay(state.streak, day);
  if (streak === state.streak) return state;

  const withFreezes = { ...streak, freezes: Math.max(streak.freezes, freezesEarned(streak.current)) };
  const awarded = streak.current > state.streak.current ? xpFor({ type: "streak-day" }) : 0;

  return { ...state, streak: withFreezes, totalXp: state.totalXp + awarded };
}

export function openLesson(state: StudentState, lesson: Lesson): StudentState {
  const next = withProgress(state, lesson, (current) => ({
    ...current,
    status: current.status === "completed" ? "completed" : "in-progress",
  }));

  // Opening a later lesson advances the student's position, which widens the
  // tutor's curriculum scope. It never moves backwards: revisiting lesson 1
  // should not re-hide everything learnt since.
  return { ...next, lessonOrder: Math.max(next.lessonOrder, lesson.order) };
}

export function completeStage(
  state: StudentState,
  lesson: Lesson,
  stage: LessonStage,
): StudentState {
  const next = withProgress(state, lesson, (current) => ({
    ...current,
    status: "in-progress",
    stages: { ...current.stages, [stage]: true },
  }));

  const applicable = applicableStages(lesson);
  const progress = next.progress[lesson.id]!;
  const finished = applicable.every((s) => progress.stages[s]);

  if (!finished) return next;

  const completed = withProgress(next, lesson, (current) => ({
    ...current,
    status: "completed",
    completedAt: new Date().toISOString(),
  }));

  return awardXp(completed, "lesson-complete", {
    type: "lesson-complete",
    difficulty: lesson.difficulty,
  });
}

export function recordQuizResult(
  state: StudentState,
  lesson: Lesson,
  score: number,
): StudentState {
  const withScore = withProgress(state, lesson, (current) => ({
    ...current,
    bestQuizScore: Math.max(current.bestQuizScore ?? 0, score),
  }));

  const awarded = awardXp(withScore, "quiz-complete", { type: "quiz-complete", score });
  return completeStage(awarded, lesson, "quiz");
}

export interface AttemptInput {
  exercise: Exercise;
  lesson: Lesson;
  result: GradedAnswer;
  hintsUsed?: number;
  responseMs?: number;
  now?: Date;
}

/**
 * Record one answer: XP, spaced-repetition state for everything the exercise
 * targets, and a rolling attempt history for the "mistakes only" revision mode.
 */
export function recordAttempt(state: StudentState, input: AttemptInput): StudentState {
  const { exercise, lesson, result, hintsUsed = 0, responseMs, now = new Date() } = input;

  const quality = qualityFromOutcome({
    correct: result.correct,
    hintsUsed,
    responseMs,
    nearMiss: result.nearMiss,
  });

  const mastery = { ...state.mastery };

  // An exercise can drill several items at once; each gets its own schedule.
  const targets = exercise.targets.length > 0 ? exercise.targets : inferTargets(exercise, lesson);

  let recoveredWeakItem = false;

  for (const itemId of targets) {
    const itemType = lesson.grammar.some((g) => g.id === itemId) ? "grammar" : "vocabulary";
    const existing = mastery[itemId] ?? {
      itemId,
      itemType,
      lessonId: lesson.id,
      review: initialReviewState(now),
      attempts: 0,
      correct: 0,
      lastIncorrectAt: null,
    };

    const wasWeak = existing.attempts >= 3 && existing.correct / existing.attempts < 0.7;
    if (wasWeak && result.correct) recoveredWeakItem = true;

    mastery[itemId] = {
      ...existing,
      review: review(existing.review, quality, now),
      attempts: existing.attempts + 1,
      correct: existing.correct + (result.correct ? 1 : 0),
      lastIncorrectAt: result.correct ? existing.lastIncorrectAt : now,
    };
  }

  const withMastery: StudentState = {
    ...state,
    mastery,
    recentAttempts: [
      { exerciseId: exercise.id, lessonId: lesson.id, correct: result.correct, score: result.score, at: now.toISOString() },
      ...state.recentAttempts,
    ].slice(0, 200),
  };

  return awardXp(withMastery, result.correct ? "exercise-correct" : "exercise-attempt", {
    type: result.correct ? "exercise-correct" : "exercise-attempt",
    difficulty: exercise.difficulty,
    score: result.score,
    hintsUsed,
    wasWeak: recoveredWeakItem,
  });
}

/**
 * Exercises transcribed without explicit targets still need to feed the
 * scheduler, so fall back to any vocabulary or grammar item whose text appears
 * in the exercise.
 */
function inferTargets(exercise: Exercise, lesson: Lesson): string[] {
  const haystack = [
    exercise.prompt,
    "answer" in exercise ? exercise.answer.canonical : "",
    "target" in exercise ? exercise.target : "",
    "tokens" in exercise ? exercise.tokens.join(" ") : "",
  ].join(" ");

  const matches = lesson.vocabulary
    .filter((v) => haystack.includes(v.arabic) || haystack.includes(v.harakat))
    .map((v) => v.id);

  return matches.length > 0 ? matches : lesson.vocabulary.slice(0, 1).map((v) => v.id);
}

export function toggleFlashcardFlag(
  state: StudentState,
  itemId: string,
  flag: "favourite" | "difficult",
): StudentState {
  const current = state.flashcards[itemId] ?? { itemId, favourite: false, difficult: false };
  return {
    ...state,
    flashcards: { ...state.flashcards, [itemId]: { ...current, [flag]: !current[flag] } },
  };
}

export function setPreference<K extends keyof StudentState["preferences"]>(
  state: StudentState,
  key: K,
  value: StudentState["preferences"][K],
): StudentState {
  return { ...state, preferences: { ...state.preferences, [key]: value } };
}

/** Jump the student to a lesson explicitly, e.g. from the book map. */
export function setPosition(state: StudentState, curriculum: Curriculum, lessonId: string): StudentState {
  const lesson = getLessonById(curriculum, lessonId);
  if (!lesson) return state;
  return openLesson(state, lesson);
}
