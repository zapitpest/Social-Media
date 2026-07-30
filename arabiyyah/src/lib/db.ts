import "server-only";

import { PrismaClient } from "@prisma/client";

/**
 * Prisma client singleton.
 *
 * Next's dev server re-evaluates modules on every change, which would otherwise
 * open a new connection pool per edit until Postgres refuses them.
 */
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
