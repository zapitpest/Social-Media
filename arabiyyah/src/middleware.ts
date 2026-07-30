import { NextResponse, type NextRequest } from "next/server";

/**
 * Assign the anonymous student id.
 *
 * Server components can read cookies but not write them, so the identity has to
 * exist before the first page renders — otherwise every render would mint a new
 * student and progress would never stick. Middleware is the only place in the
 * request lifecycle where that can happen.
 *
 * When Supabase auth is enabled this id is the anonymous identity that a
 * sign-up upgrades, so a student who works through two lessons before creating
 * an account keeps them.
 */
const STUDENT_COOKIE = "arabiyyah.student";

export function middleware(request: NextRequest) {
  if (request.cookies.has(STUDENT_COOKIE)) return NextResponse.next();

  const response = NextResponse.next();
  response.cookies.set(STUDENT_COOKIE, crypto.randomUUID(), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 24 * 365,
    path: "/",
  });
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|mp3)$).*)"],
};
