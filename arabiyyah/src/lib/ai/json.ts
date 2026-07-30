/**
 * Pull the first balanced `{...}` out of a model reply.
 *
 * Models occasionally wrap JSON in prose or code fences despite being told not
 * to, and throwing away a perfectly good mark because it arrived inside a fence
 * would be a poor trade. Kept separate from `client.ts` so it can be tested
 * without pulling in the SDK.
 */
export function extractJsonObject(raw: string): unknown | null {
  const start = raw.indexOf("{");
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < raw.length; i++) {
    const char = raw[i];

    if (escaped) {
      escaped = false;
      continue;
    }
    if (char === "\\") {
      escaped = true;
      continue;
    }
    if (char === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;

    if (char === "{") depth++;
    else if (char === "}") {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(raw.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }
  }

  return null;
}
