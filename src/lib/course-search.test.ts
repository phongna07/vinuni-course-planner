import assert from "node:assert/strict";
import test from "node:test";

import type { Course } from "@/types/course";

import {
  getCourseSearchText,
  matchesSearchTerms,
  normalizeSearchText,
  tokenizeSearchQuery,
} from "./course-search";

const course: Course = {
  Course: "MATH1010",
  "Course Title": "Calculus I",
  Section: "MATHSPR2701",
  Dates: "2/9/2027 to 6/5/2027",
  Credits: "3.00",
  Instructor: "Nguyễn Văn Đức",
  "Delivery Method": "Classroom",
  Schedule: [
    { day: "Monday", time: "9:00AM to 10:15AM" },
    { day: "Wednesday", time: "9:00AM to 10:15AM" },
  ],
};

function search(query: string, text = getCourseSearchText(course)): boolean {
  return matchesSearchTerms(text, tokenizeSearchQuery(query));
}

test("course search matches terms in any order across fields", () => {
  assert.equal(search("calculus monday"), true);
  assert.equal(search("Monday MATH1010"), true);
  assert.equal(search("nguyen 9:00am"), true);
});

test("course search requires every term to match", () => {
  assert.equal(search("calculus friday"), false);
});

test("course search ignores case, extra spaces and Vietnamese diacritics", () => {
  assert.equal(search("  NGUYEN   van  duc "), true);
  assert.equal(search("Nguyễn Đức"), true);
  assert.equal(normalizeSearchText("Đặng Thị Ánh"), "dang thi anh");
});

test("course search matches localized day labels when provided", () => {
  const text = getCourseSearchText(course, {
    dayLabels: (day) => (day === "Monday" ? ["Thứ Hai", "T2"] : []),
  });

  assert.equal(search("thu hai calculus", text), true);
  assert.equal(search("t2 math", text), true);
});

test("course search matches the unassigned label for sections without an instructor", () => {
  const text = getCourseSearchText(
    { ...course, Instructor: "" },
    { unassignedLabel: "Chưa phân công" },
  );

  assert.equal(search("chua phan cong", text), true);
});

test("an empty query has no terms and matches everything", () => {
  assert.deepEqual(tokenizeSearchQuery("   "), []);
  assert.equal(search(""), true);
});
