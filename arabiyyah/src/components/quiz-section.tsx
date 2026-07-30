"use client";

import { useState, useTransition } from "react";

import { submitQuizScore } from "@/app/actions";
import type { ClientExercise } from "@/lib/curriculum/client-view";

import { ExerciseRunner } from "./exercise-runner";
import { Badge, Button, Card, CardTitle, EmptyState } from "./ui";

/**
 * The end-of-lesson quiz.
 *
 * Wrapped rather than folded into `ExerciseRunner` because a quiz has a
 * beginning and an end that ordinary practice does not: the student commits to
 * a run, and the result is recorded against the lesson.
 */
export function QuizSection({
  lessonId,
  exercises,
  bestScore,
}: {
  lessonId: string;
  exercises: ClientExercise[];
  bestScore: number | null;
}) {
  const [started, setStarted] = useState(false);
  const [, startTransition] = useTransition();

  if (exercises.length === 0) {
    return (
      <EmptyState
        title="No quiz for this lesson"
        description="Work through the exercises in the other tabs instead — they feed the same revision queue."
      />
    );
  }

  if (!started) {
    return (
      <Card className="space-y-4">
        <CardTitle>Lesson quiz</CardTitle>
        <p className="text-sm text-muted">
          {exercises.length} questions drawn from this lesson only. There is no time limit, and you
          can retake it as often as you like — your best score is the one that counts.
        </p>
        {bestScore !== null ? (
          <Badge tone={bestScore >= 0.8 ? "success" : "nearly"}>
            Best so far: {Math.round(bestScore * 100)}%
          </Badge>
        ) : null}
        <Button onClick={() => setStarted(true)}>Start the quiz</Button>
      </Card>
    );
  }

  return (
    <ExerciseRunner
      lessonId={lessonId}
      title="Lesson quiz"
      exercises={exercises}
      onComplete={({ score, total }) => {
        const normalised = total === 0 ? 0 : score / total;
        startTransition(() => submitQuizScore(lessonId, normalised).then(() => {}));
      }}
    />
  );
}
