import Link from "next/link";
import { Check, Lock } from "lucide-react";

import { SourceBadge } from "@/components/arabic";
import { Badge, Card, CardTitle, EmptyState, PageHeader, ProgressBar } from "@/components/ui";
import { getBook, getLessons, getUnitLessons } from "@/lib/curriculum/queries";
import { curriculum } from "@/lib/curriculum/server";
import { lessonCompletion, lessonProgress } from "@/lib/student/state";
import { getStudent } from "@/lib/student/store";
import { formatMinutes, formatPages } from "@/lib/utils";

export const metadata = { title: "The book" };

export default async function LessonsPage() {
  const content = curriculum();
  const student = await getStudent();

  const book = getBook(content, student.bookId);
  const lessons = getLessons(content, student.bookId);

  if (!book) {
    return (
      <EmptyState
        title="No book loaded"
        description="Add a book under content/books and run `npm run curriculum:validate`."
      />
    );
  }

  const completed = lessons.filter((l) => lessonProgress(student, l).status === "completed").length;

  return (
    <>
      <PageHeader
        eyebrow={book.publisher}
        title={book.title.english}
        description={`${lessons.length} lessons across ${book.units.length} units. You have completed ${completed}.`}
      />

      <div className="mb-8 max-w-md">
        <ProgressBar value={lessons.length === 0 ? 0 : completed / lessons.length} label="Book progress" />
      </div>

      <div className="space-y-10">
        {book.units.map((unit) => {
          const unitLessons = getUnitLessons(content, book.id, unit.id);

          return (
            <section key={unit.id}>
              <div className="mb-4">
                <h2 className="text-lg font-semibold">
                  Unit {unit.order}: {unit.title.english}
                </h2>
                <p lang="ar" dir="rtl" className="font-arabic text-lg text-muted">
                  {unit.title.arabic}
                </p>
                <p className="mt-1 max-w-2xl text-sm text-muted">{unit.description}</p>
              </div>

              {unitLessons.length === 0 ? (
                <Card className="bg-[var(--surface-sunken)]">
                  <p className="text-sm text-muted">
                    This unit has not been ingested yet. Run the ingestion pipeline against a
                    transcription of these pages to add it.
                  </p>
                </Card>
              ) : (
                <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {unitLessons.map((lesson) => {
                    const progress = lessonProgress(student, lesson);
                    const locked = lesson.order > student.lessonOrder + 1;
                    const completion = lessonCompletion(student, lesson);

                    const inner = (
                      <>
                        <div className="mb-3 flex items-start justify-between gap-2">
                          <span
                            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${
                              progress.status === "completed"
                                ? "bg-success-500 text-white"
                                : locked
                                  ? "bg-[var(--surface-sunken)] text-muted"
                                  : "bg-accent-100 text-accent-700 dark:bg-accent-900 dark:text-accent-100"
                            }`}
                          >
                            {progress.status === "completed" ? (
                              <Check className="h-4 w-4" aria-hidden />
                            ) : locked ? (
                              <Lock className="h-4 w-4" aria-hidden />
                            ) : (
                              lesson.order
                            )}
                          </span>
                          <SourceBadge status={lesson.sourceStatus} />
                        </div>

                        <CardTitle>{lesson.title.english}</CardTitle>
                        <p lang="ar" dir="rtl" className="font-arabic text-lg text-muted">
                          {lesson.title.arabic}
                        </p>

                        <div className="mt-3 flex flex-wrap gap-1.5">
                          <Badge tone="neutral">{formatPages(lesson.pages)}</Badge>
                          <Badge tone="neutral">{formatMinutes(lesson.estimatedMinutes)}</Badge>
                          <Badge tone="neutral">{lesson.vocabulary.length} words</Badge>
                        </div>

                        {!locked ? (
                          <div className="mt-4">
                            <ProgressBar
                              value={completion}
                              tone={progress.status === "completed" ? "success" : "accent"}
                              label={`${lesson.title.english} progress`}
                            />
                          </div>
                        ) : (
                          <p className="mt-4 text-xs text-muted">
                            Unlocks when you reach lesson {lesson.order - 1}.
                          </p>
                        )}
                      </>
                    );

                    return (
                      <li key={lesson.id}>
                        {locked ? (
                          <Card className="h-full opacity-60">{inner}</Card>
                        ) : (
                          <Link href={`/lessons/${lesson.slug}`} className="block h-full">
                            <Card className="h-full transition-colors hover:border-accent-500/50">
                              {inner}
                            </Card>
                          </Link>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </>
  );
}
