import Link from "next/link";
import { Search as SearchIcon } from "lucide-react";

import { Badge, Card, EmptyState, PageHeader } from "@/components/ui";
import { curriculum } from "@/lib/curriculum/server";
import { searchByPage, searchCurriculum, type SearchResultType } from "@/lib/curriculum/search";
import { getStudent } from "@/lib/student/store";
import { formatPages } from "@/lib/utils";

export const metadata = { title: "Search" };

const TYPE_LABELS: Record<SearchResultType, string> = {
  lesson: "Lesson",
  vocabulary: "Word",
  grammar: "Grammar",
  conversation: "Dialogue",
  exercise: "Exercise",
};

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; scope?: string }>;
}) {
  const { q = "", scope = "covered" } = await searchParams;

  const content = curriculum();
  const student = await getStudent();

  // "Covered" is the default: searching turns up spoilers otherwise, and a
  // student who meets a word here before the book teaches it learns it without
  // the context the lesson would have given.
  const limitToCovered = scope !== "all";

  const asPage = Number.parseInt(q.trim(), 10);
  const results = q.trim()
    ? Number.isInteger(asPage) && String(asPage) === q.trim()
      ? searchByPage(content, asPage)
      : searchCurriculum(content, q, {
          maxLessonOrder: limitToCovered ? student.lessonOrder : undefined,
          bookId: student.bookId,
          limit: 40,
        })
    : [];

  return (
    <>
      <PageHeader
        title="Search the book"
        description="Look up a word, a rule, a dialogue or a page number. Type a number on its own to see everything the book teaches on that page."
      />

      <form method="get" className="mb-6 flex flex-wrap gap-3">
        <div className="relative min-w-64 flex-1">
          <SearchIcon
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
            aria-hidden
          />
          <input
            name="q"
            defaultValue={q}
            placeholder="ustadh · أستاذ · teacher · 12"
            className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-raised)] py-2.5 pl-10 pr-3 focus:border-accent-500 focus:outline-none"
            aria-label="Search the curriculum"
          />
        </div>

        <select
          name="scope"
          defaultValue={scope}
          className="rounded-lg border border-[var(--border)] bg-[var(--surface-raised)] px-3 py-2.5 text-sm"
          aria-label="Search scope"
        >
          <option value="covered">What I have covered</option>
          <option value="all">The whole book</option>
        </select>

        <button
          type="submit"
          className="rounded-lg bg-accent-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-accent-700"
        >
          Search
        </button>
      </form>

      {q.trim() === "" ? (
        <EmptyState
          title="Search the whole curriculum"
          description="Every word, rule, dialogue and exercise is indexed by Arabic, transliteration and English — and by the page it appears on in your book."
        />
      ) : results.length === 0 ? (
        <EmptyState
          title={`Nothing found for "${q}"`}
          description={
            limitToCovered
              ? "It may appear later in the book. Switch the scope to 'the whole book' to check."
              : "Try a different spelling, or search in English instead."
          }
        />
      ) : (
        <ul className="space-y-3">
          {results.map((result) => (
            <li key={`${result.type}-${result.id}`}>
              <Link href={`/lessons/${result.lessonSlug}`} className="block">
                <Card className="transition-colors hover:border-accent-500/50">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p
                        lang={/[ء-ي]/.test(result.title) ? "ar" : undefined}
                        dir={/[ء-ي]/.test(result.title) ? "rtl" : undefined}
                        className={
                          /[ء-ي]/.test(result.title)
                            ? "font-arabic text-2xl"
                            : "font-medium"
                        }
                      >
                        {result.title}
                      </p>
                      <p className="mt-0.5 text-sm text-muted">{result.subtitle}</p>
                    </div>
                    <div className="flex shrink-0 flex-wrap gap-1.5">
                      <Badge tone="accent">{TYPE_LABELS[result.type]}</Badge>
                      <Badge tone="neutral">{formatPages(result.page)}</Badge>
                    </div>
                  </div>
                  <p className="mt-3 text-xs text-muted">
                    Lesson {result.lessonOrder}: {result.lessonTitle}
                    {result.lessonOrder > student.lessonOrder ? " · not covered yet" : ""}
                  </p>
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
