/**
 * Gamification.
 *
 * The rewards deliberately track *learning* rather than *activity*: XP is
 * weighted by difficulty and by whether an item was recalled unaided, so
 * grinding easy cards pays far less than clearing a weak-vocabulary queue. A
 * student optimising for XP ends up doing the thing that actually helps them.
 */

export type XpEventType =
  | "exercise-correct"
  | "exercise-attempt"
  | "lesson-complete"
  | "quiz-complete"
  | "homework-complete"
  | "revision-item"
  | "speaking-attempt"
  | "streak-day";

export interface XpEvent {
  type: XpEventType;
  /** Exercise/lesson difficulty 1–5, where the concept applies. */
  difficulty?: number;
  /** 0–1 score for graded events. */
  score?: number;
  /** Hints used; heavily hinted work earns less. */
  hintsUsed?: number;
  /** True when the item was previously failed — recovery is worth rewarding. */
  wasWeak?: boolean;
}

const BASE_XP: Record<XpEventType, number> = {
  "exercise-correct": 10,
  "exercise-attempt": 2,
  "lesson-complete": 60,
  "quiz-complete": 40,
  "homework-complete": 50,
  "revision-item": 8,
  "speaking-attempt": 6,
  "streak-day": 20,
};

export function xpFor(event: XpEvent): number {
  const base = BASE_XP[event.type];
  const difficultyMultiplier = 1 + ((event.difficulty ?? 1) - 1) * 0.15;
  const hintPenalty = Math.max(0.4, 1 - (event.hintsUsed ?? 0) * 0.25);
  const scoreMultiplier = event.score === undefined ? 1 : 0.4 + event.score * 0.6;
  const recoveryBonus = event.wasWeak ? 1.5 : 1;

  return Math.max(1, Math.round(base * difficultyMultiplier * hintPenalty * scoreMultiplier * recoveryBonus));
}

// ---------------------------------------------------------------------------
// Levels
// ---------------------------------------------------------------------------

/**
 * Level thresholds grow quadratically: level n needs 50·n² XP. Early levels
 * arrive quickly enough to establish the habit, later ones slowly enough that
 * they still mean something at book three.
 */
export function levelForXp(totalXp: number): number {
  return Math.max(1, Math.floor(Math.sqrt(totalXp / 50)) + 1);
}

export function xpForLevel(level: number): number {
  return 50 * (level - 1) ** 2;
}

export function levelProgress(totalXp: number): {
  level: number;
  intoLevel: number;
  neededForNext: number;
  fraction: number;
} {
  const level = levelForXp(totalXp);
  const floor = xpForLevel(level);
  const ceiling = xpForLevel(level + 1);
  const intoLevel = totalXp - floor;
  const neededForNext = ceiling - floor;
  return {
    level,
    intoLevel,
    neededForNext,
    fraction: neededForNext === 0 ? 0 : intoLevel / neededForNext,
  };
}

// ---------------------------------------------------------------------------
// Streaks
// ---------------------------------------------------------------------------

/** Calendar day in the student's own timezone, as `YYYY-MM-DD`. */
export function studyDay(date: Date, timeZone = "UTC"): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export interface StreakState {
  current: number;
  longest: number;
  /** Last day, as `YYYY-MM-DD`, on which the student studied. */
  lastStudyDay: string | null;
  /** Unused "skip a day without breaking the streak" credits. */
  freezes: number;
}

function dayDifference(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

/**
 * Record a study session and return the updated streak.
 *
 * A single missed day consumes a freeze if one is available rather than
 * resetting to zero. Streak loss is the most common reason students abandon a
 * language app, and one bad day is rarely a real lapse in commitment.
 */
export function recordStudyDay(state: StreakState, day: string): StreakState {
  if (state.lastStudyDay === day) return state;

  if (state.lastStudyDay === null) {
    return { ...state, current: 1, longest: Math.max(1, state.longest), lastStudyDay: day };
  }

  const gap = dayDifference(state.lastStudyDay, day);

  if (gap <= 0) return state; // Out-of-order event; ignore.

  if (gap === 1) {
    const current = state.current + 1;
    return { ...state, current, longest: Math.max(current, state.longest), lastStudyDay: day };
  }

  if (gap === 2 && state.freezes > 0) {
    const current = state.current + 1;
    return {
      current,
      longest: Math.max(current, state.longest),
      lastStudyDay: day,
      freezes: state.freezes - 1,
    };
  }

  return { ...state, current: 1, lastStudyDay: day };
}

/** Earn one freeze per full week of unbroken study, capped at three. */
export function freezesEarned(streak: number): number {
  return Math.min(3, Math.floor(streak / 7));
}

// ---------------------------------------------------------------------------
// Achievements
// ---------------------------------------------------------------------------

export interface AchievementContext {
  lessonsCompleted: number;
  vocabularyMastered: number;
  grammarMastered: number;
  currentStreak: number;
  perfectQuizzes: number;
  speakingAttempts: number;
  homeworkOnTime: number;
}

export interface Achievement {
  id: string;
  title: string;
  description: string;
  /** 0–1 progress towards earning it. */
  progress: number;
  earned: boolean;
}

interface AchievementDefinition {
  id: string;
  title: string;
  description: string;
  target: number;
  measure: (ctx: AchievementContext) => number;
}

const ACHIEVEMENTS: AchievementDefinition[] = [
  {
    id: "first-lesson",
    title: "بداية · First Steps",
    description: "Complete your first lesson.",
    target: 1,
    measure: (c) => c.lessonsCompleted,
  },
  {
    id: "unit-one",
    title: "الوحدة الأولى · Unit One",
    description: "Complete five lessons.",
    target: 5,
    measure: (c) => c.lessonsCompleted,
  },
  {
    id: "hundred-words",
    title: "مئة كلمة · Hundred Words",
    description: "Master 100 vocabulary items.",
    target: 100,
    measure: (c) => c.vocabularyMastered,
  },
  {
    id: "grammarian",
    title: "نحوي · Grammarian",
    description: "Master 10 grammar rules.",
    target: 10,
    measure: (c) => c.grammarMastered,
  },
  {
    id: "week-streak",
    title: "أسبوع · Seven Days",
    description: "Study seven days in a row.",
    target: 7,
    measure: (c) => c.currentStreak,
  },
  {
    id: "month-streak",
    title: "شهر · Thirty Days",
    description: "Study thirty days in a row.",
    target: 30,
    measure: (c) => c.currentStreak,
  },
  {
    id: "perfectionist",
    title: "ممتاز · Flawless",
    description: "Score full marks on five quizzes.",
    target: 5,
    measure: (c) => c.perfectQuizzes,
  },
  {
    id: "speaker",
    title: "متحدث · Speaker",
    description: "Complete 50 speaking attempts.",
    target: 50,
    measure: (c) => c.speakingAttempts,
  },
  {
    id: "diligent",
    title: "مجتهد · Diligent",
    description: "Hand in 10 assignments on time.",
    target: 10,
    measure: (c) => c.homeworkOnTime,
  },
];

export function evaluateAchievements(ctx: AchievementContext): Achievement[] {
  return ACHIEVEMENTS.map((definition) => {
    const value = definition.measure(ctx);
    return {
      id: definition.id,
      title: definition.title,
      description: definition.description,
      progress: Math.min(1, value / definition.target),
      earned: value >= definition.target,
    };
  });
}
