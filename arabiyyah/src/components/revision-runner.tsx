"use client";

import { useState } from "react";

import { toClientExercise } from "@/lib/curriculum/client-view";
import type { Exercise } from "@/lib/curriculum/schema";

import { ExerciseRunner } from "./exercise-runner";
import { Badge, Card } from "./ui";

/**
 * Revision runner.
 *
 * A revision queue draws from several lessons at once, so unlike a lesson quiz
 * it cannot be handed to `ExerciseRunner` as a single batch — each item carries
 * its own lesson id, which the grader needs to look the answer up. It also
 * shows *why* each item was chosen: students revise far more willingly when the
 * queue explains itself.
 */
export function RevisionRunner({
  items,
}: {
  items: { lessonId: string; exercise: Exercise; reason: string }[];
}) {
  const [index, setIndex] = useState(0);
  const item = items[index];

  if (!item) {
    return (
      <Card className="space-y-2 text-center">
        <p className="text-lg font-semibold">Queue cleared.</p>
        <p className="text-sm text-muted">
          These items have been rescheduled. The ones you found hard will come back sooner.
        </p>
      </Card>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <Badge tone="nearly">{item.reason}</Badge>
        <span className="text-sm text-muted">
          {index + 1} of {items.length}
        </span>
      </div>

      <ExerciseRunner
        // Remounting per item resets the runner's internal answer state, which
        // is what we want: each revision item is its own small exercise.
        key={item.exercise.id}
        lessonId={item.lessonId}
        exercises={[toClientExercise(item.exercise)]}
        hideScore
        onComplete={() => setIndex(index + 1)}
      />
    </div>
  );
}
