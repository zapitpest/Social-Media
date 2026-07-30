import Link from "next/link";

import { RevisionRunner } from "@/components/revision-runner";
import { Badge, Card, CardTitle, EmptyState, PageHeader, Stat } from "@/components/ui";
import { getBook, getLessons } from "@/lib/curriculum/queries";
import { curriculum } from "@/lib/curriculum/server";
import { buildScope } from "@/lib/curriculum/scope";
import { buildRevisionQueue, summariseMastery, type RevisionMode } from "@/lib/srs/queue";
import { masteryRecords } from "@/lib/student/state";
import { getStudent } from "@/lib/student/store";
import { percent } from "@/lib/utils";

export const metadata = { title: "Revision" };

/**
 * Revision modes offered to the student.
 *
 * Deliberately named for what the student is trying to do ("things I keep
 * getting wrong") rather than for the algorithm underneath ("low retention
 * items"). The scheduling is our problem, not theirs.
 */
const MODES: { key: string; label: string; description: string; mode: RevisionMode }[] = [
  {
    key: "due",
    label: "Due today",
    description: "Everything the spacing schedule says you should see now.",
    mode: { kind: "due" },
  },
  {
    key: "previous-lesson",
    label: "Last lesson",
    description: "Consolidate what you covered most recently.",
    mode: { kind: "previous-lesson" },
  },
  {
    key: "week",
    label: "This week",
    description: "Everything you have touched in the last seven days.",
    mode: { kind: "week" },
  },
  {
    key: "weak-vocabulary",
    label: "Weak vocabulary",
    description: "Words you keep missing, whatever lesson they came from.",
    mode: { kind: "weak-vocabulary" },
  },
  {
    key: "weak-grammar",
    label: "Weak grammar",
    description: "Rules that have not stuck yet.",
    mode: { kind: "weak-grammar" },
  },
  {
    key: "mistakes",
    label: "Mistakes only",
    description: "Only items you have answered incorrectly at some point.",
    mode: { kind: "mistakes" },
  },
  {
    key: "forgotten",
    label: "Fading",
    description: "Things you knew once and are on the edge of losing.",
    mode: { kind: "forgotten" },
  },
  {
    key: "book",
    label: "Everything so far",
    description: "The whole of what you have covered, hardest first.",
    mode: { kind: "book" },
  },
];

export default async function RevisionPage({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string }>;
}) {
  const { mode: rawMode } = await searchParams;

  const content = curriculum();
  const student = await getStudent();
  const book = getBook(content, student.bookId);

  if (!book) {
    return <EmptyState title="No book loaded" description="Add a book under content/books." />;
  }

  const scope = buildScope(content, {
    bookId: student.bookId,
    lessonOrder: student.lessonOrder,
  });
  const records = masteryRecords(student);
  const summary = summariseMastery(records);

  const selected = MODES.find((m) => m.key === rawMode);

  const queue = selected
    ? buildRevisionQueue({
        scope,
        records,
        mode: selected.mode,
        limit: 20,
        includeUnseen: selected.mode.kind === "due" || selected.mode.kind === "book",
      })
    : [];

  // Turn queue entries into exercises: prefer an exercise that targets the item,
  // so revision is real practice rather than a flashcard flip.
  const lessons = getLessons(content, student.bookId);
  const exercises = queue.flatMap((item) => {
    const lesson = lessons.find((l) => l.id === item.lessonId);
    if (!lesson) return [];
    const exercise =
      lesson.exercises.find((e) => e.targets.includes(item.itemId)) ?? lesson.exercises[0];
    return exercise ? [{ lessonId: lesson.id, exercise, reason: item.reason }] : [];
  });

  return (
    <>
      <PageHeader
        eyebrow="Spaced repetition"
        title="Revision"
        description="Revision is built from three signals: what is due, what you get wrong, and what is fading. Nothing here comes from beyond where you are in the book."
      />

      <div className="mb-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Tracked items" value={summary.total} />
        <Stat label="Due now" value={summary.dueNow} tone="accent" />
        <Stat label="Mastered" value={summary.mastered} tone="success" />
        <Stat
          label="Estimated retention"
          value={percent(summary.retention)}
          hint="Average chance you would recall an item right now"
        />
      </div>

      {selected ? (
        exercises.length === 0 ? (
          <EmptyState
            title={`Nothing in "${selected.label}" yet`}
            description="This queue fills up as you practise. Work through a lesson and come back — items appear here once the spacing schedule has something to say about them."
            action={
              <Link href="/revision" className="text-sm text-accent-600 hover:underline">
                Choose another mode
              </Link>
            }
          />
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold">{selected.label}</h2>
                <p className="text-sm text-muted">{selected.description}</p>
              </div>
              <Link href="/revision" className="text-sm text-accent-600 hover:underline">
                Change mode
              </Link>
            </div>
            <RevisionRunner items={exercises} />
          </div>
        )
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {MODES.map((option) => {
            const count = buildRevisionQueue({
              scope,
              records,
              mode: option.mode,
              limit: 100,
              includeUnseen: option.mode.kind === "due" || option.mode.kind === "book",
            }).length;

            return (
              <li key={option.key}>
                <Link href={`/revision?mode=${option.key}`} className="block h-full">
                  <Card className="h-full transition-colors hover:border-accent-500/50">
                    <div className="mb-2 flex items-start justify-between gap-2">
                      <CardTitle>{option.label}</CardTitle>
                      <Badge tone={count > 0 ? "accent" : "neutral"}>{count}</Badge>
                    </div>
                    <p className="text-sm text-muted">{option.description}</p>
                  </Card>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
