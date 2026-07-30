import "server-only";

import { loadCurriculum } from "./loader";
import type { Curriculum } from "./schema";

/** The validated curriculum for this deployment. */
export function curriculum(): Curriculum {
  return loadCurriculum().curriculum;
}

/** Validation issues from the last load, for the reviewer dashboard. */
export function curriculumIssues() {
  return loadCurriculum().issues;
}

export { loadCurriculum, clearCurriculumCache, readRawCurriculum } from "./loader";
