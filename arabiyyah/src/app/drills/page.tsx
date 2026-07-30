import Link from "next/link";

import { RevisionRunner } from "@/components/revision-runner";
import { Badge, Card, CardTitle, EmptyState, PageHeader } from "@/components/ui";
import { collectExercises } from "@/lib/curriculum/queries";
import { curriculum } from "@/lib/curriculum/server";
import { buildScope } from "@/lib/curriculum/scope";
import type { Exercise, Skill } from "@/lib/curriculum/schema";
import { masteryRecords } from "@/lib/student/state";
import { getStudent } from "@/lib/student/store";
import { seededShuffle } from "@/lib/utils";

export const metadata = { title: "Drills" };

/**
 * Drill modes.
 *
 * A drill is a filter over everything the student has met, not new content. The
 * value is in the *shape* of the practice — translating one direction, hearing
 * rather than reading — because each shape exercises a different retrieval path
 * for the same word.
 */
const DRILLS: {
  key: string;
  label: string;
  description: string;
  matches: (exercise: Exercise) => boolean;
}[] = [
  {
    key: "translate",
    label: "Translate into Arabic",
    description: "Produce the Arabic from English. The hardest direction, and the most useful.",
    matches: (e) => e.kind === "translate-to-arabic",
  },
  {
    key: "translate-back",
    label: "Translate into English",
    description: "Read Arabic and give the meaning.",
    matches: (e) => e.kind === "translate-to-english",
  },
  {
    key: "listen",
    label: "Listen and write",
    description: "Hear a phrase and write it down with harakat.",
    matches: (e) => e.kind === "listen-and-type",
  },
  {
    key: "fill-blanks",
    label: "Fill the gaps",
    description: "Complete sentences where one word is missing.",
    matches: (e) => e.kind === "fill-blank",
  },
  {
    key: "choose",
    label: "Multiple choice",
    description: "Fast recognition practice.",
    matches: (e) => e.kind === "multiple-choice",
  },
  {
    key: "match",
    label: "Match words",
    description: "Pair Arabic with meanings, or greetings with their replies.",
    matches: (e) => e.kind === "match-pairs",
  },
  {
    key: "arrange",
    label: "Arrange sentences",
    description: "Put scrambled words into the right order.",
    matches: (e) => e.kind === "arrange-sentence",
  },
  {
    key: "speak",
    label: "Speaking drill",
    description: "Say phrases aloud and get pronunciation feedback.",
    matches: (e) => e.kind === "speak",
  },
  {
    key: "grammar",
    label: "Grammar drill",
    description: "Everything that tests a rule rather than a word.",
    matches: (e) => e.skill === ("grammar" satisfies Skill),
  },
];

export default async function DrillsPage({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string }>;
}) {
  const { mode } = await searchParams;

  const content = curriculum();
  const student = await getStudent();

  const scope = buildScope(content, {
    bookId: student.bookId,
    lessonOrder: student.lessonOrder,
  });

  // Drills draw only from lessons the student has reached.
  const available = collectExercises(scope.lessons);
  const selected = DRILLS.find((d) => d.key === mode);

  if (selected) {
    const matching = available.filter(selected.matches);
    // Shuffled per session so a repeated drill is not the same run every time.
    const items = seededShuffle(matching, `${student.id}:${selected.key}:${student.lessonOrder}`)
      .slice(0, 15)
      .map((exercise) => ({
        lessonId: scope.lessons.find((l) => l.exercises.some((e) => e.id === exercise.id))!.id,
        exercise,
        reason: selected.label,
      }));

    if (items.length === 0) {
      return (
        <EmptyState
          title={`No "${selected.label}" exercises yet`}
          description="This drill draws on exercises from lessons you have reached. Work further into the book and it will fill up."
          action={
            <Link href="/drills" className="text-sm text-accent-600 hover:underline">
              Choose another drill
            </Link>
          }
        />
      );
    }

    return (
      <>
        <PageHeader
          eyebrow="Rapid practice"
          title={selected.label}
          description={selected.description}
          actions={
            <Link href="/drills" className="text-sm text-accent-600 hover:underline">
              Change drill
            </Link>
          }
        />
        <RevisionRunner items={items} />
      </>
    );
  }

  const records = masteryRecords(student);

  return (
    <>
      <PageHeader
        eyebrow="Rapid practice"
        title="Drills"
        description={`Short, focused sets drawn from the ${available.length} exercises across the lessons you have reached. Nothing new is introduced.`}
      />

      {available.length === 0 ? (
        <EmptyState
          title="Nothing to drill yet"
          description="Start your first lesson and its exercises will appear here."
          action={
            <Link href="/lessons" className="text-sm text-accent-600 hover:underline">
              Go to the book
            </Link>
          }
        />
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {DRILLS.map((drill) => {
            const count = available.filter(drill.matches).length;
            return (
              <li key={drill.key}>
                <Link
                  href={count > 0 ? `/drills?mode=${drill.key}` : "/drills"}
                  className="block h-full"
                  aria-disabled={count === 0}
                >
                  <Card
                    className={`h-full transition-colors ${
                      count > 0 ? "hover:border-accent-500/50" : "opacity-50"
                    }`}
                  >
                    <div className="mb-2 flex items-start justify-between gap-2">
                      <CardTitle>{drill.label}</CardTitle>
                      <Badge tone={count > 0 ? "accent" : "neutral"}>{count}</Badge>
                    </div>
                    <p className="text-sm text-muted">{drill.description}</p>
                  </Card>
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      {records.length > 0 ? (
        <p className="mt-8 text-sm text-muted">
          Drills feed the same spaced-repetition schedule as everything else, so time spent here
          shows up in your revision queue.
        </p>
      ) : null}
    </>
  );
}
