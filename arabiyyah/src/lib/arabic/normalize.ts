/**
 * Arabic text normalisation.
 *
 * Beginners type what they hear and what their keyboard gives them: bare alif
 * for hamzated alif, `ه` for `ة`, no harakat at all. Marking those as wrong
 * teaches nothing about Arabic and a great deal about our string comparison, so
 * comparisons are made on a normalised form and the *reason* for any remaining
 * difference is reported separately (see `diagnose`).
 */

/** Harakat and other combining marks: fathatan…sukun, superscript alif, shadda. */
const DIACRITICS = /[ً-ْٰٓ-ٕـ]/g;

/** Arabic-Indic and extended Arabic-Indic digits. */
const ARABIC_INDIC_DIGITS = /[٠-٩۰-۹]/g;

const PUNCTUATION = /[.,!?;:"'“”‘’()[\]{}«»،؛؟۔–—-]/g;

export interface NormalizeOptions {
  /** Remove harakat, shadda and tatweel. Default true. */
  stripDiacritics?: boolean;
  /** Fold أ إ آ ٱ → ا, ى → ي, ؤ ئ → ء. Default true. */
  foldOrthography?: boolean;
  /** Fold ة → ه. Default true; disable when marking spelling explicitly. */
  foldTaMarbuta?: boolean;
  /** Strip punctuation and collapse whitespace. Default true. */
  stripPunctuation?: boolean;
}

const DEFAULTS: Required<NormalizeOptions> = {
  stripDiacritics: true,
  foldOrthography: true,
  foldTaMarbuta: true,
  stripPunctuation: true,
};

/** Remove harakat only, leaving letters untouched. */
export function stripHarakat(input: string): string {
  return input.replace(DIACRITICS, "");
}

/** Does the string carry any vocalisation? Used to grade harakat exercises. */
export function hasHarakat(input: string): boolean {
  return /[ً-ْٰ]/.test(input);
}

export function normalizeArabic(input: string, options: NormalizeOptions = {}): string {
  const opts = { ...DEFAULTS, ...options };
  let out = input.normalize("NFC");

  if (opts.stripDiacritics) out = out.replace(DIACRITICS, "");

  if (opts.foldOrthography) {
    out = out
      .replace(/[آأإٱ]/g, "ا") // آ أ إ ٱ → ا
      .replace(/ى/g, "ي") // ى → ي
      .replace(/[ؤئ]/g, "ء"); // ؤ ئ → ء
  }

  if (opts.foldTaMarbuta) out = out.replace(/ة/g, "ه"); // ة → ه

  out = out.replace(ARABIC_INDIC_DIGITS, (d) =>
    String(d.charCodeAt(0) >= 0x06f0 ? d.charCodeAt(0) - 0x06f0 : d.charCodeAt(0) - 0x0660),
  );

  if (opts.stripPunctuation) out = out.replace(PUNCTUATION, " ");

  return out.replace(/\s+/g, " ").trim().toLowerCase();
}

/** Split into comparable word tokens. Empty tokens are dropped. */
export function tokenizeArabic(input: string, options: NormalizeOptions = {}): string[] {
  const normalized = normalizeArabic(input, options);
  return normalized.split(" ").filter((t) => t.length > 0);
}

/** True when the string contains at least one Arabic letter. */
export function containsArabic(input: string): boolean {
  return /[ء-يٱ-ۓ]/.test(input);
}

/** Keep only tokens that are actually Arabic script. */
export function arabicTokens(input: string): string[] {
  return tokenizeArabic(input).filter(containsArabic);
}

// ---------------------------------------------------------------------------
// Distance and near-miss diagnosis
// ---------------------------------------------------------------------------

/** Standard Levenshtein distance, iterative with a single row buffer. */
export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  const current = new Array<number>(b.length + 1);

  for (let i = 1; i <= a.length; i++) {
    current[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const substitution = (previous[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1);
      const insertion = (current[j - 1] ?? 0) + 1;
      const deletion = (previous[j] ?? 0) + 1;
      current[j] = Math.min(substitution, insertion, deletion);
    }
    previous = [...current];
  }

  return previous[b.length] ?? 0;
}

/** 0–1 similarity, 1 being identical. */
export function similarity(a: string, b: string): number {
  const longest = Math.max(a.length, b.length);
  if (longest === 0) return 1;
  return 1 - levenshtein(a, b) / longest;
}

export type Discrepancy =
  | "harakat"
  | "hamza"
  | "ta-marbuta"
  | "alif-maqsura"
  | "word-order"
  | "spelling";

/**
 * Explain *why* two answers differ, so feedback can name the actual mistake
 * ("your hamza is missing") instead of a bare "incorrect".
 *
 * Returns an empty array when the strings match exactly.
 */
export function diagnose(attempt: string, expected: string): Discrepancy[] {
  if (attempt.normalize("NFC") === expected.normalize("NFC")) return [];

  const found: Discrepancy[] = [];
  const fully = (s: string) => normalizeArabic(s);

  // Peel one normalisation at a time; whichever step makes the strings agree
  // is the difference that matters.
  const noHarakat = (s: string) => normalizeArabic(s, { foldOrthography: false, foldTaMarbuta: false });
  if (noHarakat(attempt) === noHarakat(expected)) return ["harakat"];

  const strippedAttempt = stripHarakat(attempt);
  const strippedExpected = stripHarakat(expected);

  if (/[آأإؤئء]/.test(strippedExpected) !== /[آأإؤئء]/.test(strippedAttempt)) {
    found.push("hamza");
  }
  if (strippedExpected.includes("ة") && !strippedAttempt.includes("ة")) {
    found.push("ta-marbuta");
  }
  if (strippedExpected.includes("ى") && !strippedAttempt.includes("ى")) {
    found.push("alif-maqsura");
  }

  const attemptWords = fully(attempt).split(" ").filter(Boolean).sort();
  const expectedWords = fully(expected).split(" ").filter(Boolean).sort();
  if (
    attemptWords.length === expectedWords.length &&
    attemptWords.every((w, i) => w === expectedWords[i]) &&
    fully(attempt) !== fully(expected)
  ) {
    found.push("word-order");
  }

  if (found.length === 0 && fully(attempt) !== fully(expected)) found.push("spelling");

  return found;
}
