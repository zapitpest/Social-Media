# Architecture

## The organising decision

The curriculum lives in **version-controlled JSON**, not in the database.

```
content/books/aby-1/
  book.json
  lessons/l01.json, l02.json, l03.json
```

The database holds only what a student or teacher *does* with the curriculum.
Curriculum objects are referenced by stable string ids (`lessonId`, `itemId`)
rather than by foreign key.

The tradeoff is that Postgres cannot enforce those references. What it buys:

- The book and the code ship together, so a lesson can never be out of step with
  the code that renders it.
- A content fix is a reviewable pull request, not an untracked row edit.
- `npm run curriculum:validate` can gate CI, so broken content cannot reach
  production at all.
- The whole app runs from a `git clone` with no infrastructure.

Referential integrity is recovered in `src/lib/curriculum/validate.ts`, which
checks coherence rather than mere structure — and fails the build when it finds
a problem.

## Layers

```
content/*.json          the book
      │
      ▼
lib/curriculum/         schema · validate · loader · queries · scope · search · ingest
      │                 ── pure, isomorphic, no I/O except loader.ts
      ▼
lib/{arabic,srs,grading,gamification}
      │                 ── pure domain logic, all unit tested
      ▼
lib/student/            state (pure reducers) · store (persistence seam)
      │
      ▼
lib/ai/                 prompt · guard · tutor · marker · client
      │
      ▼
app/                    server components · server actions · route handlers
components/             client islands
```

Dependencies point downward only. Nothing in `lib/curriculum` knows about React,
Prisma or OpenAI; nothing in `lib/srs` knows what a lesson is beyond an id.

## The curriculum boundary

This is the platform's central claim, so it is worth being precise about how it
is kept.

**Scope** (`lib/curriculum/scope.ts`) is a pure function of the student's
position in the book. `buildScope(curriculum, { bookId, lessonOrder })` collects
every lesson up to and including `lessonOrder`, and compiles a **lexicon**: the
normalised Arabic word forms reachable from those lessons — headwords, plurals,
example sentences, dialogue lines, exercise tokens and answers. Sentences count,
because a student who has read a dialogue has met its words in context.

**Checking** (`checkScope`) tokenises candidate text, keeps only Arabic-script
tokens, and tests each against the lexicon. English scaffolding is always
allowed: teaching *about* Arabic in English is not the same as teaching unseen
Arabic.

Two deliberate tolerances:

- The definite article is folded, so a student who has met `بَيْتٌ` has met
  `الْبَيْتُ`. Without this the guard would reject the book's own sentences.
- One unknown token per reply is treated as noise (a proper noun, a numeral, an
  inflection the lexicon does not list). Two or more is treated as the model
  wandering off the curriculum. A tutor that refuses to speak is worse than one
  that occasionally uses a predictable inflection.

**Enforcement points**, all of which use the same function:

| Surface | File |
| --- | --- |
| Tutor replies | `lib/ai/tutor.ts` |
| AI writing corrections | `lib/ai/marker.ts` |
| Text-to-speech | `app/api/speech/say/route.ts` |
| Listening-exercise audio | `app/api/speech/exercise/[id]/route.ts` |
| Lesson access | `app/lessons/[slug]/page.tsx` |
| Revision and drill queues | `lib/srs/queue.ts` |
| Search (default scope) | `app/search/page.tsx` |

Scope is always computed from the student's *recorded* position, never from
anything the client sends. A request claiming to be on lesson twelve does not
get lesson twelve's vocabulary.

## Guarded streaming

Streaming and fail-closed guarding conflict: you cannot un-show a sentence.

`runTutorTurn` buffers model deltas and releases text only at sentence
boundaries, after the accumulated reply has passed `checkScope`. On a violation
it abandons the generation, re-prompts with the offending words named, and emits
a `replace` event so the client swaps the message rather than appending. One
repair attempt; after that, a safe fallback reply.

The cost is a fraction of a second of perceived latency. The benefit is that the
guarantee is absolute rather than probabilistic.

## Marking

`lib/grading/grade.ts` marks every closed exercise type synchronously and
deterministically. Partial credit is real for ordering and matching. The
`diagnose` function in `lib/arabic/normalize.ts` peels normalisation steps one
at a time to work out *why* two answers differ — harakat, hamza, ta marbuta,
alif maqsura, word order, or spelling — so feedback names the actual mistake.

Only `write` and `speak` exercises set `requiresAiReview`. Those go to
`lib/ai/marker.ts`, whose output is Zod-validated and then scope-checked; a
correction that introduces an unseen word is dropped and the submission is
flagged for a teacher rather than shown.

Marking runs in a **server action**, not the browser. An answer key shipped to
the client is an answer key the student can read.

## Client boundary

`lib/curriculum/client-view.ts` narrows exercises before they cross to the
browser. `correctIndex`, `answer.accepted` and `modelAnswer` have no
representation in `ClientExercise` — the type cannot carry them, so no screen
can leak them by forgetting.

Shuffles are seeded by exercise id, so a student who reloads mid-question does
not have the options move under them.

## Student state

`lib/student/state.ts` is a set of pure reducers over a `StudentState` value:
`recordAttempt`, `completeStage`, `touchStudyDay`, `recordQuizResult`. All the
rules that decide when a lesson is finished, what an answer is worth and when a
word is due again live here, and are tested without a database.

`lib/student/store.ts` is the persistence seam. Two adapters:

- **Offline** — a per-process `Map` keyed by an anonymous cookie. Explicitly
  ephemeral. It is not a cache and not a fallback: if `DATABASE_URL` is set and
  the database is broken, the error surfaces rather than silently degrading a
  student's progress to memory.
- **Prisma** (`store-prisma.ts`) — used whenever `DATABASE_URL` is set.

The anonymous id is minted in `middleware.ts`, because server components can
read cookies but not write them. When Supabase auth is enabled, a sign-up
upgrades that same id, so a student who works through two lessons before
creating an account keeps them.

## Rendering

Server components do the data work; client islands handle interaction only —
the exercise runner, flashcards, dialogue stepping, tutor chat.

Lesson tabs are **links**, not client state, so a student can bookmark the
vocabulary of a lesson and the back button behaves.

Arabic typography is handled once, in `globals.css` and `components/arabic.tsx`:
`line-height: 2` and a Naskh face, because harakat collide with the line above
at normal Latin line heights. Mixed Arabic/English text is split by script so
each run is typeset in its own direction.

## Testing

186 unit tests over the pure layers. The suite deliberately tests behaviour that
matters rather than coverage percentage:

- `scope.test.ts` asserts that lesson 1 cannot see lesson 2's vocabulary, and
  that **every shipped exercise stays inside its own lesson's scope** — a
  content test as much as a code test.
- `guard.test.ts` asserts the tutor guard catches a reply reaching into a later
  lesson, and widens correctly as the student advances.
- `srs.test.ts` pins the scheduling behaviour, including the three departures
  from textbook SM-2.
- `grading.test.ts` asserts that feedback never contains the words "wrong" or
  "incorrect".

Three real bugs were found by these tests during the build: a `NaN` priority in
the revision queue (`lapses` read from the wrong object), a guard that rejected
definite-article forms of known words, and a scheduler that sent a
first-encounter failure away for a day.
