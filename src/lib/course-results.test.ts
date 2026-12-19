import assert from "node:assert/strict";
import test from "node:test";

import type { Course, DayOfWeek } from "@/types/course";
import { DAYS_OF_WEEK } from "@/types/course";

import {
  type CourseResultsQuery,
  findCourseResults,
  indexCourses,
} from "./course-results";
import { tokenizeSearchQuery } from "./course-search";
import { getCourseTimeProfile } from "./schedule-utils";

function section(
  index: number,
  day: DayOfWeek = "Monday",
  time = "9:00AM to 10:15AM",
): Course {
  return {
    Course: `TEST${1000 + index}`,
    "Course Title": `Topic ${index}`,
    Section: `SEC${index}`,
    Dates: "2/9/2027 to 6/5/2027",
    Credits: "3.00",
    Instructor: "",
    "Delivery Method": "Classroom",
    Schedule: [{ day, time }],
  };
}

const allDays = Object.fromEntries(
  DAYS_OF_WEEK.map((day) => [day, true]),
) as Record<DayOfWeek, boolean>;

function query(overrides: Partial<CourseResultsQuery> = {}): CourseResultsQuery {
  return {
    terms: [],
    timeFilter: {
      days: allDays,
      timeRange: { startHour: null, endHour: null },
      hasActiveFilters: false,
    },
    hideConflicts: false,
    selected: [],
    limit: 100,
    ...overrides,
  };
}

function profiled(course: Course) {
  return { course, profile: getCourseTimeProfile(course) };
}

const catalog = Array.from({ length: 250 }, (_, index) => section(index));
const indexed = indexCourses(catalog);

test("findCourseResults returns the first page in catalog order and counts every match", () => {
  const { results, total } = findCourseResults(indexed, query());

  assert.equal(total, 250);
  assert.equal(results.length, 100);
  assert.deepEqual(
    results.map(({ course }) => course.Section),
    catalog.slice(0, 100).map((course) => course.Section),
  );
});

test("findCourseResults shows more sections as the limit grows, without gaps", () => {
  const firstPage = findCourseResults(indexed, query({ limit: 100 }));
  const secondPage = findCourseResults(indexed, query({ limit: 200 }));
  const lastPage = findCourseResults(indexed, query({ limit: 300 }));

  assert.deepEqual(
    secondPage.results.slice(0, 100),
    firstPage.results,
  );
  assert.equal(secondPage.results.length, 200);
  assert.equal(lastPage.results.length, 250);
  assert.equal(lastPage.total, 250);
});

test("findCourseResults counts only sections matching the search terms", () => {
  const { results, total } = findCourseResults(
    indexed,
    query({ terms: tokenizeSearchQuery("topic sec12"), limit: 5 }),
  );

  // SEC12 and SEC120-SEC129.
  assert.equal(total, 11);
  assert.equal(results.length, 5);
});

test("findCourseResults excludes hidden conflicts from the total", () => {
  const catalogWithFreeSlot = [
    section(1),
    section(2),
    section(3, "Tuesday"),
  ];
  const selected = [profiled(catalogWithFreeSlot[0])];

  const { results, total } = findCourseResults(
    indexCourses(catalogWithFreeSlot),
    query({
      selected,
      hideConflicts: true,
      timeFilter: {
        days: allDays,
        timeRange: { startHour: null, endHour: null },
        hasActiveFilters: true,
      },
    }),
  );

  assert.equal(total, 2);
  assert.deepEqual(
    results.map(({ course }) => course.Section),
    ["SEC1", "SEC3"],
  );
});

test("findCourseResults lists conflicts for visible sections but not the section itself", () => {
  const selected = [profiled(catalog[0])];
  const { results } = findCourseResults(
    indexed,
    query({ selected, limit: 2 }),
  );

  assert.deepEqual(results[0].conflictingCourses, []);
  assert.deepEqual(results[1].conflictingCourses, [catalog[0]]);
});
