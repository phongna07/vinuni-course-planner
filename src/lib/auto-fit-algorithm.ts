import { Course, DAYS_OF_WEEK, DayOfWeek } from "@/types/course";
import {
  CourseTimeProfile,
  getCourseTimeProfile,
  parseSchedule,
  timeProfilesConflict,
} from "@/lib/schedule-utils";

export type AutoFitCourseKey = string;

export const AUTO_FIT_PREFERENCES = [
  "balanced",
  "compact",
  "days-off",
  "late-start",
] as const;
export type AutoFitPreference = (typeof AUTO_FIT_PREFERENCES)[number];
export const DEFAULT_AUTO_FIT_PREFERENCE: AutoFitPreference = "balanced";

export const DEFAULT_AUTO_FIT_SEARCH_NODES = 250_000;
export const DEFAULT_AUTO_FIT_RANKING_NODES = 100_000;

const DEFAULT_COMBINATION_COUNT = 5;
const MIN_COMBINATION_COUNT = 1;
const MAX_COMBINATION_COUNT = 50;

/** How many top-ranked schedules are kept before picking diverse results. */
const MIN_RANKING_POOL_SIZE = 100;
const RANKING_POOL_MULTIPLIER = 20;
/** Courses whose section choice must differ between diverse results. */
const MIN_DIVERSITY_DIFFERENCE = 2;

const EARLY_START_MINUTES = 9 * 60;
const LATE_END_MINUTES = 17 * 60;
const WEEKEND_DAYS = new Set(["Saturday", "Sunday"]);

interface PreferenceWeights {
  campusDay: number;
  weekendDay: number;
  gapMinute: number;
  earlyMinute: number;
  lateMinute: number;
}

/** Penalty weights, in minute-equivalents, for each schedule preference. */
const PREFERENCE_WEIGHTS: Record<AutoFitPreference, PreferenceWeights> = {
  balanced: {
    campusDay: 90,
    weekendDay: 180,
    gapMinute: 1,
    earlyMinute: 1,
    lateMinute: 0.5,
  },
  compact: {
    campusDay: 45,
    weekendDay: 180,
    gapMinute: 3,
    earlyMinute: 0.5,
    lateMinute: 0.25,
  },
  "days-off": {
    campusDay: 360,
    weekendDay: 360,
    gapMinute: 0.5,
    earlyMinute: 0.5,
    lateMinute: 0.25,
  },
  "late-start": {
    campusDay: 90,
    weekendDay: 180,
    gapMinute: 1,
    earlyMinute: 4,
    lateMinute: 0.25,
  },
};

export function isAutoFitPreference(
  value: unknown,
): value is AutoFitPreference {
  return (
    typeof value === "string" &&
    (AUTO_FIT_PREFERENCES as readonly string[]).includes(value)
  );
}

export function getAutoFitCourseKey(course: Course): AutoFitCourseKey {
  return `${course["Course Title"]} (${course.Course})`;
}

export function getAutoFitCourseKeys(courses: Course[]): AutoFitCourseKey[] {
  return [
    ...new Set(
      courses
        .filter((course) => getCredits(course) !== null)
        .map(getAutoFitCourseKey),
    ),
  ].sort((left, right) => left.localeCompare(right));
}

export interface AutoFitInput {
  allCourses: Course[];
  mandatoryCourseKeys: AutoFitCourseKey[];
  optionalCourseKeys: AutoFitCourseKey[];
  maxCredits: number;
  numCombinations?: number;
  preference?: AutoFitPreference;
  maxSearchNodes?: number;
  maxRankingNodes?: number;
}

export type AutoFitStatus = "optimal" | "infeasible" | "limit-reached";

export type AutoFitMessage =
  | { code: "invalid-max-credits" }
  | { code: "missing-mandatory"; courses: string[] }
  | { code: "limit-with-results" }
  | { code: "limit-without-results" }
  | { code: "mandatory-infeasible" }
  | { code: "no-optional-fit" };

export interface AutoFitMetrics {
  credits: number;
  campusDays: number;
  weekendDays: number;
  /** Idle minutes between the first and last class of each day, summed. */
  gapMinutes: number;
  /** Minutes of class before 9:00 AM, summed over the earliest class per day. */
  earlyMinutes: number;
  /** Minutes of class after 5:00 PM, summed over the latest class per day. */
  lateMinutes: number;
}

export interface AutoFitCombination {
  /** One representative section per course; applied as-is. */
  courses: Course[];
  /** Other sections with the identical meetings, keyed by the chosen Section. */
  alternatives: Record<string, string[]>;
  metrics: AutoFitMetrics;
}

export interface AutoFitResult {
  combinations: AutoFitCombination[];
  status: AutoFitStatus;
  bestOptionalCount: number | null;
  exploredNodes: number;
  message?: AutoFitMessage;
}

export interface AutoFitWorkerRequest {
  requestId: number;
  input: AutoFitInput;
}

export interface AutoFitWorkerSuccess {
  requestId: number;
  result: AutoFitResult;
}

export interface AutoFitWorkerFailure {
  requestId: number;
  error: string;
}

export type AutoFitWorkerResponse =
  | AutoFitWorkerSuccess
  | AutoFitWorkerFailure;

interface DayMeeting {
  dayIndex: number;
  start: number;
  end: number;
}

/**
 * A set of sections of one course with identical credits, dates and meetings.
 * They are interchangeable for scheduling, so the search treats them as one.
 */
interface TimeOption {
  courseKey: AutoFitCourseKey;
  credits: number;
  courses: Course[];
  profile: CourseTimeProfile;
  meetings: DayMeeting[];
}

interface Variable {
  courseKey: AutoFitCourseKey;
  mandatory: boolean;
  domain: number[];
}

interface RankedSchedule {
  options: number[];
  key: string;
  credits: number;
  penalty: number;
  metrics: AutoFitMetrics;
}

/** Credits in hundredths, or null when the value is missing or negative. */
function getCredits(course: Course): number | null {
  const credits = Number.parseFloat(course.Credits);
  return Number.isFinite(credits) && credits >= 0
    ? Math.round(credits * 100)
    : null;
}

function hasFullyParsableSchedule(course: Course): boolean {
  const parsed = parseSchedule(course);
  return (
    course.Schedule.length > 0 &&
    parsed.length === course.Schedule.length &&
    course.Schedule.every(({ day }) => DAYS_OF_WEEK.includes(day))
  );
}

function uniqueSorted(values: string[]): string[] {
  return [...new Set(values.filter((value) => value.length > 0))].sort(
    (left, right) => left.localeCompare(right),
  );
}

function clampInteger(
  value: number | undefined,
  fallback: number,
  minimum: number,
  maximum: number,
): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }

  return Math.min(maximum, Math.max(minimum, Math.trunc(value!)));
}

function hasBit(bits: Uint32Array, index: number): boolean {
  return (bits[index >>> 5] & (1 << (index & 31))) !== 0;
}

function setBit(bits: Uint32Array, index: number): void {
  bits[index >>> 5] |= 1 << (index & 31);
}

function compareRanked(left: RankedSchedule, right: RankedSchedule): number {
  return (
    right.credits - left.credits ||
    left.penalty - right.penalty ||
    left.key.localeCompare(right.key)
  );
}

/**
 * Group a course's sections into time options. Sections are interchangeable
 * when credits, dates and every meeting are identical.
 */
function buildTimeOptions(
  courseKey: AutoFitCourseKey,
  courses: Course[],
): TimeOption[] {
  const groups = new Map<string, TimeOption>();
  for (const course of [...courses].sort((left, right) =>
    left.Section.localeCompare(right.Section),
  )) {
    const profile = getCourseTimeProfile(course);
    const meetings = profile.meetings
      .map((meeting) => ({
        dayIndex: DAYS_OF_WEEK.indexOf(meeting.day as DayOfWeek),
        start: meeting.start,
        end: meeting.end,
      }))
      .sort(
        (left, right) =>
          left.dayIndex - right.dayIndex ||
          left.start - right.start ||
          left.end - right.end,
      );
    const credits = getCredits(course)!;
    const signature = JSON.stringify([
      credits,
      profile.dateRange,
      meetings.map(({ dayIndex, start, end }) => [dayIndex, start, end]),
    ]);
    const existing = groups.get(signature);
    if (existing) {
      existing.courses.push(course);
    } else {
      groups.set(signature, {
        courseKey,
        credits,
        courses: [course],
        profile,
        meetings,
      });
    }
  }

  return [...groups.values()];
}

/**
 * Generate deterministic, conflict-free schedules.
 *
 * 1. Mandatory courses are hard constraints, and the primary objective is the
 *    number of optional courses included. A branch-and-bound search proves the
 *    best achievable count.
 * 2. Every schedule reaching that count is then ranked by total credits
 *    (higher first) and by a schedule-quality penalty for the chosen
 *    preference. Results are picked so they differ meaningfully.
 */
export function autoFitSchedule(input: AutoFitInput): AutoFitResult {
  if (!Number.isFinite(input.maxCredits) || input.maxCredits <= 0) {
    return {
      combinations: [],
      status: "infeasible",
      bestOptionalCount: null,
      exploredNodes: 0,
      message: { code: "invalid-max-credits" },
    };
  }

  const maxCredits = Math.round(input.maxCredits * 100);
  const numCombinations = clampInteger(
    input.numCombinations,
    DEFAULT_COMBINATION_COUNT,
    MIN_COMBINATION_COUNT,
    MAX_COMBINATION_COUNT,
  );
  const maxSearchNodes = clampInteger(
    input.maxSearchNodes,
    DEFAULT_AUTO_FIT_SEARCH_NODES,
    1,
    Number.MAX_SAFE_INTEGER,
  );
  const maxRankingNodes = clampInteger(
    input.maxRankingNodes,
    DEFAULT_AUTO_FIT_RANKING_NODES,
    0,
    Number.MAX_SAFE_INTEGER,
  );
  const weights =
    PREFERENCE_WEIGHTS[
      isAutoFitPreference(input.preference)
        ? input.preference
        : DEFAULT_AUTO_FIT_PREFERENCE
    ];
  const mandatoryCourseKeys = uniqueSorted(input.mandatoryCourseKeys);
  const mandatorySet = new Set(mandatoryCourseKeys);
  const optionalCourseKeys = uniqueSorted(input.optionalCourseKeys).filter(
    (courseKey) => !mandatorySet.has(courseKey),
  );
  const requestedSet = new Set([
    ...mandatoryCourseKeys,
    ...optionalCourseKeys,
  ]);

  const groupedCourses = new Map<AutoFitCourseKey, Course[]>();
  for (const course of input.allCourses) {
    const courseKey = getAutoFitCourseKey(course);
    if (
      !requestedSet.has(courseKey) ||
      getCredits(course) === null ||
      !hasFullyParsableSchedule(course)
    ) {
      continue;
    }

    const group = groupedCourses.get(courseKey) ?? [];
    group.push(course);
    groupedCourses.set(courseKey, group);
  }

  const missingMandatory = mandatoryCourseKeys.filter(
    (courseKey) => !groupedCourses.has(courseKey),
  );
  if (missingMandatory.length > 0) {
    return {
      combinations: [],
      status: "infeasible",
      bestOptionalCount: null,
      exploredNodes: 0,
      message: { code: "missing-mandatory", courses: missingMandatory },
    };
  }

  const options: TimeOption[] = [];
  const variables: Variable[] = [];
  for (const courseKey of [...mandatoryCourseKeys, ...optionalCourseKeys]) {
    const courses = groupedCourses.get(courseKey);
    if (!courses) {
      continue;
    }

    const domain = buildTimeOptions(courseKey, courses).map((option) => {
      options.push(option);
      return options.length - 1;
    });
    variables.push({
      courseKey,
      mandatory: mandatorySet.has(courseKey),
      domain,
    });
  }

  const bitsetWords = Math.max(1, Math.ceil(options.length / 32));
  const conflictBits = options.map(() => new Uint32Array(bitsetWords));
  const conflictLists = options.map((): number[] => []);
  for (let left = 0; left < options.length; left++) {
    for (let right = left + 1; right < options.length; right++) {
      if (
        options[left].courseKey !== options[right].courseKey &&
        timeProfilesConflict(options[left].profile, options[right].profile)
      ) {
        setBit(conflictBits[left], right);
        setBit(conflictBits[right], left);
        conflictLists[left].push(right);
        conflictLists[right].push(left);
      }
    }
  }

  const combinationKey = (chosen: number[]): string =>
    chosen
      .flatMap((index) =>
        options[index].courses.map(
          (course) => `${options[index].courseKey}:${course.Section}`,
        ),
      )
      .sort((left, right) => left.localeCompare(right))
      .join("|");

  const minimumDomainCredits = (variable: Variable): number =>
    Math.min(...variable.domain.map((index) => options[index].credits));

  // ---------------------------------------------------------------------------
  // Phase 1: prove the maximum number of optional courses.
  // ---------------------------------------------------------------------------

  let exploredNodes = 0;
  let limitReached = false;
  let bestOptionalCount = -1;
  let bestCombinations: number[][] = [];
  let bestCombinationKeys = new Set<string>();

  const minimumMandatoryCredits = (remaining: Variable[]): number => {
    let total = 0;
    for (const variable of remaining) {
      if (!variable.mandatory) {
        continue;
      }
      if (variable.domain.length === 0) {
        return Number.POSITIVE_INFINITY;
      }
      total += minimumDomainCredits(variable);
    }
    return total;
  };

  const optionalUpperBound = (
    remaining: Variable[],
    currentCredits: number,
    currentOptionalCount: number,
  ): number => {
    const mandatoryCredits = minimumMandatoryCredits(remaining);
    if (currentCredits + mandatoryCredits > maxCredits) {
      return Number.NEGATIVE_INFINITY;
    }

    let availableCredits = maxCredits - currentCredits - mandatoryCredits;
    const optionalMinimums = remaining
      .filter((variable) => !variable.mandatory && variable.domain.length > 0)
      .map(minimumDomainCredits)
      .sort((left, right) => left - right);
    let additionalOptionalCount = 0;
    for (const credits of optionalMinimums) {
      if (credits > availableCredits) {
        break;
      }
      availableCredits -= credits;
      additionalOptionalCount++;
    }
    return currentOptionalCount + additionalOptionalCount;
  };

  const otherOptionBits = (
    variable: Variable,
    remaining: Variable[],
  ): Uint32Array => {
    const bits = new Uint32Array(bitsetWords);
    for (const other of remaining) {
      if (other !== variable) {
        for (const index of other.domain) {
          setBit(bits, index);
        }
      }
    }
    return bits;
  };

  const countConflicts = (index: number, others: Uint32Array): number => {
    let count = 0;
    for (const conflict of conflictLists[index]) {
      if (hasBit(others, conflict)) {
        count++;
      }
    }
    return count;
  };

  const chooseVariableIndex = (remaining: Variable[]): number => {
    let bestIndex = 0;
    let bestDomainSize = Number.POSITIVE_INFINITY;
    let bestDegree = Number.NEGATIVE_INFINITY;

    for (let index = 0; index < remaining.length; index++) {
      const variable = remaining[index];
      const effectiveDomainSize =
        variable.domain.length + (variable.mandatory ? 0 : 1);
      const bestVariable = remaining[bestIndex];
      if (
        effectiveDomainSize > bestDomainSize ||
        (effectiveDomainSize === bestDomainSize &&
          !variable.mandatory &&
          bestVariable.mandatory)
      ) {
        continue;
      }

      const others = otherOptionBits(variable, remaining);
      const degree = variable.domain.reduce(
        (total, optionIndex) => total + countConflicts(optionIndex, others),
        0,
      );
      const shouldReplace =
        effectiveDomainSize < bestDomainSize ||
        (variable.mandatory && !bestVariable.mandatory) ||
        degree > bestDegree ||
        (degree === bestDegree &&
          variable.courseKey.localeCompare(bestVariable.courseKey) < 0);

      if (shouldReplace) {
        bestIndex = index;
        bestDomainSize = effectiveDomainSize;
        bestDegree = degree;
      }
    }

    return bestIndex;
  };

  const orderedDomain = (
    variable: Variable,
    remaining: Variable[],
  ): number[] => {
    const others = otherOptionBits(variable, remaining);
    const conflictCounts = new Map(
      variable.domain.map((index) => [index, countConflicts(index, others)]),
    );
    return [...variable.domain].sort(
      (left, right) =>
        conflictCounts.get(left)! - conflictCounts.get(right)! ||
        options[left].courses[0].Section.localeCompare(
          options[right].courses[0].Section,
        ),
    );
  };

  const recordCombination = (
    chosen: number[],
    optionalCount: number,
  ): void => {
    if (optionalCount < bestOptionalCount) {
      return;
    }

    if (optionalCount > bestOptionalCount) {
      bestOptionalCount = optionalCount;
      bestCombinations = [];
      bestCombinationKeys = new Set<string>();
    }

    const key = combinationKey(chosen);
    if (
      !bestCombinationKeys.has(key) &&
      bestCombinations.length < numCombinations
    ) {
      bestCombinationKeys.add(key);
      bestCombinations.push([...chosen]);
    }
  };

  const search = (
    remaining: Variable[],
    chosen: number[],
    currentCredits: number,
    currentOptionalCount: number,
  ): void => {
    if (limitReached) {
      return;
    }
    if (exploredNodes >= maxSearchNodes) {
      limitReached = true;
      return;
    }
    exploredNodes++;

    const upperBound = optionalUpperBound(
      remaining,
      currentCredits,
      currentOptionalCount,
    );
    if (
      upperBound < bestOptionalCount ||
      (bestCombinations.length >= numCombinations &&
        upperBound === bestOptionalCount)
    ) {
      return;
    }

    if (remaining.length === 0) {
      recordCombination(chosen, currentOptionalCount);
      return;
    }

    const selectedVariableIndex = chooseVariableIndex(remaining);
    const selectedVariable = remaining[selectedVariableIndex];
    const unassigned = remaining.filter(
      (_, index) => index !== selectedVariableIndex,
    );

    for (const optionIndex of orderedDomain(selectedVariable, remaining)) {
      const nextCredits = currentCredits + options[optionIndex].credits;
      if (nextCredits > maxCredits) {
        continue;
      }

      let valid = true;
      const forwarded = unassigned.map((variable) => {
        const domain = variable.domain.filter(
          (index) =>
            !hasBit(conflictBits[optionIndex], index) &&
            nextCredits + options[index].credits <= maxCredits,
        );
        if (variable.mandatory && domain.length === 0) {
          valid = false;
        }
        return { ...variable, domain };
      });
      if (
        !valid ||
        nextCredits + minimumMandatoryCredits(forwarded) > maxCredits
      ) {
        continue;
      }

      search(
        forwarded,
        [...chosen, optionIndex],
        nextCredits,
        currentOptionalCount + (selectedVariable.mandatory ? 0 : 1),
      );
      if (limitReached) {
        return;
      }
    }

    if (!selectedVariable.mandatory) {
      search(unassigned, chosen, currentCredits, currentOptionalCount);
    }
  };

  search(variables, [], 0, 0);

  // ---------------------------------------------------------------------------
  // Phase 2: rank schedules that reach the optimal optional count.
  // ---------------------------------------------------------------------------

  const evaluate = (chosen: number[]): RankedSchedule => {
    const byDay = new Map<number, DayMeeting[]>();
    let credits = 0;
    for (const index of chosen) {
      credits += options[index].credits;
      for (const meeting of options[index].meetings) {
        const meetings = byDay.get(meeting.dayIndex) ?? [];
        meetings.push(meeting);
        byDay.set(meeting.dayIndex, meetings);
      }
    }

    let weekendDays = 0;
    let gapMinutes = 0;
    let earlyMinutes = 0;
    let lateMinutes = 0;
    for (const [dayIndex, meetings] of byDay) {
      if (WEEKEND_DAYS.has(DAYS_OF_WEEK[dayIndex])) {
        weekendDays++;
      }
      meetings.sort((left, right) => left.start - right.start);
      let coveredUntil = meetings[0].start;
      for (const meeting of meetings) {
        gapMinutes += Math.max(0, meeting.start - coveredUntil);
        coveredUntil = Math.max(coveredUntil, meeting.end);
      }
      earlyMinutes += Math.max(0, EARLY_START_MINUTES - meetings[0].start);
      lateMinutes += Math.max(0, coveredUntil - LATE_END_MINUTES);
    }

    const metrics: AutoFitMetrics = {
      credits: credits / 100,
      campusDays: byDay.size,
      weekendDays,
      gapMinutes,
      earlyMinutes,
      lateMinutes,
    };
    const sortedChosen = [...chosen].sort((left, right) => left - right);
    return {
      options: sortedChosen,
      key: combinationKey(sortedChosen),
      credits,
      penalty:
        byDay.size * weights.campusDay +
        weekendDays * weights.weekendDay +
        gapMinutes * weights.gapMinute +
        earlyMinutes * weights.earlyMinute +
        lateMinutes * weights.lateMinute,
      metrics,
    };
  };

  const poolSize = Math.max(
    MIN_RANKING_POOL_SIZE,
    numCombinations * RANKING_POOL_MULTIPLIER,
  );
  const pool: RankedSchedule[] = [];
  const poolKeys = new Set<string>();

  const addToPool = (schedule: RankedSchedule): void => {
    if (poolKeys.has(schedule.key)) {
      return;
    }
    if (
      pool.length >= poolSize &&
      compareRanked(schedule, pool[pool.length - 1]) >= 0
    ) {
      return;
    }

    let low = 0;
    let high = pool.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (compareRanked(pool[middle], schedule) < 0) {
        low = middle + 1;
      } else {
        high = middle;
      }
    }
    pool.splice(low, 0, schedule);
    poolKeys.add(schedule.key);
    if (pool.length > poolSize) {
      poolKeys.delete(pool.pop()!.key);
    }
  };

  for (const combination of bestCombinations) {
    addToPool(evaluate(combination));
  }

  if (!limitReached && bestOptionalCount >= 0) {
    const assigned = new Array<boolean>(variables.length).fill(false);
    const blocked = new Uint32Array(bitsetWords);
    const dayStart = new Array<number>(DAYS_OF_WEEK.length).fill(
      Number.POSITIVE_INFINITY,
    );
    const dayEnd = new Array<number>(DAYS_OF_WEEK.length).fill(
      Number.NEGATIVE_INFINITY,
    );
    const chosen: number[] = [];
    let rankingNodes = 0;

    const dayPenalty = (dayIndex: number, start: number, end: number) =>
      start === Number.POSITIVE_INFINITY
        ? 0
        : weights.campusDay +
          (WEEKEND_DAYS.has(DAYS_OF_WEEK[dayIndex]) ? weights.weekendDay : 0) +
          Math.max(0, EARLY_START_MINUTES - start) * weights.earlyMinute +
          Math.max(0, end - LATE_END_MINUTES) * weights.lateMinute;

    /**
     * Lower bound on the final penalty: campus days, weekend days and early or
     * late minutes never decrease as classes are added (gaps can).
     */
    const partialPenalty = (extra?: TimeOption): number => {
      let penalty = 0;
      for (let dayIndex = 0; dayIndex < DAYS_OF_WEEK.length; dayIndex++) {
        let start = dayStart[dayIndex];
        let end = dayEnd[dayIndex];
        for (const meeting of extra?.meetings ?? []) {
          if (meeting.dayIndex === dayIndex) {
            start = Math.min(start, meeting.start);
            end = Math.max(end, meeting.end);
          }
        }
        penalty += dayPenalty(dayIndex, start, end);
      }
      return penalty;
    };

    const rank = (credits: number, optionalCount: number): boolean => {
      if (rankingNodes >= maxRankingNodes) {
        return false;
      }
      rankingNodes++;

      // Feasibility and credit bounds over the unassigned courses, and pick
      // the most constrained course to branch on next.
      let mandatoryMinimum = 0;
      let mandatoryMaximum = 0;
      const optionalMinimums: number[] = [];
      const optionalMaximums: number[] = [];
      let selected = -1;
      let selectedSize = Number.POSITIVE_INFINITY;
      for (let index = 0; index < variables.length; index++) {
        if (assigned[index]) {
          continue;
        }
        const variable = variables[index];
        let available = 0;
        let minimum = Number.POSITIVE_INFINITY;
        let maximum = Number.NEGATIVE_INFINITY;
        for (const optionIndex of variable.domain) {
          const optionCredits = options[optionIndex].credits;
          if (
            !hasBit(blocked, optionIndex) &&
            credits + optionCredits <= maxCredits
          ) {
            available++;
            minimum = Math.min(minimum, optionCredits);
            maximum = Math.max(maximum, optionCredits);
          }
        }
        if (available === 0) {
          if (variable.mandatory) {
            return true;
          }
          continue;
        }
        if (variable.mandatory) {
          mandatoryMinimum += minimum;
          mandatoryMaximum += maximum;
        } else {
          optionalMinimums.push(minimum);
          optionalMaximums.push(maximum);
        }

        const size = available + (variable.mandatory ? 0 : 1);
        if (
          size < selectedSize ||
          (size === selectedSize &&
            variable.mandatory &&
            !variables[selected].mandatory)
        ) {
          selected = index;
          selectedSize = size;
        }
      }

      // Exactly this many more optional courses must still be added.
      const neededOptional = bestOptionalCount - optionalCount;
      if (optionalMinimums.length < neededOptional) {
        return true;
      }
      optionalMinimums.sort((left, right) => left - right);
      let minimumCredits = credits + mandatoryMinimum;
      for (let index = 0; index < neededOptional; index++) {
        minimumCredits += optionalMinimums[index];
      }
      if (minimumCredits > maxCredits) {
        return true;
      }

      if (pool.length >= poolSize) {
        optionalMaximums.sort((left, right) => right - left);
        let creditUpperBound = credits + mandatoryMaximum;
        for (let index = 0; index < neededOptional; index++) {
          creditUpperBound += optionalMaximums[index];
        }
        creditUpperBound = Math.min(maxCredits, creditUpperBound);
        const worst = pool[pool.length - 1];
        if (
          creditUpperBound < worst.credits ||
          (creditUpperBound === worst.credits &&
            partialPenalty() > worst.penalty)
        ) {
          return true;
        }
      }

      if (selected === -1) {
        addToPool(evaluate(chosen));
        return true;
      }

      const variable = variables[selected];
      // Try the sections that add the least unavoidable penalty first, so good
      // schedules fill the pool early and prune the rest of the search.
      const candidates = variable.domain
        .filter(
          (optionIndex) =>
            !hasBit(blocked, optionIndex) &&
            credits + options[optionIndex].credits <= maxCredits,
        )
        .map((optionIndex) => ({
          optionIndex,
          penalty: partialPenalty(options[optionIndex]),
        }))
        .sort(
          (left, right) =>
            left.penalty - right.penalty || left.optionIndex - right.optionIndex,
        );

      assigned[selected] = true;
      const savedBlocked = blocked.slice();
      const savedStart = [...dayStart];
      const savedEnd = [...dayEnd];
      let keepGoing = true;
      for (const { optionIndex } of candidates) {
        const option = options[optionIndex];
        for (let word = 0; word < bitsetWords; word++) {
          blocked[word] |= conflictBits[optionIndex][word];
        }
        for (const meeting of option.meetings) {
          dayStart[meeting.dayIndex] = Math.min(
            dayStart[meeting.dayIndex],
            meeting.start,
          );
          dayEnd[meeting.dayIndex] = Math.max(
            dayEnd[meeting.dayIndex],
            meeting.end,
          );
        }
        chosen.push(optionIndex);
        keepGoing = rank(
          credits + option.credits,
          optionalCount + (variable.mandatory ? 0 : 1),
        );
        chosen.pop();
        blocked.set(savedBlocked);
        for (let dayIndex = 0; dayIndex < DAYS_OF_WEEK.length; dayIndex++) {
          dayStart[dayIndex] = savedStart[dayIndex];
          dayEnd[dayIndex] = savedEnd[dayIndex];
        }
        if (!keepGoing) {
          break;
        }
      }

      if (keepGoing && !variable.mandatory) {
        keepGoing = rank(credits, optionalCount);
      }
      assigned[selected] = false;
      return keepGoing;
    };

    rank(0, 0);
    exploredNodes += rankingNodes;
  }

  // Prefer results that differ in at least two course choices, then fill any
  // remaining slots with the next best schedules.
  const choiceByCourse = (schedule: RankedSchedule) =>
    new Map(
      schedule.options.map((index) => [options[index].courseKey, index]),
    );
  const choices = new Map(
    pool.map((schedule) => [schedule, choiceByCourse(schedule)]),
  );
  const difference = (left: RankedSchedule, right: RankedSchedule): number => {
    const leftChoices = choices.get(left)!;
    const rightChoices = choices.get(right)!;
    let count = 0;
    for (const variable of variables) {
      if (
        leftChoices.get(variable.courseKey) !==
        rightChoices.get(variable.courseKey)
      ) {
        count++;
      }
    }
    return count;
  };

  const selected: RankedSchedule[] = [];
  for (const schedule of pool) {
    if (selected.length >= numCombinations) {
      break;
    }
    if (
      selected.every(
        (other) => difference(schedule, other) >= MIN_DIVERSITY_DIFFERENCE,
      )
    ) {
      selected.push(schedule);
    }
  }
  for (const schedule of pool) {
    if (selected.length >= numCombinations) {
      break;
    }
    if (!selected.includes(schedule)) {
      selected.push(schedule);
    }
  }
  selected.sort(compareRanked);

  const combinations: AutoFitCombination[] = selected
    .filter((schedule) => schedule.options.length > 0)
    .map((schedule) => {
      const chosenOptions = schedule.options
        .map((index) => options[index])
        .sort(
          (left, right) =>
            Number(!mandatorySet.has(left.courseKey)) -
              Number(!mandatorySet.has(right.courseKey)) ||
            left.courseKey.localeCompare(right.courseKey),
        );
      const alternatives: Record<string, string[]> = {};
      for (const option of chosenOptions) {
        if (option.courses.length > 1) {
          alternatives[option.courses[0].Section] = option.courses
            .slice(1)
            .map((course) => course.Section);
        }
      }
      return {
        courses: chosenOptions.map((option) => option.courses[0]),
        alternatives,
        metrics: schedule.metrics,
      };
    });

  if (limitReached) {
    return {
      combinations,
      status: "limit-reached",
      bestOptionalCount: bestOptionalCount >= 0 ? bestOptionalCount : null,
      exploredNodes,
      message:
        bestOptionalCount >= 0
          ? { code: "limit-with-results" }
          : { code: "limit-without-results" },
    };
  }

  if (bestOptionalCount < 0) {
    return {
      combinations: [],
      status: "infeasible",
      bestOptionalCount: null,
      exploredNodes,
      message: { code: "mandatory-infeasible" },
    };
  }

  if (mandatoryCourseKeys.length === 0 && bestOptionalCount === 0) {
    return {
      combinations: [],
      status: "optimal",
      bestOptionalCount: 0,
      exploredNodes,
      message: { code: "no-optional-fit" },
    };
  }

  return {
    combinations,
    status: "optimal",
    bestOptionalCount,
    exploredNodes,
  };
}
