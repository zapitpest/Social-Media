# Arabiyyah

A study companion for students working through **Al-Arabiyyah Bayna Yadayk**
(العربية بين يديك). It teaches, drills and revises the book's own material — and
is built so that the AI tutor *cannot* teach Arabic the student has not reached
yet.

```bash
npm install
npm run dev          # http://localhost:3000 — works with no configuration at all
```

No database, no API key and no account are needed to run it. Everything except
the AI features works offline out of the box.

---

## ⚠️ The curriculum shipped here is placeholder content

**No textbook was supplied when this was built.** Unit 1 is seeded with three
lessons whose *topics and sequence* follow the published scope of Book 1
(greetings and introductions → nationality → family), but whose examples,
dialogues, exercises and page numbers are our own.

Every placeholder lesson is marked `"sourceStatus": "placeholder"` and carries a
warning banner in the UI, a badge in every listing, and a line on the teacher
dashboard. Nothing in the platform presents it as the book's own words.

To replace it with the real thing, see [`docs/CURRICULUM.md`](docs/CURRICULUM.md).
Until then:

```bash
npm run curriculum:stats     # shows exactly which lessons are placeholders
```

---

## The idea

Most language apps invent their own syllabus. This one does not have a syllabus:
it has a book, and the book is the single source of truth. A student on Lesson 3
gets Lesson 3 and everything before it — never a word from Lesson 4.

That constraint is what everything else is built around.

### The curriculum boundary is computed, not prompted

The tutor's system prompt explains the boundary, because models behave better
when they understand a rule than when they are merely bound by one. But the
prompt is not what enforces it.

Every lesson's vocabulary, plurals, example sentences, dialogue lines and
exercise answers are compiled into a **lexicon** — the set of Arabic word forms
a student has legitimately met (`src/lib/curriculum/scope.ts`). Every tutor
reply is tokenised and checked against it before the student sees it
(`src/lib/ai/guard.ts`).

Because guarding and streaming pull against each other — you cannot un-show a
sentence a student has read — replies are streamed at **sentence granularity**:
text is released only once a complete sentence has passed the check. If a
sentence fails, the whole reply is regenerated with the offending words named,
and the client is told to replace what it has shown. Two failures and the tutor
falls back to a safe prompt rather than risk teaching unseen material.

The same check guards text-to-speech and AI writing corrections. An endpoint
that will read any Arabic aloud is an endpoint that teaches any Arabic aloud.

### Feedback names the gap; it never says "wrong"

Beginners type what their keyboard gives them: bare alif for hamzated alif, `ه`
for `ة`, no harakat at all. Marking those as wrong teaches nothing about Arabic
and a great deal about our string comparison.

Answers are compared on a normalised form, and the *reason* for any remaining
difference is diagnosed separately (`src/lib/arabic/normalize.ts`), so feedback
reads "The letters are right — check your harakat" rather than "Incorrect".

### Marking is deterministic wherever it can be

Everything closed-ended is marked without a model: instant, free, reproducible,
and incapable of deciding on a whim that a correct answer is wrong. Only open
writing and speaking go to the AI, and those results are schema-validated and
scope-checked before they count.

Answer keys never reach the browser — exercises are narrowed through an explicit
client projection (`src/lib/curriculum/client-view.ts`) that simply has no field
to leak.

---

## What's here

| Area | Status |
| --- | --- |
| Curriculum engine — schema, validation, loader, scope, search | Complete, 186 tests |
| Ingestion pipeline + CLI (`validate` / `stats` / `ingest`) | Complete |
| Lesson flow — Learn, Vocabulary, Dialogue, Grammar, Writing, Speaking, Quiz, Homework | Complete |
| AI tutor with guarded streaming | Complete (needs `OPENAI_API_KEY`) |
| Spaced repetition + 8 revision modes | Complete |
| Drills — 9 practice shapes | Complete |
| Search across Arabic, transliteration, English and page numbers | Complete |
| Gamification — XP, levels, streaks with freezes, achievements | Complete |
| Speaking — recording, transcription, pronunciation scoring | Complete (needs `OPENAI_API_KEY`) |
| Teacher dashboard — curriculum coverage and content health | Complete |
| Teacher dashboard — classes, assignments, per-student analytics | Schema only; needs accounts |
| Supabase auth | Not wired up; anonymous identity is in place for it to upgrade |
| Parent dashboard | Not built |

Honest summary: the learning platform is finished and runnable. The
**classroom** layer has its data model (`prisma/schema.prisma`) but no UI, and
the teacher dashboard says so rather than showing invented numbers.

---

## Running modes

**Offline (default).** Student state is held per-process and keyed by an
anonymous cookie. Ephemeral by design — good for development and demos, lost on
restart.

**Persistent.** Set `DATABASE_URL` and progress moves to Postgres:

```bash
cp .env.example .env
# fill in DATABASE_URL and DIRECT_URL
npm run db:push
npm run dev
```

**With AI.** Set `OPENAI_API_KEY` to enable the tutor, dialogue rehearsal,
speaking assessment and AI marking. Everything else works without it, and the UI
says so where a feature is unavailable rather than failing silently.

---

## Commands

```bash
npm run dev                  # development server
npm run build                # production build
npm test                     # 186 unit tests
npm run typecheck            # tsc --noEmit
npm run curriculum:validate  # coherence-check every book (exits non-zero on error)
npm run curriculum:stats     # per-lesson coverage and provenance report
npm run curriculum:ingest -- bundle.json --out content/books/aby-1/lessons
```

`curriculum:validate` is a deploy gate. It fails on dangling references,
duplicate ids, ambiguous reading order, forward prerequisites and quizzes that
reference exercises from other lessons — because a dangling reference means the
tutor could be asked to teach something it has no source for.

---

## Documentation

- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — how the pieces fit, and why
- [`docs/CURRICULUM.md`](docs/CURRICULUM.md) — ingesting a real textbook
- [`docs/PEDAGOGY.md`](docs/PEDAGOGY.md) — the teaching rules, in plain prose
- [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) — Vercel, Supabase, monitoring

---

## Licence and content

The code is the deliverable here. **Al-Arabiyyah Bayna Yadayk is a copyrighted
textbook**, and this platform does not include it. Ingesting it is something you
do with a copy you are licensed to use, for students who own the book — the
platform is a companion to it, not a substitute for it, and the ingestion
pipeline exists precisely so that the book's content lives in your deployment
rather than in this repository.
