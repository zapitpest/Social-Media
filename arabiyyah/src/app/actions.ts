"use server";

import { revalidatePath } from "next/cache";

import { getLessonById } from "@/lib/curriculum/queries";
import { curriculum } from "@/lib/curriculum/server";
import { gradeExercise, type ExerciseResponse, type GradedAnswer } from "@/lib/grading/grade";
import { studyDay } from "@/lib/gamification";
import {
  completeStage,
  openLesson,
  recordAttempt,
  recordQuizResult,
  setPosition,
  setPreference,
  toggleFlashcardFlag,
  touchStudyDay,
  type LessonStage,
  type StudentState,
} from "@/lib/student/state";
import { getStudent, updateStudent } from "@/lib/student/store";

/**
 * Server actions.
 *
 * Marking happens here rather than in the browser for one reason: an answer key
 * shipped to the client is an answer key the student can read. The deterministic
 * grader is fast enough that the round trip is imperceptible, and it keeps
 * quizzes and homework honest.
 */

function today(state: StudentState): string {
  return studyDay(new Date(), state.timeZone);
}

export interface SubmitAnswerResult {
  graded: GradedAnswer;
  totalXp: number;
}

export async function submitAnswer(params: {
  lessonId: string;
  exerciseId: string;
  response: ExerciseResponse;
  hintsUsed?: number;
  responseMs?: number;
}): Promise<SubmitAnswerResult> {
  const lesson = getLessonById(curriculum(), params.lessonId);
  if (!lesson) throw new Error(`Unknown lesson "${params.lessonId}"`);

  const exercise = lesson.exercises.find((e) => e.id === params.exerciseId);
  if (!exercise) throw new Error(`Unknown exercise "${params.exerciseId}"`);

  const graded = gradeExercise(exercise, params.response);

  const state = await updateStudent((current) => {
    const dated = touchStudyDay(current, today(current));
    return recordAttempt(dated, {
      exercise,
      lesson,
      result: graded,
      hintsUsed: params.hintsUsed,
      responseMs: params.responseMs,
    });
  });

  return { graded, totalXp: state.totalXp };
}

export async function markStageComplete(lessonId: string, stage: LessonStage): Promise<void> {
  const lesson = getLessonById(curriculum(), lessonId);
  if (!lesson) return;

  await updateStudent((current) => {
    const dated = touchStudyDay(openLesson(current, lesson), today(current));
    return completeStage(dated, lesson, stage);
  });

  revalidatePath("/", "layout");
}

export async function submitQuizScore(lessonId: string, score: number): Promise<void> {
  const lesson = getLessonById(curriculum(), lessonId);
  if (!lesson) return;

  await updateStudent((current) => recordQuizResult(current, lesson, score));
  revalidatePath("/", "layout");
}

export async function startLesson(lessonId: string): Promise<void> {
  const lesson = getLessonById(curriculum(), lessonId);
  if (!lesson) return;

  await updateStudent((current) => touchStudyDay(openLesson(current, lesson), today(current)));
  revalidatePath("/", "layout");
}

export async function jumpToLesson(lessonId: string): Promise<void> {
  await updateStudent((current) => setPosition(current, curriculum(), lessonId));
  revalidatePath("/", "layout");
}

export async function toggleFlashcard(
  itemId: string,
  flag: "favourite" | "difficult",
): Promise<void> {
  await updateStudent((current) => toggleFlashcardFlag(current, itemId, flag));
  revalidatePath("/lessons", "layout");
}

export async function updatePreference(
  key: "showTransliteration" | "showHarakat",
  value: boolean,
): Promise<void> {
  await updateStudent((current) => setPreference(current, key, value));
  revalidatePath("/", "layout");
}

/** Read-only helper for client components that need the current student. */
export async function fetchStudent(): Promise<StudentState> {
  return getStudent();
}
