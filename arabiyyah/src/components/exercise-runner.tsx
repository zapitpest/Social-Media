"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { Check, ChevronRight, Lightbulb, Volume2 } from "lucide-react";

import { submitAnswer } from "@/app/actions";
import { EXERCISE_LABELS, type ClientExercise } from "@/lib/curriculum/client-view";
import type { GradedAnswer, ExerciseResponse } from "@/lib/grading/grade";
import { cn } from "@/lib/utils";

import { Badge, Button, Card, ProgressBar } from "./ui";

/**
 * The exercise runner.
 *
 * Every practice surface in the app — quiz, homework, grammar drill, revision,
 * rapid fire — is this component with a different set of exercises. One
 * implementation means the answer flow, the hint ladder, the feedback voice and
 * the keyboard handling are identical wherever a student meets them, which is
 * what makes the app feel like one thing rather than seven.
 */

export interface ExerciseRunnerProps {
  lessonId: string;
  exercises: ClientExercise[];
  /** Called when the student reaches the end. */
  onComplete?: (summary: { correct: number; total: number; score: number }) => void;
  title?: string;
  /** Hides the running score, for low-stakes practice. */
  hideScore?: boolean;
}

export function ExerciseRunner({
  lessonId,
  exercises,
  onComplete,
  title,
  hideScore = false,
}: ExerciseRunnerProps) {
  const [index, setIndex] = useState(0);
  const [results, setResults] = useState<GradedAnswer[]>([]);
  const [graded, setGraded] = useState<GradedAnswer | null>(null);
  const [hintsShown, setHintsShown] = useState(0);
  const [pending, startTransition] = useTransition();
  const startedAt = useRef(Date.now());

  const exercise = exercises[index];
  const finished = index >= exercises.length;

  const summary = useMemo(() => {
    const correct = results.filter((r) => r.correct).length;
    const score = results.reduce((sum, r) => sum + r.score, 0);
    return { correct, total: results.length, score };
  }, [results]);

  if (finished || !exercise) {
    return <RunnerSummary summary={summary} total={exercises.length} />;
  }

  const submit = (response: ExerciseResponse) => {
    startTransition(async () => {
      const result = await submitAnswer({
        lessonId,
        exerciseId: exercise.id,
        response,
        hintsUsed: hintsShown,
        responseMs: Date.now() - startedAt.current,
      });
      setGraded(result.graded);
    });
  };

  const advance = () => {
    const next = graded ? [...results, graded] : results;
    setResults(next);
    setGraded(null);
    setHintsShown(0);
    startedAt.current = Date.now();

    if (index + 1 >= exercises.length) {
      const correct = next.filter((r) => r.correct).length;
      const score = next.reduce((sum, r) => sum + r.score, 0);
      onComplete?.({ correct, total: next.length, score });
    }
    setIndex(index + 1);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0 flex-1">
          {title ? <p className="mb-2 text-sm font-medium">{title}</p> : null}
          <ProgressBar value={index / exercises.length} label="Progress through this set" />
        </div>
        <p className="shrink-0 text-sm tabular-nums text-muted">
          {index + 1} / {exercises.length}
          {hideScore ? null : ` · ${summary.correct} correct`}
        </p>
      </div>

      <Card className="space-y-5">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="accent">{EXERCISE_LABELS[exercise.kind]}</Badge>
          <Badge tone="neutral">{exercise.skill}</Badge>
          <Badge tone="neutral">Difficulty {exercise.difficulty}/5</Badge>
        </div>

        <ExercisePrompt exercise={exercise} />

        <ExerciseInput
          exercise={exercise}
          disabled={pending || graded !== null}
          onSubmit={submit}
          graded={graded}
        />

        {/* Hints ladder: weakest first, one at a time, never the answer. */}
        {graded === null && exercise.hints.length > 0 ? (
          <div className="space-y-2">
            {exercise.hints.slice(0, hintsShown).map((hint, i) => (
              <p key={i} className="flex gap-2 text-sm text-muted">
                <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-gold-600" aria-hidden />
                {hint}
              </p>
            ))}
            {hintsShown < exercise.hints.length ? (
              <button
                type="button"
                onClick={() => setHintsShown(hintsShown + 1)}
                className="text-sm text-accent-600 hover:underline"
              >
                {hintsShown === 0 ? "Give me a hint" : "Another hint"}
              </button>
            ) : null}
          </div>
        ) : null}

        {graded ? <Feedback graded={graded} onNext={advance} isLast={index + 1 >= exercises.length} /> : null}
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------

function ExercisePrompt({ exercise }: { exercise: ClientExercise }) {
  if (exercise.kind === "listen-and-type") {
    return (
      <div className="space-y-3">
        <p className="text-lg">{exercise.prompt}</p>
        <AudioButton exerciseId={exercise.id} />
      </div>
    );
  }

  // A prompt containing Arabic is rendered right-to-left in the Arabic face.
  const hasArabic = /[ء-ي]/.test(exercise.prompt);

  return (
    <p
      lang={hasArabic ? "ar" : undefined}
      dir={hasArabic ? "rtl" : undefined}
      className={cn("text-lg", hasArabic && "font-arabic text-2xl")}
    >
      {exercise.prompt}
    </p>
  );
}

function AudioButton({ exerciseId }: { exerciseId: string }) {
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");

  const play = async () => {
    setState("loading");
    try {
      const response = await fetch(`/api/speech/exercise/${encodeURIComponent(exerciseId)}`);
      if (!response.ok) throw new Error(String(response.status));
      const blob = await response.blob();
      const audio = new Audio(URL.createObjectURL(blob));
      await audio.play();
      setState("idle");
    } catch {
      setState("error");
    }
  };

  return (
    <div>
      <Button variant="secondary" size="sm" onClick={play} disabled={state === "loading"}>
        <Volume2 className="h-4 w-4" aria-hidden />
        {state === "loading" ? "Loading…" : "Play"}
      </Button>
      {state === "error" ? (
        <p className="mt-2 text-sm text-muted">
          Audio is unavailable — this deployment has no speech service configured. You can still
          answer from the prompt.
        </p>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------

function ExerciseInput({
  exercise,
  disabled,
  onSubmit,
  graded,
}: {
  exercise: ClientExercise;
  disabled: boolean;
  onSubmit: (response: ExerciseResponse) => void;
  graded: GradedAnswer | null;
}) {
  switch (exercise.kind) {
    case "multiple-choice":
      return <ChoiceInput exercise={exercise} disabled={disabled} onSubmit={onSubmit} />;
    case "arrange-sentence":
      return <OrderingInput exercise={exercise} disabled={disabled} onSubmit={onSubmit} />;
    case "match-pairs":
      return <PairsInput exercise={exercise} disabled={disabled} onSubmit={onSubmit} />;
    case "speak":
      return <SpeakInput exercise={exercise} disabled={disabled} onSubmit={onSubmit} />;
    default:
      return (
        <TextInput
          exercise={exercise}
          disabled={disabled}
          onSubmit={onSubmit}
          graded={graded}
          multiline={exercise.kind === "write"}
        />
      );
  }
}

function TextInput({
  exercise,
  disabled,
  onSubmit,
  graded,
  multiline,
}: {
  exercise: ClientExercise;
  disabled: boolean;
  onSubmit: (response: ExerciseResponse) => void;
  graded: GradedAnswer | null;
  multiline: boolean;
}) {
  const [value, setValue] = useState("");
  const arabic = exercise.kind !== "translate-to-english";

  const inputClass = cn(
    "w-full rounded-lg border border-[var(--border)] bg-[var(--surface-raised)] px-4 py-3",
    "focus:border-accent-500 focus:outline-none",
    arabic && "font-arabic text-2xl leading-loose",
    graded?.correct && "border-success-500",
    graded && !graded.correct && "border-nearly-500",
  );

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!disabled) onSubmit({ kind: "text", value });
      }}
      className="space-y-3"
    >
      {multiline ? (
        <textarea
          value={value}
          onChange={(e) => setValue(e.target.value)}
          disabled={disabled}
          rows={4}
          dir={arabic ? "rtl" : "ltr"}
          lang={arabic ? "ar" : undefined}
          className={inputClass}
          placeholder={arabic ? "اكتب هنا…" : "Type your answer…"}
          aria-label="Your answer"
        />
      ) : (
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          disabled={disabled}
          dir={arabic ? "rtl" : "ltr"}
          lang={arabic ? "ar" : undefined}
          className={inputClass}
          placeholder={arabic ? "اكتب هنا…" : "Type your answer…"}
          aria-label="Your answer"
          autoComplete="off"
        />
      )}

      {graded === null ? (
        <Button type="submit" disabled={disabled}>
          Check
        </Button>
      ) : null}
    </form>
  );
}

function ChoiceInput({
  exercise,
  disabled,
  onSubmit,
}: {
  exercise: Extract<ClientExercise, { kind: "multiple-choice" }>;
  disabled: boolean;
  onSubmit: (response: ExerciseResponse) => void;
}) {
  const [selected, setSelected] = useState<number | null>(null);

  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-2">
        {exercise.options.map((option, i) => (
          <button
            key={i}
            type="button"
            disabled={disabled}
            onClick={() => setSelected(i)}
            lang="ar"
            dir="rtl"
            className={cn(
              "rounded-lg border px-4 py-3 text-right font-arabic text-xl transition-colors",
              selected === i
                ? "border-accent-500 bg-accent-50 dark:bg-accent-900"
                : "border-[var(--border)] hover:bg-[var(--surface-sunken)]",
            )}
          >
            {option}
          </button>
        ))}
      </div>
      <Button
        disabled={disabled || selected === null}
        onClick={() => selected !== null && onSubmit({ kind: "choice", index: selected })}
      >
        Check
      </Button>
    </div>
  );
}

function OrderingInput({
  exercise,
  disabled,
  onSubmit,
}: {
  exercise: Extract<ClientExercise, { kind: "arrange-sentence" }>;
  disabled: boolean;
  onSubmit: (response: ExerciseResponse) => void;
}) {
  const [chosen, setChosen] = useState<string[]>([]);
  const remaining = useMemo(() => {
    const pool = [...exercise.shuffled];
    for (const token of chosen) {
      const at = pool.indexOf(token);
      if (at !== -1) pool.splice(at, 1);
    }
    return pool;
  }, [exercise.shuffled, chosen]);

  return (
    <div className="space-y-4">
      {/* The sentence being built. Arabic reads right to left, so tokens are
          laid out in reverse visual order by the browser's own bidi handling. */}
      <div
        dir="rtl"
        lang="ar"
        className="flex min-h-16 flex-wrap items-center gap-2 rounded-lg border border-dashed border-[var(--border)] p-3"
      >
        {chosen.length === 0 ? (
          <span dir="ltr" className="font-sans text-sm text-muted">
            Tap the words below to build the sentence.
          </span>
        ) : (
          chosen.map((token, i) => (
            <button
              key={`${token}-${i}`}
              type="button"
              disabled={disabled}
              onClick={() => setChosen(chosen.filter((_, at) => at !== i))}
              className="rounded-lg bg-accent-100 px-3 py-1.5 font-arabic text-xl text-accent-700 dark:bg-accent-900 dark:text-accent-100"
            >
              {token}
            </button>
          ))
        )}
      </div>

      <div dir="rtl" className="flex flex-wrap gap-2">
        {remaining.map((token, i) => (
          <button
            key={`${token}-${i}`}
            type="button"
            disabled={disabled}
            onClick={() => setChosen([...chosen, token])}
            className="rounded-lg border border-[var(--border)] px-3 py-1.5 font-arabic text-xl hover:bg-[var(--surface-sunken)]"
          >
            {token}
          </button>
        ))}
      </div>

      <Button
        disabled={disabled || chosen.length === 0}
        onClick={() => onSubmit({ kind: "ordering", tokens: chosen })}
      >
        Check
      </Button>
    </div>
  );
}

function PairsInput({
  exercise,
  disabled,
  onSubmit,
}: {
  exercise: Extract<ClientExercise, { kind: "match-pairs" }>;
  disabled: boolean;
  onSubmit: (response: ExerciseResponse) => void;
}) {
  const [pairs, setPairs] = useState<Record<string, string>>({});
  const [activeLeft, setActiveLeft] = useState<string | null>(null);

  const matchedRights = new Set(Object.values(pairs));

  const choose = (right: string) => {
    if (!activeLeft) return;
    setPairs({ ...pairs, [activeLeft]: right });
    setActiveLeft(null);
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <ul className="space-y-2">
          {exercise.left.map((left) => (
            <li key={left}>
              <button
                type="button"
                disabled={disabled}
                onClick={() => setActiveLeft(left)}
                lang="ar"
                dir="rtl"
                className={cn(
                  "w-full rounded-lg border px-3 py-2 text-right font-arabic text-lg transition-colors",
                  activeLeft === left
                    ? "border-accent-500 bg-accent-50 dark:bg-accent-900"
                    : pairs[left]
                      ? "border-success-500 bg-success-100 dark:bg-success-700/30"
                      : "border-[var(--border)]",
                )}
              >
                {left}
                {pairs[left] ? (
                  <span dir="ltr" className="mt-1 block font-sans text-xs text-muted">
                    → {pairs[left]}
                  </span>
                ) : null}
              </button>
            </li>
          ))}
        </ul>

        <ul className="space-y-2">
          {exercise.right.map((right) => {
            const isArabic = /[ء-ي]/.test(right);
            return (
              <li key={right}>
                <button
                  type="button"
                  disabled={disabled || !activeLeft}
                  onClick={() => choose(right)}
                  lang={isArabic ? "ar" : undefined}
                  dir={isArabic ? "rtl" : undefined}
                  className={cn(
                    "w-full rounded-lg border border-[var(--border)] px-3 py-2 transition-colors",
                    isArabic ? "text-right font-arabic text-lg" : "text-left text-sm",
                    matchedRights.has(right) && "opacity-40",
                    activeLeft && "hover:bg-[var(--surface-sunken)]",
                  )}
                >
                  {right}
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      <Button
        disabled={disabled || Object.keys(pairs).length < exercise.left.length}
        onClick={() =>
          onSubmit({
            kind: "pairs",
            pairs: Object.entries(pairs).map(([left, right]) => ({ left, right })),
          })
        }
      >
        Check
      </Button>
    </div>
  );
}

function SpeakInput({
  exercise,
  disabled,
  onSubmit,
}: {
  exercise: Extract<ClientExercise, { kind: "speak" }>;
  disabled: boolean;
  onSubmit: (response: ExerciseResponse) => void;
}) {
  return (
    <div className="space-y-4">
      <div className="rounded-lg bg-[var(--surface-sunken)] p-4">
        <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted">Say this</p>
        <p lang="ar" dir="rtl" className="font-arabic text-3xl">
          {exercise.target}
        </p>
      </div>

      <SpeechRecorder
        target={exercise.target}
        exerciseId={exercise.id}
        disabled={disabled}
        onScored={(transcript) => onSubmit({ kind: "text", value: transcript })}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------

function Feedback({
  graded,
  onNext,
  isLast,
}: {
  graded: GradedAnswer;
  onNext: () => void;
  isLast: boolean;
}) {
  const tone = graded.correct ? "success" : graded.nearMiss ? "nearly" : "neutral";

  return (
    <div
      className={cn(
        "rounded-lg p-4",
        graded.correct
          ? "bg-success-100 dark:bg-success-700/20"
          : "bg-nearly-100 dark:bg-nearly-700/20",
      )}
      role="status"
      aria-live="polite"
    >
      <div className="flex items-start gap-3">
        {graded.correct ? (
          <Check className="mt-0.5 h-5 w-5 shrink-0 text-success-700" aria-hidden />
        ) : null}
        <div className="min-w-0 flex-1">
          <p className="font-medium">{graded.feedback}</p>

          {!graded.correct && graded.canonical ? (
            <p className="mt-2 text-sm">
              The book&apos;s answer:{" "}
              <span lang="ar" dir="rtl" className="font-arabic text-lg">
                {graded.canonical}
              </span>
            </p>
          ) : null}

          {graded.requiresAiReview ? (
            <p className="mt-2 text-sm text-muted">
              Your answer has been sent for marking against the lesson&apos;s criteria.
            </p>
          ) : null}
        </div>
        <Badge tone={tone}>{Math.round(graded.score * 100)}%</Badge>
      </div>

      <Button onClick={onNext} className="mt-4">
        {isLast ? "Finish" : "Next"}
        <ChevronRight className="h-4 w-4" aria-hidden />
      </Button>
    </div>
  );
}

function RunnerSummary({
  summary,
  total,
}: {
  summary: { correct: number; total: number; score: number };
  total: number;
}) {
  const percentage = summary.total === 0 ? 0 : Math.round((summary.score / summary.total) * 100);

  return (
    <Card className="space-y-4 text-center">
      <p className="text-sm font-medium uppercase tracking-widest text-muted">Set complete</p>
      <p className="text-5xl font-semibold tabular-nums">{percentage}%</p>
      <p className="text-muted">
        {summary.correct} of {total} correct.{" "}
        {percentage >= 80
          ? "Strong work — this material is holding."
          : percentage >= 50
            ? "Solid progress. The items you missed will come back in revision."
            : "Worth another pass. Everything you missed is now queued for revision."}
      </p>
    </Card>
  );
}

// ---------------------------------------------------------------------------

/**
 * Microphone capture for speaking exercises.
 *
 * Degrades honestly: if the browser has no MediaRecorder or the deployment has
 * no speech service, the student is told so rather than being left tapping a
 * button that silently does nothing.
 */
export function SpeechRecorder({
  target,
  exerciseId,
  disabled,
  onScored,
}: {
  target: string;
  exerciseId?: string;
  disabled?: boolean;
  onScored: (transcript: string) => void;
}) {
  const [status, setStatus] = useState<"idle" | "recording" | "scoring" | "unsupported" | "error">(
    "idle",
  );
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);

  const start = async () => {
    if (typeof MediaRecorder === "undefined") {
      setStatus("unsupported");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      chunks.current = [];
      const media = new MediaRecorder(stream);
      media.ondataavailable = (event) => chunks.current.push(event.data);
      media.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        await score(new Blob(chunks.current, { type: "audio/webm" }));
      };
      recorder.current = media;
      media.start();
      setStatus("recording");
    } catch {
      setStatus("error");
    }
  };

  const stop = () => {
    recorder.current?.stop();
    setStatus("scoring");
  };

  const score = async (blob: Blob) => {
    const body = new FormData();
    body.append("audio", blob, "attempt.webm");
    body.append("target", target);
    if (exerciseId) body.append("exerciseId", exerciseId);

    try {
      const response = await fetch("/api/speech/score", { method: "POST", body });
      if (!response.ok) throw new Error(String(response.status));
      const result = (await response.json()) as { transcript: string };
      onScored(result.transcript);
      setStatus("idle");
    } catch {
      setStatus("error");
    }
  };

  if (status === "unsupported") {
    return (
      <p className="text-sm text-muted">
        This browser cannot record audio. You can still read the phrase aloud and move on.
      </p>
    );
  }

  return (
    <div className="space-y-2">
      <Button
        onClick={status === "recording" ? stop : start}
        disabled={disabled || status === "scoring"}
        variant={status === "recording" ? "danger" : "primary"}
      >
        {status === "recording" ? "Stop recording" : status === "scoring" ? "Listening…" : "Record"}
      </Button>
      {status === "error" ? (
        <p className="text-sm text-muted">
          Could not score that recording — the speech service may not be configured. Try again, or
          skip this one.
        </p>
      ) : null}
    </div>
  );
}
