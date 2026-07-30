import "server-only";

import type { Mastery, Progress } from "@prisma/client";

import { prisma } from "@/lib/db";
import type { MasteryRecord } from "@/lib/srs/queue";

import type { LessonProgress, LessonStage, StudentState } from "./state";
import type { StudentStore } from "./store";

/**
 * Prisma-backed student store.
 *
 * The mapping is deliberately explicit rather than clever: `StudentState` is
 * the shape the application reasons about, and the schema is the shape Postgres
 * indexes well. Translating between them by hand keeps both free to change,
 * and keeps the domain logic ignorant of the database entirely.
 */

const STAGE_COLUMNS: Record<LessonStage, keyof Progress> = {
  learn: "learnDone",
  vocabulary: "vocabularyDone",
  dialogue: "dialogueDone",
  grammar: "grammarDone",
  writing: "writingDone",
  speaking: "speakingDone",
  quiz: "quizDone",
};

function toLessonProgress(row: Progress): LessonProgress {
  const stages: Partial<Record<LessonStage, boolean>> = {};
  for (const [stage, column] of Object.entries(STAGE_COLUMNS) as [LessonStage, keyof Progress][]) {
    if (row[column] === true) stages[stage] = true;
  }

  return {
    lessonId: row.lessonId,
    lessonOrder: row.lessonOrder,
    status:
      row.status === "COMPLETED" ? "completed" : row.status === "IN_PROGRESS" ? "in-progress" : "not-started",
    stages,
    bestQuizScore: row.bestQuizScore,
    secondsStudied: row.secondsStudied,
    completedAt: row.completedAt?.toISOString() ?? null,
  };
}

function toMasteryRecord(row: Mastery): MasteryRecord {
  return {
    itemId: row.itemId,
    itemType: row.itemType === "GRAMMAR" ? "grammar" : "vocabulary",
    lessonId: row.lessonId,
    review: {
      repetitions: row.repetitions,
      intervalDays: row.intervalDays,
      easeFactor: row.easeFactor,
      lapses: row.lapses,
      dueAt: row.dueAt,
      lastReviewedAt: row.lastReviewedAt,
    },
    attempts: row.attempts,
    correct: row.correct,
    lastIncorrectAt: row.lastIncorrectAt,
  };
}

export const prismaStudentStore: StudentStore = {
  async load(id) {
    const user = await prisma.user.findUnique({
      where: { id },
      include: {
        profile: true,
        progress: true,
        mastery: true,
        flashcards: true,
        attempts: { orderBy: { createdAt: "desc" }, take: 200 },
      },
    });

    if (!user || !user.profile) return null;

    const progress: StudentState["progress"] = {};
    for (const row of user.progress) progress[row.lessonId] = toLessonProgress(row);

    const mastery: StudentState["mastery"] = {};
    for (const row of user.mastery) mastery[row.itemId] = toMasteryRecord(row);

    const flashcards: StudentState["flashcards"] = {};
    for (const row of user.flashcards) {
      flashcards[row.itemId] = {
        itemId: row.itemId,
        favourite: row.favourite,
        difficult: row.difficult,
        note: row.note ?? undefined,
      };
    }

    // The student's position is the furthest lesson they have opened.
    const lessonOrder = user.progress.reduce((max, row) => Math.max(max, row.lessonOrder), 1);
    const bookId = user.progress[0]?.bookId ?? "aby-1";

    return {
      id: user.id,
      displayName: user.profile.displayName,
      bookId,
      lessonOrder,
      timeZone: user.profile.timeZone,
      progress,
      mastery,
      flashcards,
      recentAttempts: user.attempts.map((a) => ({
        exerciseId: a.exerciseId,
        lessonId: a.lessonId,
        correct: a.correct,
        score: a.score,
        at: a.createdAt.toISOString(),
      })),
      totalXp: user.profile.totalXp,
      coins: user.profile.coins,
      streak: {
        current: user.profile.currentStreak,
        longest: user.profile.longestStreak,
        lastStudyDay: user.profile.lastStudyDay?.toISOString().slice(0, 10) ?? null,
        freezes: user.profile.streakFreezes,
      },
      preferences: {
        showTransliteration: user.profile.showTransliteration,
        showHarakat: user.profile.showHarakat,
        dailyGoalMinutes: user.profile.dailyGoalMinutes,
      },
    };
  },

  async save(state) {
    await prisma.$transaction(async (tx) => {
      await tx.user.upsert({
        where: { id: state.id },
        create: { id: state.id, email: `${state.id}@anonymous.local` },
        update: {},
      });

      await tx.profile.upsert({
        where: { userId: state.id },
        create: {
          userId: state.id,
          displayName: state.displayName,
          timeZone: state.timeZone,
          totalXp: state.totalXp,
          coins: state.coins,
          currentStreak: state.streak.current,
          longestStreak: state.streak.longest,
          streakFreezes: state.streak.freezes,
          lastStudyDay: state.streak.lastStudyDay ? new Date(state.streak.lastStudyDay) : null,
          showTransliteration: state.preferences.showTransliteration,
          showHarakat: state.preferences.showHarakat,
          dailyGoalMinutes: state.preferences.dailyGoalMinutes,
        },
        update: {
          displayName: state.displayName,
          timeZone: state.timeZone,
          totalXp: state.totalXp,
          coins: state.coins,
          currentStreak: state.streak.current,
          longestStreak: state.streak.longest,
          streakFreezes: state.streak.freezes,
          lastStudyDay: state.streak.lastStudyDay ? new Date(state.streak.lastStudyDay) : null,
          showTransliteration: state.preferences.showTransliteration,
          showHarakat: state.preferences.showHarakat,
          dailyGoalMinutes: state.preferences.dailyGoalMinutes,
        },
      });

      for (const entry of Object.values(state.progress)) {
        const stageColumns = Object.fromEntries(
          (Object.entries(STAGE_COLUMNS) as [LessonStage, keyof Progress][]).map(([stage, column]) => [
            column,
            entry.stages[stage] === true,
          ]),
        );

        const shared = {
          lessonOrder: entry.lessonOrder,
          status:
            entry.status === "completed"
              ? ("COMPLETED" as const)
              : entry.status === "in-progress"
                ? ("IN_PROGRESS" as const)
                : ("NOT_STARTED" as const),
          bestQuizScore: entry.bestQuizScore,
          secondsStudied: entry.secondsStudied,
          completedAt: entry.completedAt ? new Date(entry.completedAt) : null,
          ...stageColumns,
        };

        await tx.progress.upsert({
          where: { userId_lessonId: { userId: state.id, lessonId: entry.lessonId } },
          create: { userId: state.id, lessonId: entry.lessonId, bookId: state.bookId, ...shared },
          update: shared,
        });
      }

      for (const record of Object.values(state.mastery)) {
        const shared = {
          itemType: record.itemType === "grammar" ? ("GRAMMAR" as const) : ("VOCABULARY" as const),
          lessonId: record.lessonId,
          repetitions: record.review.repetitions,
          intervalDays: record.review.intervalDays,
          easeFactor: record.review.easeFactor,
          lapses: record.review.lapses,
          dueAt: record.review.dueAt,
          lastReviewedAt: record.review.lastReviewedAt,
          attempts: record.attempts,
          correct: record.correct,
          lastIncorrectAt: record.lastIncorrectAt,
        };

        await tx.mastery.upsert({
          where: { userId_itemId: { userId: state.id, itemId: record.itemId } },
          create: { userId: state.id, itemId: record.itemId, bookId: state.bookId, ...shared },
          update: shared,
        });
      }

      for (const card of Object.values(state.flashcards)) {
        const shared = { favourite: card.favourite, difficult: card.difficult, note: card.note ?? null };
        await tx.flashcard.upsert({
          where: { userId_itemId: { userId: state.id, itemId: card.itemId } },
          create: {
            userId: state.id,
            itemId: card.itemId,
            lessonId: state.mastery[card.itemId]?.lessonId ?? "",
            ...shared,
          },
          update: shared,
        });
      }
    });
  },
};
