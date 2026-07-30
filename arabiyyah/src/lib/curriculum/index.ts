/**
 * Public surface of the curriculum engine.
 *
 * Note that `loader.ts` is intentionally *not* re-exported here: it touches the
 * filesystem and is server-only. Client components import types and pure
 * helpers from this module; server components import `./server`.
 */
export * from "./schema";
export * from "./queries";
export * from "./scope";
export * from "./search";
export { validateCurriculum, formatIssues } from "./validate";
export type { ValidationIssue, ValidationResult, IssueSeverity } from "./validate";
