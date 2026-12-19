import assert from "node:assert/strict";
import test from "node:test";

import type { Course } from "@/types/course";

import { getAddableCourses } from "./course-selection";

function section(courseCode: string, sectionCode: string): Course {
  return {
    Course: courseCode,
    "Course Title": `${courseCode} title`,
    Section: sectionCode,
    Dates: "2/9/2026 to 6/5/2026",
    Credits: "3.00",
    Instructor: "",
    "Delivery Method": "Classroom",
    Schedule: [{ day: "Monday", time: "9:00AM to 10:15AM" }],
  };
}

test("getAddableCourses rejects another section of an already selected course", () => {
  const current = [section("MATH1010", "MATH-01")];

  assert.deepEqual(
    getAddableCourses(current, [section("MATH1010", "MATH-02")]),
    [],
  );
});

test("getAddableCourses rejects a section that is already selected", () => {
  const selected = section("MATH1010", "MATH-01");

  assert.deepEqual(getAddableCourses([selected], [selected]), []);
});

test("getAddableCourses keeps only the first section of each new course", () => {
  const first = section("PHYS1010", "PHYS-01");
  const second = section("PHYS1010", "PHYS-02");
  const other = section("CHEM1010", "CHEM-01");

  assert.deepEqual(getAddableCourses([], [first, second, other]), [
    first,
    other,
  ]);
});
