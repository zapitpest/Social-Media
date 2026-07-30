import Link from "next/link";
import { ArrowRight, BookMarked, Flame, Repeat, Sparkles, Target } from "lucide-react";

import { PlaceholderNotice } from "@/components/arabic";
import { Badge, Button, buttonClasses, Card, CardTitle, EmptyState, PageHeader, ProgressBar, Stat } from "@/components/ui";
import { getBook, getLessons } from "@/lib/curriculum/queries";
import { curriculum } from "@/lib/curriculum/server";
import { buildScope, describeScope } from "@/lib/curriculum/scope";
import { levelProgress } from "@/lib/gamification";
import { buildRevisionQueue, summariseMastery } from "@/lib/srs/queue";
import {
  achievements,
  continueLesson,
  lessonCompletion,
  lessonProgress,
  masteryRecords,
  weakItemIds,
} from "@/lib/student/state";
import { getStudent } from "@/lib/student/store";
import { formatMinutes, formatPages, percent } from "@/lib/utils";

export default async function DashboardPage() {
  const content = curriculum();
  const student = await getStudent();

  const book = getBook(content, student.bookId);
  const lessons = getLessons(content, student.bookId);

  if (!book || lessons.length === 0) {
    return (
      <EmptyState
        title="No curriculum loaded"
        description="Add a book under content/books and run `npm run curriculum:validate` to check it."
      />
    );
  }

  const next = continueLesson(student, content);
  const scope = buildScope(content, { bookId: student.bookId, lessonOrder: student.lessonOrder });
  const records = masteryRecords(student);
  const vocabulary = summariseMastery(records, "vocabulary");
  const grammar = summariseMastery(records, "grammar");
  const level = levelProgress(student.totalXp);

  const dueQueue = buildRevisionQueue({
    scope,
    records,
    mode: { kind: "due" },
    limit: 50,
  });

  const completedLessons = lessons.filter(
    (lesson) => lessonProgress(student, lesson).status === "completed",
  ).length;

  const weak = weakItemIds(student, 4);
  const earned = achievements(student).filter((a) => a.earned);

  return (
    <>
      <PageHeader
        eyebrow={book.volume}
        title={`Welcome back, ${student.displayName}`}
        description={`You are on ${describeScope(scope)}. The tutor will keep to this material and nothing beyond it.`}
      />

      {next ? <PlaceholderNotice status={next.sourceStatus} /> : null}

      {/* Continue learning — the one thing this page exists to offer. */}
      {next ? (
        <Card className="mb-8 flex flex-col gap-5 border-accent-500/30 bg-gradient-to-br from-accent-50 to-transparent p-6 dark:from-accent-900/40 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-widest text-accent-600">
              {lessonProgress(student, next).status === "not-started"
                ? "Next lesson"
                : "Continue where you left off"}
            </p>
            <h2 className="mt-1 truncate text-xl font-semibold">
              {next.order}. {next.title.english}
            </h2>
            <p lang="ar" dir="rtl" className="font-arabic text-lg text-muted">
              {next.title.arabic}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted">
              <Badge tone="neutral">{formatPages(next.pages)}</Badge>
              <Badge tone="neutral">{formatMinutes(next.estimatedMinutes)}</Badge>
              <Badge tone="neutral">Difficulty {next.difficulty}/5</Badge>
            </div>
            <div className="mt-4 max-w-sm">
              <ProgressBar value={lessonCompletion(student, next)} label="Lesson progress" />
              <p className="mt-1.5 text-xs text-muted">
                {percent(lessonCompletion(student, next))} complete
              </p>
            </div>
          </div>

          <Link href={`/lessons/${next.slug}`} className={buttonClasses("primary", "lg", "shrink-0")}>
            Continue learning
            <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        </Card>
      ) : null}

      <div className="mb-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          label="Study streak"
          value={
            <span className="flex items-center gap-2">
              <Flame className="h-5 w-5 text-gold-600" aria-hidden />
              {student.streak.current}
            </span>
          }
          hint={`Longest ${student.streak.longest} · ${student.streak.freezes} freeze${student.streak.freezes === 1 ? "" : "s"}`}
          tone="gold"
        />
        <Stat
          label="Level"
          value={level.level}
          hint={`${level.intoLevel} / ${level.neededForNext} XP to level ${level.level + 1}`}
          tone="accent"
        />
        <Stat
          label="Words learned"
          value={vocabulary.mastered}
          hint={`${vocabulary.total} in progress of ${scope.vocabulary.length} met`}
        />
        <Stat
          label="Grammar mastered"
          value={grammar.mastered}
          hint={`${scope.grammar.length} rules covered so far`}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <div className="mb-4 flex items-center justify-between">
              <CardTitle>Your place in the book</CardTitle>
              <Link href="/lessons" className="text-sm text-accent-600 hover:underline">
                See all lessons
              </Link>
            </div>

            <ProgressBar value={completedLessons / lessons.length} label="Book progress" />
            <p className="mt-2 text-sm text-muted">
              {completedLessons} of {lessons.length} lessons complete · currently around page{" "}
              {scope.currentLesson?.pages.start ?? 1} of {book.totalPages}
            </p>

            <ul className="mt-5 space-y-2">
              {lessons.slice(0, 6).map((lesson) => {
                const progress = lessonProgress(student, lesson);
                const completion = lessonCompletion(student, lesson);
                const locked = lesson.order > student.lessonOrder + 1;

                return (
                  <li key={lesson.id}>
                    <Link
                      href={`/lessons/${lesson.slug}`}
                      className="flex items-center gap-4 rounded-lg px-3 py-2.5 transition-colors hover:bg-[var(--surface-sunken)]"
                    >
                      <span
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${
                          progress.status === "completed"
                            ? "bg-success-500 text-white"
                            : locked
                              ? "bg-[var(--surface-sunken)] text-muted"
                              : "bg-accent-100 text-accent-700 dark:bg-accent-900 dark:text-accent-100"
                        }`}
                      >
                        {lesson.order}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">
                          {lesson.title.english}
                        </span>
                        <span className="block text-xs text-muted">
                          {formatPages(lesson.pages)} · {lesson.vocabulary.length} words ·{" "}
                          {lesson.grammar.length} rules
                        </span>
                      </span>
                      <span className="hidden w-24 shrink-0 sm:block">
                        <ProgressBar
                          value={completion}
                          tone={progress.status === "completed" ? "success" : "accent"}
                          label={`${lesson.title.english} progress`}
                        />
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </Card>

          {weak.length > 0 ? (
            <Card>
              <CardTitle className="mb-3">
                <span className="flex items-center gap-2">
                  <Target className="h-4 w-4 text-nearly-500" aria-hidden />
                  Worth another look
                </span>
              </CardTitle>
              <p className="mb-4 text-sm text-muted">
                These are the items you have been getting wrong most often. A short session on them
                is worth more than a new lesson.
              </p>
              <div className="flex flex-wrap gap-2">
                {weak.map((id) => {
                  const entry =
                    scope.vocabulary.find((v) => v.id === id) ??
                    scope.grammar.find((g) => g.id === id);
                  if (!entry) return null;
                  const label = "harakat" in entry ? entry.harakat : entry.title;
                  return (
                    <Badge key={id} tone="nearly" className="font-arabic text-sm">
                      {label}
                    </Badge>
                  );
                })}
              </div>
              <Link
                href="/revision?mode=weak-vocabulary"
                className={buttonClasses("secondary", "sm", "mt-4")}
              >
                Practise these
              </Link>
            </Card>
          ) : null}
        </div>

        <div className="space-y-6">
          <Card>
            <CardTitle className="mb-3">
              <span className="flex items-center gap-2">
                <Repeat className="h-4 w-4 text-accent-600" aria-hidden />
                Revision
              </span>
            </CardTitle>
            {dueQueue.length > 0 ? (
              <>
                <p className="text-3xl font-semibold tabular-nums">{dueQueue.length}</p>
                <p className="mt-1 text-sm text-muted">
                  item{dueQueue.length === 1 ? "" : "s"} due for review today.
                </p>
              </>
            ) : (
              <p className="text-sm text-muted">
                Nothing is due yet. Revision appears here once you have practised a lesson and given
                the spacing a day or two to work.
              </p>
            )}
            <Link href="/revision" className={buttonClasses("secondary", "sm", "mt-4 w-full")}>
              Open revision
            </Link>
          </Card>

          <Card>
            <CardTitle className="mb-3">
              <span className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-gold-600" aria-hidden />
                Achievements
              </span>
            </CardTitle>
            {earned.length === 0 ? (
              <p className="text-sm text-muted">
                Finish your first lesson to earn <span className="font-medium">بداية</span> — First
                Steps.
              </p>
            ) : (
              <ul className="space-y-2">
                {earned.slice(0, 4).map((achievement) => (
                  <li key={achievement.id} className="text-sm">
                    <span className="font-medium">{achievement.title}</span>
                    <span className="block text-xs text-muted">{achievement.description}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <CardTitle className="mb-3">
              <span className="flex items-center gap-2">
                <BookMarked className="h-4 w-4" aria-hidden />
                Practise with the AI tutor
              </span>
            </CardTitle>
            <p className="text-sm text-muted">
              A one-to-one conversation using only the {scope.vocabulary.length} words and{" "}
              {scope.grammar.length} rules you have met so far.
            </p>
            {next ? (
              <Link
                href={`/lessons/${next.slug}?tab=tutor`}
                className={buttonClasses("primary", "sm", "mt-4 w-full")}
              >
                Start a session
              </Link>
            ) : (
              <Button size="sm" className="mt-4 w-full" disabled>
                Start a session
              </Button>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
