import { Course } from "@/types/course";

/**
 * Return the candidates that can join the current selection: a section is
 * skipped when it, or another section of the same course, is already selected
 * or appears earlier in the candidates.
 */
export function getAddableCourses(
  current: readonly Course[],
  candidates: readonly Course[],
): Course[] {
  const sections = new Set(current.map((course) => course.Section));
  const courseCodes = new Set(current.map((course) => course.Course));

  return candidates.filter((course) => {
    if (sections.has(course.Section) || courseCodes.has(course.Course)) {
      return false;
    }
    sections.add(course.Section);
    courseCodes.add(course.Course);
    return true;
  });
}
