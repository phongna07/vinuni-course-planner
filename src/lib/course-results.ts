import { Course } from "@/types/course";
import {
  type CourseSearchTextOptions,
  getCourseSearchText,
  matchesSearchTerms,
} from "@/lib/course-search";
import {
  type CourseTimeProfile,
  getCourseTimeProfile,
  type TimeFilterOptions,
  timeProfileMatchesFilter,
  timeProfilesConflict,
} from "@/lib/schedule-utils";

/** Number of search results rendered at first and added by "Show more". */
export const COURSE_RESULTS_PAGE_SIZE = 100;

export interface IndexedCourse {
  course: Course;
  profile: CourseTimeProfile;
  searchText: string;
}

export interface ProfiledCourse {
  course: Course;
  profile: CourseTimeProfile;
}

export interface CourseResult {
  course: Course;
  conflictingCourses: Course[];
}

export interface CourseResultsQuery {
  terms: readonly string[];
  timeFilter: TimeFilterOptions;
  hideConflicts: boolean;
  selected: readonly ProfiledCourse[];
  /** Maximum number of results to return; matches beyond it are only counted. */
  limit: number;
}

export interface CourseResults {
  results: CourseResult[];
  /** Number of sections matching the query, including those beyond `limit`. */
  total: number;
}

/** Parse schedules and build search text once for a catalog. */
export function indexCourses(
  courses: readonly Course[],
  searchOptions?: CourseSearchTextOptions,
): IndexedCourse[] {
  return courses.map((course) => ({
    course,
    profile: getCourseTimeProfile(course),
    searchText: getCourseSearchText(course, searchOptions),
  }));
}

/**
 * Filter an indexed catalog by time, search terms and conflicts. Catalog order
 * is preserved; the first `limit` matches are returned and all are counted.
 */
export function findCourseResults(
  indexedCourses: readonly IndexedCourse[],
  { terms, timeFilter, hideConflicts, selected, limit }: CourseResultsQuery,
): CourseResults {
  const selectedSections = new Set(
    selected.map(({ course }) => course.Section),
  );
  const results: CourseResult[] = [];
  let total = 0;

  for (const { course, profile, searchText } of indexedCourses) {
    if (!timeProfileMatchesFilter(profile, timeFilter)) continue;
    if (!matchesSearchTerms(searchText, terms)) continue;

    // Conflicts are only needed to hide sections or to describe visible ones.
    const needsConflicts = hideConflicts || results.length < limit;
    const conflictingCourses = needsConflicts
      ? selected
          .filter(
            (other) =>
              other.course.Section !== course.Section &&
              timeProfilesConflict(profile, other.profile),
          )
          .map((other) => other.course)
      : [];

    // Already selected sections stay visible even when hiding conflicts.
    if (
      hideConflicts &&
      conflictingCourses.length > 0 &&
      !selectedSections.has(course.Section)
    ) {
      continue;
    }

    total++;
    if (results.length < limit) {
      results.push({ course, conflictingCourses });
    }
  }

  return { results, total };
}
