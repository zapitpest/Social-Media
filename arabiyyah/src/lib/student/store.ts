import "server-only";

import { cookies } from "next/headers";

import { curriculum } from "@/lib/curriculum/server";
import { listBooks } from "@/lib/curriculum/queries";

import { createStudent, type StudentState } from "./state";

/**
 * Where student state lives.
 *
 * The app is written against this seam rather than against Prisma directly, so
 * that the same pages run in two modes:
 *
 *  - **Offline mode** (no `DATABASE_URL`): state is held per-process and keyed
 *    by an anonymous cookie. Good enough to run, demo and develop the whole
 *    platform without infrastructure — and it is what makes `npm run dev` work
 *    straight after `git clone`.
 *  - **Persistent mode** (`DATABASE_URL` set): the Prisma adapter in
 *    `store-prisma.ts` is used instead, and state survives restarts and scales
 *    across instances.
 *
 * Offline state is explicitly ephemeral. It is not a cache and it is not a
 * fallback for a failed database — if persistence is configured and broken, the
 * error surfaces rather than silently degrading a student's progress to memory.
 */

const STUDENT_COOKIE = "arabiyyah.student";

/** Offline-mode storage. Ephemeral by design; see the note above. */
const offlineStore = new Map<string, StudentState>();

export interface StudentStore {
  load(id: string): Promise<StudentState | null>;
  save(state: StudentState): Promise<void>;
}

const offlineAdapter: StudentStore = {
  async load(id) {
    return offlineStore.get(id) ?? null;
  },
  async save(state) {
    offlineStore.set(state.id, state);
  },
};

export function isPersistent(): boolean {
  return Boolean(process.env.DATABASE_URL);
}

async function adapter(): Promise<StudentStore> {
  if (!isPersistent()) return offlineAdapter;
  const { prismaStudentStore } = await import("./store-prisma");
  return prismaStudentStore;
}

function defaultBookId(): string {
  return listBooks(curriculum())[0]?.id ?? "aby-1";
}

/**
 * Resolve the current student, creating one on first visit.
 *
 * There is no sign-in wall: a student who lands on the app can start lesson one
 * immediately, and authentication (Supabase) upgrades the same anonymous id
 * into a real account without losing progress.
 */
export async function getStudent(): Promise<StudentState> {
  const jar = await cookies();
  const existingId = jar.get(STUDENT_COOKIE)?.value;

  if (existingId) {
    const found = await (await adapter()).load(existingId);
    if (found) return found;
  }

  const id = existingId ?? crypto.randomUUID();
  const student = createStudent({ id, bookId: defaultBookId() });
  await (await adapter()).save(student);
  return student;
}

/** The cookie can only be written from a server action or route handler. */
export async function ensureStudentCookie(id: string): Promise<void> {
  const jar = await cookies();
  if (jar.get(STUDENT_COOKIE)?.value === id) return;
  jar.set(STUDENT_COOKIE, id, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 24 * 365,
    path: "/",
  });
}

/** Apply a pure transition and persist the result. */
export async function updateStudent(
  mutate: (state: StudentState) => StudentState,
): Promise<StudentState> {
  const current = await getStudent();
  const next = mutate(current);
  await (await adapter()).save(next);
  await ensureStudentCookie(next.id);
  return next;
}
