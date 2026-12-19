import assert from "node:assert/strict";
import test from "node:test";

import { Course, DayOfWeek } from "@/types/course";
import {
  autoFitSchedule,
  getAutoFitCourseKey,
  getAutoFitCourseKeys,
} from "./auto-fit-algorithm";
import { coursesConflict } from "./schedule-utils";

interface CourseOptions {
  code: string;
  title?: string;
  section?: string;
  day?: DayOfWeek;
  time?: string;
  credits?: string;
  dates?: string;
  schedule?: Course["Schedule"];
}

function createCourse({
  code,
  title = code,
  section = `${code}-01`,
  day = "Monday",
  time = "9:00AM to 10:00AM",
  credits = "3.00",
  dates = "9/1/2026 to 12/1/2026",
  schedule,
}: CourseOptions): Course {
  return {
    Course: code,
    "Course Title": title,
    Section: section,
    Dates: dates,
    Credits: credits,
    Instructor: "Test Instructor",
    "Delivery Method": "Classroom",
    Schedule: schedule ?? [{ day, time }],
  };
}

function solve(
  courses: Course[],
  mandatory: Course[],
  optional: Course[],
  overrides: Partial<Parameters<typeof autoFitSchedule>[0]> = {},
) {
  return autoFitSchedule({
    allCourses: courses,
    mandatoryCourseKeys: mandatory.map(getAutoFitCourseKey),
    optionalCourseKeys: optional.map(getAutoFitCourseKey),
    maxCredits: 18,
    numCombinations: 10,
    ...overrides,
  });
}

test("groups identical titles with different course codes independently", () => {
  const undergraduate = createCourse({
    code: "COMP3040",
    title: "Computer Vision",
    day: "Monday",
  });
  const graduate = createCourse({
    code: "COMP5030",
    title: "Computer Vision",
    day: "Tuesday",
  });

  const result = solve(
    [undergraduate, graduate],
    [undergraduate, graduate],
    [],
  );

  assert.equal(result.status, "optimal");
  assert.deepEqual(
    result.combinations[0].courses.map((course) => course.Course).sort(),
    ["COMP3040", "COMP5030"],
  );
});

test("chooses exactly one section for each mandatory identity", () => {
  const first = createCourse({ code: "MATH1000", section: "MATH-A" });
  const second = createCourse({
    code: "MATH1000",
    section: "MATH-B",
    day: "Tuesday",
  });

  const result = solve([first, second], [first], []);

  assert.ok(result.combinations.length > 0);
  assert.ok(result.combinations.every((combination) => combination.courses.length === 1));
});

test("allows overlapping weekly meetings when date ranges never overlap", () => {
  const first = createCourse({
    code: "FIRST",
    dates: "1/1/2026 to 2/1/2026",
  });
  const second = createCourse({
    code: "SECOND",
    dates: "10/1/2026 to 11/1/2026",
  });

  assert.equal(coursesConflict(first, second), false);
  const result = solve([first, second], [first, second], []);
  assert.equal(result.status, "optimal");
  assert.equal(result.combinations[0].courses.length, 2);
});

test("keeps weekly conflicts when date ranges overlap or cannot be parsed", () => {
  const first = createCourse({
    code: "FIRST",
    dates: "9/1/2026 to 10/15/2026",
  });
  const overlapping = createCourse({
    code: "SECOND",
    dates: "10/1/2026 to 12/1/2026",
  });
  const unknown = createCourse({ code: "THIRD", dates: "TBA" });

  assert.equal(coursesConflict(first, overlapping), true);
  assert.equal(coursesConflict(first, unknown), true);
});

test("ignores shared dates that never fall on the overlapping weekday", () => {
  // 1/16/2027 is a Saturday; the second section runs Sunday to Friday only.
  const saturdayEvent = createCourse({
    code: "EVENT",
    day: "Saturday",
    dates: "1/16/2027 to 1/16/2027",
  });
  const weekdayOnly = createCourse({
    code: "WEEK",
    day: "Saturday",
    dates: "1/17/2027 to 1/22/2027",
  });
  const sameSaturday = createCourse({
    code: "SAME",
    day: "Saturday",
    dates: "1/10/2027 to 1/20/2027",
  });

  assert.equal(coursesConflict(saturdayEvent, weekdayOnly), false);
  assert.equal(coursesConflict(saturdayEvent, sameSaturday), true);
});

test("allows adjacent weekly time ranges", () => {
  const first = createCourse({ code: "FIRST", time: "9:00AM to 10:00AM" });
  const second = createCourse({
    code: "SECOND",
    time: "10:00AM to 11:00AM",
  });

  const result = solve([first, second], [first, second], []);
  assert.equal(result.status, "optimal");
  assert.equal(result.combinations[0].courses.length, 2);
});

test("explores mandatory section choices to maximize optional courses", () => {
  const mandatoryBlocked = createCourse({
    code: "MAND",
    section: "MAND-A",
    day: "Monday",
  });
  const mandatoryOpen = createCourse({
    code: "MAND",
    section: "MAND-B",
    day: "Friday",
  });
  const optionalOne = createCourse({ code: "OPT1", day: "Monday" });
  const optionalTwo = createCourse({ code: "OPT2", day: "Tuesday" });

  const result = solve(
    [mandatoryBlocked, mandatoryOpen, optionalOne, optionalTwo],
    [mandatoryBlocked],
    [optionalOne, optionalTwo],
  );

  assert.equal(result.bestOptionalCount, 2);
  assert.ok(
    result.combinations.every((combination) =>
      combination.courses.some((course) => course.Section === "MAND-B"),
    ),
  );
});

test("avoids the greedy trap where one optional blocks two compatible options", () => {
  const blocking = createCourse({
    code: "BLOCK",
    time: "9:00AM to 11:00AM",
  });
  const early = createCourse({ code: "EARLY", time: "9:00AM to 10:00AM" });
  const late = createCourse({ code: "LATE", time: "10:00AM to 11:00AM" });

  const result = solve(
    [blocking, early, late],
    [],
    [blocking, early, late],
  );

  assert.equal(result.bestOptionalCount, 2);
  assert.deepEqual(
    result.combinations[0].courses.map((course) => course.Course).sort(),
    ["EARLY", "LATE"],
  );
});

test("maximizes optional count rather than credits", () => {
  const highCredit = createCourse({
    code: "HIGH",
    credits: "6.00",
    day: "Monday",
  });
  const lowOne = createCourse({ code: "LOW1", day: "Tuesday" });
  const lowTwo = createCourse({ code: "LOW2", day: "Wednesday" });

  const result = solve(
    [highCredit, lowOne, lowTwo],
    [],
    [highCredit, lowOne, lowTwo],
    { maxCredits: 6 },
  );

  assert.equal(result.bestOptionalCount, 2);
  assert.deepEqual(
    result.combinations[0].courses.map((course) => course.Course).sort(),
    ["LOW1", "LOW2"],
  );
});

test("enforces the credit cap and schedules zero-credit sections", () => {
  const required = createCourse({ code: "REQ", credits: "4.00" });
  const tooMuch = createCourse({
    code: "TOO",
    credits: "3.00",
    day: "Tuesday",
  });
  const zero = createCourse({
    code: "ZERO",
    credits: "0.00",
    day: "Wednesday",
  });

  const result = solve(
    [required, tooMuch, zero],
    [required],
    [tooMuch, zero],
    { maxCredits: 6 },
  );
  assert.equal(result.bestOptionalCount, 1);
  assert.deepEqual(
    result.combinations[0].courses.map((course) => course.Course),
    ["REQ", "ZERO"],
  );

  const zeroMandatory = solve([zero], [zero], []);
  assert.equal(zeroMandatory.status, "optimal");
  assert.deepEqual(
    zeroMandatory.combinations[0].courses.map((course) => course.Course),
    ["ZERO"],
  );
  assert.deepEqual(getAutoFitCourseKeys([zero]), [getAutoFitCourseKey(zero)]);
});

test("excludes sections with invalid or negative credits", () => {
  const negative = createCourse({ code: "NEG", credits: "-1.00" });
  const invalid = createCourse({ code: "BAD", credits: "TBA" });

  assert.deepEqual(getAutoFitCourseKeys([negative, invalid]), []);
  assert.equal(solve([negative], [negative], []).status, "infeasible");
});

test("forward checking rejects assignments that empty a mandatory domain", () => {
  const firstOpen = createCourse({ code: "FIRST", section: "FIRST-A" });
  const firstBlocked = createCourse({
    code: "FIRST",
    section: "FIRST-B",
    day: "Tuesday",
  });
  const second = createCourse({ code: "SECOND", day: "Tuesday" });

  const result = solve(
    [firstOpen, firstBlocked, second],
    [firstOpen, second],
    [],
  );
  assert.equal(result.status, "optimal");
  assert.ok(
    result.combinations.every((combination) =>
      combination.courses.some((course) => course.Section === "FIRST-A"),
    ),
  );
});

test("returns infeasible only after exhaustive failure", () => {
  const first = createCourse({ code: "FIRST" });
  const second = createCourse({ code: "SECOND" });

  const exhaustive = solve([first, second], [first, second], []);
  assert.equal(exhaustive.status, "infeasible");

  const interrupted = solve([first], [first], [], {
    maxSearchNodes: 1,
  });
  assert.equal(interrupted.status, "limit-reached");
  assert.equal(interrupted.bestOptionalCount, null);
});

test("returns applicable best-so-far schedules when the node cap is reached", () => {
  const firstA = createCourse({ code: "FIRST", section: "FIRST-A" });
  const firstB = createCourse({
    code: "FIRST",
    section: "FIRST-B",
    day: "Tuesday",
  });
  const second = createCourse({ code: "SECOND", day: "Wednesday" });

  let limited = solve(
    [firstA, firstB, second],
    [],
    [firstA, second],
    { maxSearchNodes: 1 },
  );
  for (let cap = 2; cap < 20 && limited.combinations.length === 0; cap++) {
    limited = solve(
      [firstA, firstB, second],
      [],
      [firstA, second],
      { maxSearchNodes: cap },
    );
  }

  assert.equal(limited.status, "limit-reached");
  assert.ok(limited.combinations.length > 0);
  assert.ok(
    limited.combinations.every((combination) =>
      combination.courses.every(
        (course, index) =>
          !combination.courses
            .slice(index + 1)
            .some((other) => coursesConflict(course, other)),
      ),
    ),
  );
});

test("returns only unique optimal combinations and respects the result count", () => {
  const firstA = createCourse({ code: "FIRST", section: "FIRST-A" });
  const firstB = createCourse({
    code: "FIRST",
    section: "FIRST-B",
    day: "Tuesday",
  });
  const secondA = createCourse({
    code: "SECOND",
    section: "SECOND-A",
    day: "Wednesday",
  });
  const secondB = createCourse({
    code: "SECOND",
    section: "SECOND-B",
    day: "Thursday",
  });

  const result = solve(
    [firstA, firstB, secondA, secondB],
    [],
    [firstA, secondA],
    { numCombinations: 3 },
  );

  assert.equal(result.status, "optimal");
  assert.equal(result.bestOptionalCount, 2);
  assert.equal(result.combinations.length, 3);
  assert.ok(result.combinations.every((combination) => combination.courses.length === 2));
  assert.equal(
    new Set(
      result.combinations.map((combination) =>
        combination.courses.map((course) => course.Section).sort().join("|"),
      ),
    ).size,
    3,
  );
});

test("produces identical ordered output across repeated runs", () => {
  const courses = [
    createCourse({ code: "FIRST", section: "FIRST-A" }),
    createCourse({ code: "FIRST", section: "FIRST-B", day: "Tuesday" }),
    createCourse({ code: "SECOND", day: "Wednesday" }),
  ];
  const input = {
    allCourses: courses,
    mandatoryCourseKeys: [],
    optionalCourseKeys: [
      getAutoFitCourseKey(courses[0]),
      getAutoFitCourseKey(courses[2]),
    ],
    maxCredits: 18,
    numCombinations: 5,
  };

  assert.deepEqual(autoFitSchedule(input), autoFitSchedule(input));
});

test("handles mandatory-only and optional-only requests", () => {
  const mandatory = createCourse({ code: "MAND" });
  const optional = createCourse({ code: "OPT", day: "Tuesday" });

  assert.equal(solve([mandatory], [mandatory], []).bestOptionalCount, 0);
  assert.equal(solve([optional], [], [optional]).bestOptionalCount, 1);
});

test("reports when no optional course fits without returning an empty schedule", () => {
  const optional = createCourse({ code: "OPT", credits: "3.00" });
  const result = solve([optional], [], [optional], { maxCredits: 1 });

  assert.equal(result.status, "optimal");
  assert.equal(result.bestOptionalCount, 0);
  assert.deepEqual(result.combinations, []);
  assert.deepEqual(result.message, { code: "no-optional-fit" });
});

test("normalizes duplicate keys, list overlap, result count, and invalid credits", () => {
  const course = createCourse({ code: "COURSE" });
  const key = getAutoFitCourseKey(course);
  const result = autoFitSchedule({
    allCourses: [course],
    mandatoryCourseKeys: [key, key],
    optionalCourseKeys: [key, key],
    maxCredits: 3,
    numCombinations: 500,
  });

  assert.equal(result.status, "optimal");
  assert.equal(result.bestOptionalCount, 0);
  assert.equal(result.combinations[0].courses.length, 1);

  const invalid = autoFitSchedule({
    allCourses: [course],
    mandatoryCourseKeys: [key],
    optionalCourseKeys: [],
    maxCredits: Number.NaN,
  });
  assert.equal(invalid.status, "infeasible");
});

test("collapses sections with identical meetings into one choice with alternatives", () => {
  const sectionA = createCourse({ code: "SAME", section: "SAME-A" });
  const sectionB = createCourse({ code: "SAME", section: "SAME-B" });
  const sectionC = createCourse({
    code: "SAME",
    section: "SAME-C",
    day: "Tuesday",
  });

  const result = solve([sectionC, sectionB, sectionA], [sectionA], []);

  assert.equal(result.combinations.length, 2);
  const monday = result.combinations.find(
    (combination) => combination.courses[0].Section === "SAME-A",
  );
  assert.ok(monday);
  assert.deepEqual(monday.alternatives, { "SAME-A": ["SAME-B"] });
  assert.ok(
    result.combinations.every(
      (combination) => combination.courses[0].Section !== "SAME-B",
    ),
  );
});

test("ranks schedules with fewer campus days and gaps first", () => {
  const anchor = createCourse({
    code: "ANCHOR",
    day: "Monday",
    time: "9:00AM to 10:00AM",
  });
  const spread = createCourse({
    code: "SECOND",
    section: "SECOND-FRI",
    day: "Friday",
    time: "9:00AM to 10:00AM",
  });
  const gapped = createCourse({
    code: "SECOND",
    section: "SECOND-GAP",
    day: "Monday",
    time: "3:00PM to 4:00PM",
  });
  const compact = createCourse({
    code: "SECOND",
    section: "SECOND-NEXT",
    day: "Monday",
    time: "10:00AM to 11:00AM",
  });

  const result = solve(
    [anchor, spread, gapped, compact],
    [anchor, spread],
    [],
  );

  assert.deepEqual(
    result.combinations.map(
      (combination) =>
        combination.courses.find((course) => course.Course === "SECOND")!
          .Section,
    ),
    ["SECOND-NEXT", "SECOND-FRI", "SECOND-GAP"],
  );
  assert.deepEqual(result.combinations[0].metrics, {
    credits: 6,
    campusDays: 1,
    weekendDays: 0,
    gapMinutes: 0,
    earlyMinutes: 0,
    lateMinutes: 0,
  });
  assert.equal(result.combinations[1].metrics.campusDays, 2);
  assert.equal(result.combinations[2].metrics.gapMinutes, 300);
});

test("applies the selected schedule preference", () => {
  const anchor = createCourse({
    code: "ANCHOR",
    day: "Monday",
    time: "9:00AM to 10:00AM",
  });
  const sameDayLate = createCourse({
    code: "SECOND",
    section: "SECOND-LATE",
    day: "Monday",
    time: "4:00PM to 5:00PM",
  });
  const earlyOtherDay = createCourse({
    code: "SECOND",
    section: "SECOND-EARLY",
    day: "Tuesday",
    time: "7:00AM to 8:00AM",
  });
  const otherDay = createCourse({
    code: "SECOND",
    section: "SECOND-TUE",
    day: "Tuesday",
    time: "9:00AM to 10:00AM",
  });
  const courses = [anchor, sameDayLate, earlyOtherDay, otherDay];
  const firstSection = (preference: "compact" | "days-off" | "late-start") =>
    solve(courses, [anchor, otherDay], [], {
      preference,
    }).combinations[0].courses.find((course) => course.Course === "SECOND")!
      .Section;

  assert.equal(firstSection("compact"), "SECOND-TUE");
  assert.equal(firstSection("days-off"), "SECOND-LATE");
  assert.equal(firstSection("late-start"), "SECOND-TUE");
});

test("prefers more credits among schedules with the same optional count", () => {
  const small = createCourse({ code: "SMALL", credits: "2.00" });
  const large = createCourse({ code: "LARGE", credits: "4.00" });

  const result = solve([small, large], [], [small, large]);

  assert.equal(result.bestOptionalCount, 1);
  assert.deepEqual(
    result.combinations.map((combination) => combination.courses[0].Course),
    ["LARGE", "SMALL"],
  );
});

test("prefers results that differ in at least two course choices", () => {
  const times: Record<string, string> = {
    FIRST: "9:00AM to 10:00AM",
    SECOND: "10:00AM to 11:00AM",
    THIRD: "11:00AM to 12:00PM",
  };
  const courses = Object.entries(times).flatMap(([code, time]) => [
    createCourse({ code, section: `${code}-A`, time }),
    createCourse({ code, section: `${code}-B`, day: "Tuesday", time }),
  ]);
  const mandatory = courses.filter((course) => course.Section.endsWith("-A"));

  const result = solve(courses, mandatory, [], { numCombinations: 2 });

  assert.equal(result.combinations.length, 2);
  const [first, second] = result.combinations.map((combination) =>
    combination.courses.map((course) => course.Section),
  );
  const differing = first.filter((section) => !second.includes(section));
  assert.ok(differing.length >= 2, `only ${differing.length} course differs`);
});

test("ranks all optimal schedules, not only the first ones found", () => {
  const courses: Course[] = [];
  const days: DayOfWeek[] = ["Monday", "Tuesday", "Wednesday", "Thursday"];
  for (const code of ["A", "B", "C"]) {
    days.forEach((day, index) =>
      courses.push(
        createCourse({
          code,
          section: `${code}-${index}`,
          day,
          time:
            code === "A"
              ? "9:00AM to 10:00AM"
              : code === "B"
                ? "10:00AM to 11:00AM"
                : "11:00AM to 12:00PM",
        }),
      ),
    );
  }
  const mandatory = ["A", "B", "C"].map(
    (code) => courses.find((course) => course.Course === code)!,
  );

  const result = solve(courses, mandatory, [], { numCombinations: 1 });

  assert.equal(result.combinations[0].metrics.campusDays, 1);
  assert.equal(result.combinations[0].metrics.gapMinutes, 0);
});

test("stops ranking at the node budget and still returns valid schedules", () => {
  const first = createCourse({ code: "FIRST", section: "FIRST-A" });
  const second = createCourse({
    code: "SECOND",
    section: "SECOND-A",
    day: "Tuesday",
  });

  const result = solve([first, second], [first], [second], {
    maxRankingNodes: 0,
  });

  assert.equal(result.status, "optimal");
  assert.equal(result.bestOptionalCount, 1);
  assert.equal(result.combinations.length, 1);
  assert.equal(result.combinations[0].courses.length, 2);
});

test("scores sections that span several meetings on the same day", () => {
  const split = createCourse({
    code: "SPLIT",
    schedule: [
      { day: "Monday", time: "8:00AM to 9:00AM" },
      { day: "Monday", time: "5:00PM to 6:00PM" },
    ],
  });

  const result = solve([split], [split], []);

  assert.deepEqual(result.combinations[0].metrics, {
    credits: 3,
    campusDays: 1,
    weekendDays: 0,
    gapMinutes: 480,
    earlyMinutes: 60,
    lateMinutes: 60,
  });
});
