import { Course, DayOfWeek } from "@/types/course";
import { getInstructorDisplayName } from "@/lib/course-utils";

export interface CourseSearchTextOptions {
  /** Extra display labels for a weekday, such as localized names. */
  dayLabels?: (day: DayOfWeek) => string[];
  /** Label shown for sections without an instructor. */
  unassignedLabel?: string;
}

/**
 * Lowercase text and strip diacritics so "Nguyễn" and "nguyen" compare equal.
 */
export function normalizeSearchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase();
}

/** Split a query into normalized, non-empty search terms. */
export function tokenizeSearchQuery(query: string): string[] {
  return normalizeSearchText(query).split(/\s+/).filter(Boolean);
}

/**
 * Build the normalized text searched for a section: code, title, section,
 * instructor and meeting times, with both canonical and localized day names.
 */
export function getCourseSearchText(
  course: Course,
  { dayLabels, unassignedLabel }: CourseSearchTextOptions = {},
): string {
  const scheduleText = course.Schedule.map(({ day, time }) =>
    [day, ...(dayLabels?.(day) ?? []), time].join(" "),
  ).join(" ");

  return normalizeSearchText(
    [
      course.Course,
      course["Course Title"],
      course.Section,
      getInstructorDisplayName(course.Instructor, unassignedLabel),
      scheduleText,
    ].join(" "),
  );
}

/**
 * Whether normalized search text contains every term, in any order.
 */
export function matchesSearchTerms(
  searchText: string,
  terms: readonly string[],
): boolean {
  return terms.every((term) => searchText.includes(term));
}
