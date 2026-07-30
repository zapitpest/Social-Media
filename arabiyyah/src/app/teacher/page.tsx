import { AlertTriangle, Database } from "lucide-react";

import { Badge, Card, CardTitle, PageHeader, ProgressBar, Stat } from "@/components/ui";
import { curriculum, curriculumIssues } from "@/lib/curriculum/server";
import { getLessons, listBooks } from "@/lib/curriculum/queries";
import { isPersistent } from "@/lib/student/store";
import { formatPages } from "@/lib/utils";

export const metadata = { title: "Teacher" };

/**
 * Teacher dashboard.
 *
 * Two halves. The classroom half — students, assignments, analytics — needs a
 * database and real accounts, and says so plainly rather than showing invented
 * numbers. The curriculum half works today and is arguably the more useful of
 * the two: it tells a teacher exactly which lessons have been transcribed from
 * the book, which are still placeholders, and what the validator is unhappy
 * about, so they know what their class will actually see.
 */
export default async function TeacherPage() {
  const content = curriculum();
  const issues = curriculumIssues();
  const books = listBooks(content);
  const persistent = isPersistent();

  const allLessons = books.flatMap((book) => getLessons(content, book.id));
  const byStatus = {
    verified: allLessons.filter((l) => l.sourceStatus === "verified").length,
    draft: allLessons.filter((l) => l.sourceStatus === "draft").length,
    placeholder: allLessons.filter((l) => l.sourceStatus === "placeholder").length,
  };

  const totalVocabulary = allLessons.reduce((n, l) => n + l.vocabulary.length, 0);
  const totalGrammar = allLessons.reduce((n, l) => n + l.grammar.length, 0);
  const totalExercises = allLessons.reduce((n, l) => n + l.exercises.length, 0);

  const errors = issues.filter((i) => i.severity === "error");
  const warnings = issues.filter((i) => i.severity === "warning");

  return (
    <>
      <PageHeader
        eyebrow="Classroom"
        title="Teacher dashboard"
        description="Curriculum coverage and content health. Class management appears here once accounts are configured."
      />

      {!persistent ? (
        <Card className="mb-8 flex gap-3 border-nearly-500/40 bg-nearly-100 text-nearly-700 dark:bg-nearly-700/20 dark:text-nearly-100">
          <Database className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
          <div className="text-sm">
            <p className="font-semibold">Running without a database.</p>
            <p className="mt-1">
              Classes, assignments, submissions and per-student analytics need persistent storage.
              Set <code className="rounded bg-black/10 px-1">DATABASE_URL</code> and run{" "}
              <code className="rounded bg-black/10 px-1">npm run db:push</code> to enable them.
              Student progress in this mode is held in memory and is lost on restart.
            </p>
          </div>
        </Card>
      ) : null}

      <div className="mb-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Lessons" value={allLessons.length} hint={`${books.length} book(s) loaded`} />
        <Stat label="Vocabulary" value={totalVocabulary} />
        <Stat label="Grammar rules" value={totalGrammar} />
        <Stat label="Exercises" value={totalExercises} />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardTitle className="mb-4">Curriculum coverage</CardTitle>

            <div className="mb-5 space-y-3">
              <div>
                <div className="mb-1 flex justify-between text-sm">
                  <span>Verified against the book</span>
                  <span className="tabular-nums text-muted">
                    {byStatus.verified} / {allLessons.length}
                  </span>
                </div>
                <ProgressBar
                  value={allLessons.length === 0 ? 0 : byStatus.verified / allLessons.length}
                  tone="success"
                  label="Verified lessons"
                />
              </div>
            </div>

            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[var(--border)] text-left text-xs uppercase tracking-wide text-muted">
                  <th className="pb-2 font-medium">Lesson</th>
                  <th className="pb-2 font-medium">Pages</th>
                  <th className="pb-2 text-right font-medium">Words</th>
                  <th className="pb-2 text-right font-medium">Rules</th>
                  <th className="pb-2 text-right font-medium">Source</th>
                </tr>
              </thead>
              <tbody>
                {allLessons.map((lesson) => (
                  <tr key={lesson.id} className="border-b border-[var(--border)] last:border-0">
                    <td className="py-2.5">
                      <span className="font-medium">{lesson.order}. </span>
                      {lesson.title.english}
                    </td>
                    <td className="py-2.5 text-muted">{formatPages(lesson.pages)}</td>
                    <td className="py-2.5 text-right tabular-nums">{lesson.vocabulary.length}</td>
                    <td className="py-2.5 text-right tabular-nums">{lesson.grammar.length}</td>
                    <td className="py-2.5 text-right">
                      <Badge
                        tone={
                          lesson.sourceStatus === "verified"
                            ? "success"
                            : lesson.sourceStatus === "draft"
                              ? "neutral"
                              : "nearly"
                        }
                      >
                        {lesson.sourceStatus}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>

          {byStatus.placeholder > 0 ? (
            <Card className="border-nearly-500/40">
              <CardTitle className="mb-2">
                <span className="flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-nearly-500" aria-hidden />
                  {byStatus.placeholder} lesson{byStatus.placeholder === 1 ? "" : "s"} are
                  placeholders
                </span>
              </CardTitle>
              <p className="text-sm text-muted">
                These have not been transcribed from the textbook. The topics and sequence follow
                the published scope, but the examples, dialogues, exercises and page numbers were
                written to exercise the platform. Students see a warning banner on every one.
              </p>
              <p className="mt-3 text-sm text-muted">
                To replace them: transcribe the pages into a bundle and run{" "}
                <code className="rounded bg-[var(--surface-sunken)] px-1">
                  npm run curriculum:ingest -- bundle.json
                </code>
                . See <code className="rounded bg-[var(--surface-sunken)] px-1">docs/CURRICULUM.md</code>.
              </p>
            </Card>
          ) : null}
        </div>

        <div className="space-y-6">
          <Card>
            <CardTitle className="mb-3">Content health</CardTitle>
            {issues.length === 0 ? (
              <p className="text-sm text-muted">
                The curriculum validates cleanly — no dangling references, no ordering conflicts.
              </p>
            ) : (
              <>
                <div className="mb-3 flex gap-2">
                  {errors.length > 0 ? <Badge tone="alert">{errors.length} errors</Badge> : null}
                  {warnings.length > 0 ? (
                    <Badge tone="nearly">{warnings.length} warnings</Badge>
                  ) : null}
                </div>
                <ul className="space-y-2 text-xs">
                  {issues.slice(0, 12).map((issue, i) => (
                    <li key={i}>
                      <span className="font-mono text-muted">{issue.location}</span>
                      <span className="block">{issue.message}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Card>

          <Card>
            <CardTitle className="mb-3">Coming with accounts</CardTitle>
            <ul className="space-y-2 text-sm text-muted">
              <li>Classes and join codes</li>
              <li>Assigning a lesson, a vocabulary set or specific exercises</li>
              <li>Instant marking, with teacher override</li>
              <li>Per-student weak vocabulary and grammar</li>
              <li>Time spent, completion and attendance</li>
              <li>CSV export</li>
            </ul>
            <p className="mt-3 text-xs text-muted">
              The data model for all of this is already in{" "}
              <code className="rounded bg-[var(--surface-sunken)] px-1">prisma/schema.prisma</code>.
            </p>
          </Card>
        </div>
      </div>
    </>
  );
}
