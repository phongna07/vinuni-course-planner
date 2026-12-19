import type { Course } from "@/types/course";

/** Separator used between the title, course code, and section of a line. */
const FIELD_SEPARATOR = " - ";
const FIELD_SEPARATOR_PATTERN = /\s+-\s+/;

/** Largest course-list file accepted for import (bytes). */
export const MAX_COURSE_LIST_FILE_BYTES = 100 * 1024;

export const COURSE_LIST_FILE_NAME = "vinuni-courses.txt";

export type CourseListLineErrorReason =
  | "invalidFormat"
  | "sectionNotFound"
  | "courseMismatch"
  | "titleMismatch"
  | "alreadySelected"
  | "duplicateLine"
  | "courseAlreadySelected";

export interface CourseListLineError {
  /** 1-based line number in the imported text. */
  line: number;
  /** Trimmed text of the offending line. */
  content: string;
  reason: CourseListLineErrorReason;
  course?: string;
  section?: string;
  /** Catalog course code that actually owns the section (courseMismatch). */
  actualCourse?: string;
}

export interface CourseListParseResult {
  /** Catalog courses that can be added to the selection, in file order. */
  courses: Course[];
  errors: CourseListLineError[];
  /** Number of non-blank lines that were processed. */
  totalLines: number;
}

export type CourseListFileErrorReason =
  | "invalidFileType"
  | "fileTooLarge"
  | "notText"
  | "emptyFile";

/** Formats a course as a single line of the exported course list. */
export function formatCourseLine(
  course: Pick<Course, "Course Title" | "Course" | "Section">,
): string {
  return [course["Course Title"], course.Course, course.Section].join(
    FIELD_SEPARATOR,
  );
}

export function formatCourseList(
  courses: Pick<Course, "Course Title" | "Course" | "Section">[],
): string {
  return courses.map(formatCourseLine).join("\n");
}

function normalizeTitle(title: string): string {
  return title.trim().replace(/\s+/g, " ").toLocaleLowerCase("en-US");
}

function normalizeCode(code: string): string {
  return code.trim().toUpperCase();
}

/**
 * Validates a file before its text is read. Returns a reason code when the
 * file cannot be imported.
 */
export function validateCourseListFile(file: {
  name: string;
  type: string;
  size: number;
}): CourseListFileErrorReason | null {
  const hasTxtExtension = file.name.toLowerCase().endsWith(".txt");
  const isPlainText = file.type === "" || file.type === "text/plain";

  if (!hasTxtExtension || !isPlainText) return "invalidFileType";
  if (file.size > MAX_COURSE_LIST_FILE_BYTES) return "fileTooLarge";
  return null;
}

/** Validates decoded file text that applies to the whole file. */
export function validateCourseListText(
  text: string,
): CourseListFileErrorReason | null {
  // NUL bytes or U+FFFD replacement characters mean the file is not UTF-8 text.
  if (text.includes("\u0000") || text.includes("\uFFFD")) return "notText";
  if (text.replace(/^\uFEFF/, "").trim() === "") return "emptyFile";
  return null;
}

/**
 * Parses a course list (one `Course Title - Course Code - Section` per line)
 * against the course catalog. Invalid lines are reported and skipped; valid
 * lines resolve to catalog records so imported data always matches the source.
 */
export function parseCourseList(
  text: string,
  catalog: Course[],
  selectedCourses: Pick<Course, "Course" | "Section">[] = [],
): CourseListParseResult {
  const catalogBySection = new Map<string, Course>();
  for (const course of catalog) {
    catalogBySection.set(normalizeCode(course.Section), course);
  }

  const selectedSections = new Set(
    selectedCourses.map((course) => normalizeCode(course.Section)),
  );
  const selectedCourseCodes = new Set(
    selectedCourses.map((course) => normalizeCode(course.Course)),
  );
  const importedSections = new Set<string>();
  const importedCourseCodes = new Set<string>();

  const courses: Course[] = [];
  const errors: CourseListLineError[] = [];
  let totalLines = 0;

  const lines = text.replace(/^\uFEFF/, "").split(/\r\n|\r|\n/);

  lines.forEach((rawLine, index) => {
    const content = rawLine.trim();
    if (content === "") return;

    totalLines += 1;
    const line = index + 1;
    const parts = content.split(FIELD_SEPARATOR_PATTERN);

    if (parts.length < 3 || parts.some((part) => part.trim() === "")) {
      errors.push({ line, content, reason: "invalidFormat" });
      return;
    }

    const section = normalizeCode(parts[parts.length - 1]);
    const course = normalizeCode(parts[parts.length - 2]);
    const title = parts.slice(0, -2).join(FIELD_SEPARATOR);
    const base = { line, content, course, section };

    const catalogCourse = catalogBySection.get(section);
    if (!catalogCourse) {
      errors.push({ ...base, reason: "sectionNotFound" });
      return;
    }

    const catalogCode = normalizeCode(catalogCourse.Course);
    if (catalogCode !== course) {
      errors.push({
        ...base,
        reason: "courseMismatch",
        actualCourse: catalogCourse.Course,
      });
      return;
    }

    if (normalizeTitle(catalogCourse["Course Title"]) !== normalizeTitle(title)) {
      errors.push({ ...base, reason: "titleMismatch" });
      return;
    }

    if (selectedSections.has(section)) {
      errors.push({ ...base, reason: "alreadySelected" });
      return;
    }

    if (importedSections.has(section)) {
      errors.push({ ...base, reason: "duplicateLine" });
      return;
    }

    if (selectedCourseCodes.has(course) || importedCourseCodes.has(course)) {
      errors.push({ ...base, reason: "courseAlreadySelected" });
      return;
    }

    importedSections.add(section);
    importedCourseCodes.add(course);
    courses.push(catalogCourse);
  });

  return { courses, errors, totalLines };
}

/** Triggers a browser download of plain text content. */
export function downloadTextFile(
  content: string,
  filename = COURSE_LIST_FILE_NAME,
): void {
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);

  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  URL.revokeObjectURL(url);
}
