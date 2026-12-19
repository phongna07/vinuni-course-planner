import {
  Course,
  DAYS_OF_WEEK,
  DayOfWeek,
  ParsedTimeSlot,
  SelectedCourse,
} from "@/types/course";
import { APP_CONFIG } from "@/config";

const {
  startHour: CALENDAR_START_HOUR,
  endHour: CALENDAR_END_HOUR,
} = APP_CONFIG.calendar;

const WEEKDAY_COUNT = 5;

const COURSE_COLOR_CLASSES = [
  "bg-blue-500",
  "bg-purple-500",
  "bg-pink-500",
  "bg-indigo-500",
  "bg-cyan-500",
  "bg-teal-500",
  "bg-amber-500",
  "bg-orange-500",
  "bg-lime-500",
  "bg-emerald-500",
  "bg-rose-500",
  "bg-violet-500",
  "bg-fuchsia-500",
  "bg-sky-500",
  "bg-green-500",
  "bg-yellow-500",
  "bg-blue-600",
  "bg-purple-600",
  "bg-teal-600",
  "bg-orange-600",
  "bg-emerald-600",
  "bg-indigo-600",
  "bg-pink-600",
  "bg-cyan-600",
] as const;

export interface CalendarTimeRange {
  startHour: number;
  endHour: number;
}

export interface CalendarBlockPosition {
  top: number;
  height: number;
}

/**
 * Get the days that should be displayed in the weekly calendar.
 * Weekend columns are shown together when any selected course meets on a weekend.
 */
export function getVisibleCalendarDays(courses: Course[]): DayOfWeek[] {
  const hasWeekendCourse = courses.some((course) =>
    course.Schedule.some(
      ({ day }) => day === "Saturday" || day === "Sunday"
    )
  );

  return hasWeekendCourse
    ? [...DAYS_OF_WEEK]
    : DAYS_OF_WEEK.slice(0, WEEKDAY_COUNT);
}

/**
 * Parse time string to extract hours and minutes
 * Handles formats like "9:00AM- 12:00PM", "9:00AM to 10:15AM", "1:30PM - 3:00PM"
 */
export function parseTimeString(timeStr: string): {
  startHour: number;
  startMinute: number;
  endHour: number;
  endMinute: number;
} | null {
  // Normalize separators: replace "to", "-", "–" with a standard separator
  const normalizedTime = timeStr
    .replace(/\s*to\s*/gi, " - ")
    .replace(/\s*-\s*/g, " - ")
    .replace(/\s*–\s*/g, " - ");

  // Match pattern: "HH:MMAM/PM - HH:MMAM/PM"
  const timeRegex =
    /(\d{1,2}):(\d{2})\s*(AM|PM)\s*-\s*(\d{1,2}):(\d{2})\s*(AM|PM)/i;
  const match = normalizedTime.match(timeRegex);

  if (!match) {
    return null;
  }

  const [
    ,
    startHourStr,
    startMinStr,
    startPeriod,
    endHourStr,
    endMinStr,
    endPeriod,
  ] = match;

  let startHour = parseInt(startHourStr, 10);
  const startMinute = parseInt(startMinStr, 10);
  let endHour = parseInt(endHourStr, 10);
  const endMinute = parseInt(endMinStr, 10);

  // Convert to 24-hour format
  if (startPeriod.toUpperCase() === "PM" && startHour !== 12) {
    startHour += 12;
  } else if (startPeriod.toUpperCase() === "AM" && startHour === 12) {
    startHour = 0;
  }

  if (endPeriod.toUpperCase() === "PM" && endHour !== 12) {
    endHour += 12;
  } else if (endPeriod.toUpperCase() === "AM" && endHour === 12) {
    endHour = 0;
  }

  return { startHour, startMinute, endHour, endMinute };
}

/**
 * Parse a course schedule into time slots
 */
export function parseSchedule(course: Course): ParsedTimeSlot[] {
  const slots: ParsedTimeSlot[] = [];

  for (const schedule of course.Schedule) {
    const parsed = parseTimeString(schedule.time);
    if (parsed) {
      slots.push({
        day: schedule.day,
        ...parsed,
      });
    }
  }

  return slots;
}

/**
 * Generate a consistent Tailwind background color for a course code.
 */
export function getCourseColor(courseCode: string): string {
  let hash = 0;
  for (let index = 0; index < courseCode.length; index++) {
    hash = courseCode.charCodeAt(index) + ((hash << 5) - hash);
  }

  return COURSE_COLOR_CLASSES[Math.abs(hash) % COURSE_COLOR_CLASSES.length];
}

/**
 * Determine the displayed calendar range, expanding the configured bounds when
 * a course begins earlier or ends later.
 */
export function getCalendarTimeRange(courses: Course[]): CalendarTimeRange {
  const slots = courses.flatMap(parseSchedule);

  if (slots.length === 0) {
    return {
      startHour: CALENDAR_START_HOUR,
      endHour: CALENDAR_END_HOUR,
    };
  }

  const earliestStartHour = Math.min(...slots.map((slot) => slot.startHour));
  const latestEndHour = Math.max(
    ...slots.map((slot) =>
      slot.endMinute > 0 ? slot.endHour + 1 : slot.endHour
    )
  );

  return {
    startHour: Math.min(CALENDAR_START_HOUR, earliestStartHour),
    endHour: Math.max(CALENDAR_END_HOUR, latestEndHour),
  };
}

/**
 * Calculate a slot's percentage-based position inside a calendar range.
 */
export function getCalendarBlockPosition(
  slot: ParsedTimeSlot,
  range: CalendarTimeRange
): CalendarBlockPosition {
  const totalMinutes = (range.endHour - range.startHour) * 60;
  if (totalMinutes <= 0) {
    return { top: 0, height: 0 };
  }

  const startOffset =
    (slot.startHour - range.startHour) * 60 + slot.startMinute;
  const endOffset = (slot.endHour - range.startHour) * 60 + slot.endMinute;

  return {
    top: (startOffset / totalMinutes) * 100,
    height: ((endOffset - startOffset) / totalMinutes) * 100,
  };
}

/**
 * Check if two time ranges overlap
 */
function timeRangesOverlap(
  start1: number,
  end1: number,
  start2: number,
  end2: number
): boolean {
  // Convert to minutes for comparison
  return start1 < end2 && start2 < end1;
}

/**
 * Convert hours and minutes to total minutes since midnight
 */
function toMinutes(hour: number, minute: number): number {
  return hour * 60 + minute;
}

const DAY_MS = 24 * 60 * 60 * 1000;

// JavaScript `getUTCDay()` index for each canonical weekday name.
const UTC_WEEKDAY_INDEX: Record<string, number> = {
  Sunday: 0,
  Monday: 1,
  Tuesday: 2,
  Wednesday: 3,
  Thursday: 4,
  Friday: 5,
  Saturday: 6,
};

/** Inclusive date range expressed as whole UTC day numbers. */
export interface CourseDateRange {
  start: number;
  end: number;
}

export interface CourseMeeting {
  day: string;
  start: number; // minutes since midnight
  end: number; // minutes since midnight
}

/** Pre-parsed timing data used for fast, repeated conflict checks. */
export interface CourseTimeProfile {
  meetings: CourseMeeting[];
  dateRange: CourseDateRange | null;
}

/**
 * Parse a section date range such as "9/22/2026 to 12/29/2026".
 * Returns null when the value is missing or malformed.
 */
export function parseCourseDateRange(dates: string): CourseDateRange | null {
  const match = dates.match(
    /(\d{1,2})\/(\d{1,2})\/(\d{4})\s*to\s*(\d{1,2})\/(\d{1,2})\/(\d{4})/i,
  );
  if (!match) {
    return null;
  }

  const [startMonth, startDay, startYear, endMonth, endDay, endYear] = match
    .slice(1)
    .map(Number);
  const start = Date.UTC(startYear, startMonth - 1, startDay) / DAY_MS;
  const end = Date.UTC(endYear, endMonth - 1, endDay) / DAY_MS;

  return Number.isFinite(start) && Number.isFinite(end) && start <= end
    ? { start, end }
    : null;
}

export function getCourseTimeProfile(course: Course): CourseTimeProfile {
  return {
    meetings: parseSchedule(course).map((slot) => ({
      day: slot.day,
      start: toMinutes(slot.startHour, slot.startMinute),
      end: toMinutes(slot.endHour, slot.endMinute),
    })),
    dateRange: parseCourseDateRange(course.Dates),
  };
}

/**
 * Whether a weekday occurs on a date both sections are running. Unknown date
 * ranges or weekday names are treated conservatively as overlapping.
 */
function dateRangesShareWeekday(
  first: CourseDateRange | null,
  second: CourseDateRange | null,
  day: string,
): boolean {
  if (!first || !second) {
    return true;
  }

  const start = Math.max(first.start, second.start);
  const end = Math.min(first.end, second.end);
  if (start > end) {
    return false;
  }

  const weekday = UTC_WEEKDAY_INDEX[day];
  if (weekday === undefined || end - start >= 6) {
    return true;
  }

  for (let date = start; date <= end; date++) {
    if (new Date(date * DAY_MS).getUTCDay() === weekday) {
      return true;
    }
  }
  return false;
}

/**
 * Check whether two pre-parsed sections meet at the same time on a date when
 * both are running.
 */
export function timeProfilesConflict(
  first: CourseTimeProfile,
  second: CourseTimeProfile,
): boolean {
  for (const meeting1 of first.meetings) {
    for (const meeting2 of second.meetings) {
      if (
        meeting1.day === meeting2.day &&
        timeRangesOverlap(
          meeting1.start,
          meeting1.end,
          meeting2.start,
          meeting2.end,
        ) &&
        dateRangesShareWeekday(
          first.dateRange,
          second.dateRange,
          meeting1.day,
        )
      ) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Check if two courses have conflicting schedules. Sections whose date ranges
 * never share an occurrence of the overlapping weekday do not conflict.
 */
export function coursesConflict(course1: Course, course2: Course): boolean {
  return timeProfilesConflict(
    getCourseTimeProfile(course1),
    getCourseTimeProfile(course2),
  );
}

/**
 * Get all conflicts for a list of selected courses
 * Returns a map of Section -> array of conflicting Sections
 */
export function getConflicts(courses: Course[]): Map<string, string[]> {
  const conflicts = new Map<string, string[]>();

  // Initialize all courses with empty conflict arrays
  for (const course of courses) {
    conflicts.set(course.Section, []);
  }

  // Parse each section once instead of once per pair.
  const profiles = courses.map(getCourseTimeProfile);

  // Check each pair of courses
  for (let i = 0; i < courses.length; i++) {
    for (let j = i + 1; j < courses.length; j++) {
      if (timeProfilesConflict(profiles[i], profiles[j])) {
        conflicts.get(courses[i].Section)?.push(courses[j].Section);
        conflicts.get(courses[j].Section)?.push(courses[i].Section);
      }
    }
  }

  return conflicts;
}

/**
 * Update selected courses with conflict information
 */
export function updateCoursesWithConflicts(
  courses: Course[]
): SelectedCourse[] {
  const conflicts = getConflicts(courses);

  return courses.map((course) => ({
    ...course,
    id: course.Section,
    hasConflict: (conflicts.get(course.Section)?.length ?? 0) > 0,
    conflictsWith: conflicts.get(course.Section) ?? [],
  }));
}

/**
 * Get calendar position for a time slot
 * Returns the row start and row span for CSS grid
 */
export function getCalendarPosition(slot: ParsedTimeSlot): {
  rowStart: number;
  rowSpan: number;
} {
  // Calculate row start (1-indexed for CSS grid)
  // Each hour is one row, starting from CALENDAR_START_HOUR
  const startRow = slot.startHour - CALENDAR_START_HOUR + 1;

  // Calculate duration in hours (round up to nearest hour for display)
  const startMinutes = toMinutes(slot.startHour, slot.startMinute);
  const endMinutes = toMinutes(slot.endHour, slot.endMinute);
  const durationHours = Math.ceil((endMinutes - startMinutes) / 60);

  return {
    rowStart: Math.max(1, startRow),
    rowSpan: Math.max(1, durationHours),
  };
}

/**
 * Format time for display (e.g., "9:00 AM")
 */
export function formatTime(hour: number, minute: number = 0): string {
  const period = hour >= 12 ? "PM" : "AM";
  const displayHour = hour % 12 || 12;
  const displayMinute = minute.toString().padStart(2, "0");
  return `${displayHour}:${displayMinute} ${period}`;
}

/**
 * Generate time labels for calendar.
 */
export function generateTimeLabels(
  startHour: number = CALENDAR_START_HOUR,
  endHour: number = CALENDAR_END_HOUR
): string[] {
  const labels: string[] = [];
  for (let hour = startHour; hour < endHour; hour++) {
    labels.push(formatTime(hour));
  }
  return labels;
}

/**
 * Calculate total credits from selected courses
 */
export function calculateTotalCredits(courses: Course[]): number {
  return courses.reduce((total, course) => {
    const credits = parseFloat(course.Credits) || 0;
    return total + credits;
  }, 0);
}

/**
 * Filter interface for time-based course filtering
 */
export interface TimeFilterOptions {
  days: Record<string, boolean>;
  timeRange: {
    startHour: number | null;
    endHour: number | null;
  };
  hasActiveFilters: boolean;
}

/**
 * Check if a course matches the day and time filter criteria.
 * Every meeting must fall on an allowed day and fit entirely inside the
 * selected time window.
 */
export function courseMatchesTimeFilter(
  course: Course,
  options: TimeFilterOptions
): boolean {
  return timeProfileMatchesFilter(getCourseTimeProfile(course), options);
}

/**
 * Same as `courseMatchesTimeFilter`, for a section whose schedule has already
 * been parsed. Times are compared in minutes, so a class ending at 12:15 PM
 * does not fit a window that ends at 12 PM.
 */
export function timeProfileMatchesFilter(
  profile: CourseTimeProfile,
  options: TimeFilterOptions
): boolean {
  if (!options.hasActiveFilters) {
    return true;
  }

  const { startHour, endHour } = options.timeRange;
  const hasDayFilter = Object.values(options.days).some(
    (enabled) => enabled === false
  );
  if (!hasDayFilter && startHour === null && endHour === null) {
    // Only non-time filters (such as hiding conflicts) are active.
    return true;
  }

  // A section without readable meeting times cannot be confirmed to fit.
  if (profile.meetings.length === 0) {
    return false;
  }

  const earliestStart = startHour === null ? null : toMinutes(startHour, 0);
  const latestEnd = endHour === null ? null : toMinutes(endHour, 0);

  return profile.meetings.every(
    (meeting) =>
      options.days[meeting.day] !== false &&
      (earliestStart === null || meeting.start >= earliestStart) &&
      (latestEnd === null || meeting.end <= latestEnd)
  );
}
