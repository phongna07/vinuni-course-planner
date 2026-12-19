import assert from "node:assert/strict";
import test from "node:test";

import type { Course } from "@/types/course";

import {
  formatCourseList,
  MAX_COURSE_LIST_FILE_BYTES,
  parseCourseList,
  validateCourseListFile,
  validateCourseListText,
} from "./course-list";

function makeCourse(
  code: string,
  section: string,
  title = `Course ${code}`,
): Course {
  return {
    Course: code,
    "Course Title": title,
    Section: section,
    Dates: "2/9/2026 to 6/5/2026",
    Credits: "3.00",
    Instructor: "",
    "Delivery Method": "Classroom",
    Schedule: [{ day: "Monday", time: "9:00AM to 10:15AM" }],
  };
}

const catalog: Course[] = [
  makeCourse("COMP1010", "COMPSP2601", "Intro to Computing"),
  makeCourse("COMP1010", "COMPSP2602", "Intro to Computing"),
  makeCourse("MATH1010", "MATHSP2601", "Calculus - Part I"),
  makeCourse("ENGL1010", "ENGLSP2601", "Academic English"),
];

test("parseCourseList round-trips an exported course list", () => {
  const selection = [catalog[0], catalog[2], catalog[3]];
  const result = parseCourseList(formatCourseList(selection), catalog);

  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.courses, selection);
  assert.equal(result.totalLines, 3);
});

test("parseCourseList keeps separators inside course titles", () => {
  const result = parseCourseList(
    "Calculus - Part I - MATH1010 - MATHSP2601",
    catalog,
  );

  assert.deepEqual(result.courses, [catalog[2]]);
});

test("parseCourseList tolerates BOM, CRLF, blank lines, case, and spacing", () => {
  const text =
    "\uFEFF\r\n  intro   to computing -  comp1010  - compsp2601  \r\n\r\n";
  const result = parseCourseList(text, catalog);

  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.courses, [catalog[0]]);
  assert.equal(result.totalLines, 1);
});

test("parseCourseList reports malformed lines and skips them", () => {
  const text = [
    "Intro to Computing - COMP1010 - COMPSP2601",
    "just some text",
    "COMP1010 - COMPSP2602",
    "Academic English -  - ENGLSP2601",
  ].join("\n");
  const result = parseCourseList(text, catalog);

  assert.deepEqual(result.courses, [catalog[0]]);
  assert.deepEqual(
    result.errors.map(({ line, reason }) => ({ line, reason })),
    [
      { line: 2, reason: "invalidFormat" },
      { line: 3, reason: "invalidFormat" },
      { line: 4, reason: "invalidFormat" },
    ],
  );
});

test("parseCourseList rejects entries that do not match the catalog", () => {
  const text = [
    "Unknown - COMP9999 - NOPE0001",
    "Intro to Computing - MATH1010 - COMPSP2601",
    "Wrong Title - ENGL1010 - ENGLSP2601",
  ].join("\n");
  const result = parseCourseList(text, catalog);

  assert.deepEqual(result.courses, []);
  assert.deepEqual(
    result.errors.map(({ line, reason, section, actualCourse }) => ({
      line,
      reason,
      section,
      actualCourse,
    })),
    [
      {
        line: 1,
        reason: "sectionNotFound",
        section: "NOPE0001",
        actualCourse: undefined,
      },
      {
        line: 2,
        reason: "courseMismatch",
        section: "COMPSP2601",
        actualCourse: "COMP1010",
      },
      {
        line: 3,
        reason: "titleMismatch",
        section: "ENGLSP2601",
        actualCourse: undefined,
      },
    ],
  );
});

test("parseCourseList skips duplicates and courses already selected", () => {
  const text = [
    "Intro to Computing - COMP1010 - COMPSP2601",
    "Academic English - ENGL1010 - ENGLSP2601",
    "Academic English - ENGL1010 - ENGLSP2601",
    "Intro to Computing - COMP1010 - COMPSP2602",
    "Calculus - Part I - MATH1010 - MATHSP2601",
  ].join("\n");
  const result = parseCourseList(text, catalog, [catalog[0]]);

  assert.deepEqual(result.courses, [catalog[3], catalog[2]]);
  assert.deepEqual(
    result.errors.map(({ line, reason }) => ({ line, reason })),
    [
      { line: 1, reason: "alreadySelected" },
      { line: 3, reason: "duplicateLine" },
      { line: 4, reason: "courseAlreadySelected" },
    ],
  );
});

test("parseCourseList allows only one section per course within a file", () => {
  const text = [
    "Intro to Computing - COMP1010 - COMPSP2601",
    "Intro to Computing - COMP1010 - COMPSP2602",
  ].join("\n");
  const result = parseCourseList(text, catalog);

  assert.deepEqual(result.courses, [catalog[0]]);
  assert.equal(result.errors[0].reason, "courseAlreadySelected");
  assert.equal(result.errors[0].line, 2);
});

test("validateCourseListFile accepts only small plain-text .txt files", () => {
  assert.equal(
    validateCourseListFile({ name: "list.txt", type: "text/plain", size: 10 }),
    null,
  );
  assert.equal(
    validateCourseListFile({ name: "LIST.TXT", type: "", size: 10 }),
    null,
  );
  assert.equal(
    validateCourseListFile({ name: "list.csv", type: "text/csv", size: 10 }),
    "invalidFileType",
  );
  assert.equal(
    validateCourseListFile({ name: "list.txt", type: "image/png", size: 10 }),
    "invalidFileType",
  );
  assert.equal(
    validateCourseListFile({
      name: "list.txt",
      type: "text/plain",
      size: MAX_COURSE_LIST_FILE_BYTES + 1,
    }),
    "fileTooLarge",
  );
});

test("validateCourseListText rejects empty and binary content", () => {
  assert.equal(validateCourseListText("A - B - C"), null);
  assert.equal(validateCourseListText("\uFEFF \n\r\n "), "emptyFile");
  assert.equal(validateCourseListText("abc\u0000def"), "notText");
  assert.equal(validateCourseListText("abc\uFFFDdef"), "notText");
});
