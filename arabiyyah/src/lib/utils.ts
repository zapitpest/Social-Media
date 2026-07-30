import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/** Merge Tailwind classes, with later classes winning conflicts. */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/** "35 min" / "1 h 15 min" */
export function formatMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

/** "p. 12" / "pp. 12–21" */
export function formatPages(pages: { start: number; end?: number }): string {
  return pages.end && pages.end !== pages.start
    ? `pp. ${pages.start}–${pages.end}`
    : `p. ${pages.start}`;
}

export function percent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

/** Deterministic shuffle, so a student who reloads sees the same order. */
export function seededShuffle<T>(items: readonly T[], seed: string): T[] {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    hash = (Math.imul(hash, 48271) + 11) % 2147483647;
    const j = Math.abs(hash) % (i + 1);
    const a = result[i]!;
    const b = result[j]!;
    result[i] = b;
    result[j] = a;
  }
  return result;
}
