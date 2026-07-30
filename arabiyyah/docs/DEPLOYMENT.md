# Deployment

## Local

```bash
npm install
npm run dev
```

That is the whole setup. No database, no API key, no account. Student state is
held in memory keyed by an anonymous cookie, and AI features report that they
are unavailable rather than failing silently.

## Environment

Copy `.env.example` to `.env` and fill in what you need. Everything is optional
except in the mode it enables.

| Variable | Enables | Required |
| --- | --- | --- |
| `DATABASE_URL` | Persistent progress | For anything beyond a demo |
| `DIRECT_URL` | `prisma db push` / `migrate` | With `DATABASE_URL` |
| `OPENAI_API_KEY` | Tutor, speech, AI marking | For AI features |
| `NEXT_PUBLIC_SUPABASE_URL` | Auth and audio storage | For accounts or book audio |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Auth | With the URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-side storage writes | Server only — never expose |
| `ENABLED_BOOKS` | Which books this deployment serves | Defaults to all |
| `REDIS_URL` | Shared cache | Optional |
| `SENTRY_DSN`, `NEXT_PUBLIC_POSTHOG_KEY` | Telemetry | Optional |

Model choice is configurable (`OPENAI_TUTOR_MODEL`, `OPENAI_TRANSCRIBE_MODEL`,
`OPENAI_TTS_MODEL`, `OPENAI_EMBEDDING_MODEL`) so the tutor can be moved to a
cheaper or newer model without a code change.

## Database (Supabase Postgres)

Two connection strings, deliberately:

- `DATABASE_URL` — the **pooled** connection (pgBouncer, port 6543) used at
  runtime. Serverless functions open far more connections than Postgres will
  accept directly.
- `DIRECT_URL` — the **direct** connection (port 5432) used by migrations, which
  need session-level features pgBouncer does not pass through.

```bash
npm run db:push          # development
npx prisma migrate deploy # production
```

## Vercel

```bash
vercel link
vercel env add DATABASE_URL production
# … and the rest
vercel deploy --prod
```

Two things to know:

**Curriculum files must be traced into the deployment.** They are read from disk
at request time by server components, which Vercel's bundler cannot infer.
`next.config.ts` already declares this:

```ts
outputFileTracingIncludes: { "/**": ["./content/**/*"] }
```

**The tutor route streams.** It runs on the Node runtime (`export const runtime
= "nodejs"`) and sets `Cache-Control: no-cache, no-transform` — without
`no-transform`, proxies may buffer the response and destroy the streaming.
Speech scoring sets `maxDuration = 60`, since transcription plus assessment can
exceed the default limit.

## Gate the deploy on the curriculum

Broken content is worse than broken code: it teaches something false with the
app's authority behind it.

```yaml
name: CI
on: [push, pull_request]
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22, cache: npm }
      - run: npm ci
      - run: npm run curriculum:validate   # fails on incoherent content
      - run: npm run typecheck
      - run: npm test
      - run: npm run build
```

`curriculum:validate` exits non-zero on dangling references, duplicate ids,
ambiguous reading order and forward prerequisites. It should block merges.

## Audio storage

Create a public bucket (default name `curriculum-audio`) and upload files at the
paths named in the curriculum JSON:

```
curriculum-audio/aby-1/l01/salam.mp3
```

Where a recording is missing, the platform synthesises one. The text is
scope-checked before synthesis, so the endpoint cannot be used to have arbitrary
Arabic read aloud.

## Monitoring

Telemetry is opt-in and no-ops when unset, so a deployment without Sentry or
PostHog is a supported configuration rather than a degraded one. Add them by
installing the SDKs and reading the environment variables already documented in
`.env.example`.

Two signals worth alerting on, both specific to this platform:

- **`ReviewFlag` rows** (`prisma/schema.prisma`) — every time the tutor's output
  guard trips or the model flags its own uncertainty. A rising rate on one
  lesson usually means that lesson's vocabulary is too thin for the conversations
  it is asking students to have. This is a *content* signal, not a model one,
  and it is how curriculum gaps surface.
- **Curriculum validation errors at boot.** `loadCurriculum` logs loudly and
  serves only what validated. If this fires in production, content has been
  deployed that CI should have caught.

## Scaling notes

The curriculum is parsed once per process and memoised; it is immutable for the
lifetime of a deployment, so there is no invalidation to get wrong. Search builds
its index lazily against the same object identity.

`Attempt` is the highest-volume table and is append-only. Aggregates
(`Mastery`, `Profile.totalXp`) are denormalised from it for cheap dashboard
reads, but the raw attempts are kept in full — so a change to how mastery is
calculated can be applied retrospectively rather than only to future answers.
