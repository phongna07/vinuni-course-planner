import { DayOfWeek } from "@/types/course";

export interface TimeRange {
  startHour: number | null; // null = any start time
  endHour: number | null; // null = any end time
}

export interface CourseFilters {
  days: Record<DayOfWeek, boolean>;
  timeRange: TimeRange;
  preset: string | null;
  hideConflicts: boolean;
}

export interface TimePreset {
  days?: Partial<Record<DayOfWeek, boolean>>;
  startHour?: number | null;
  endHour?: number | null;
}

export type TimePresetKey =
  | "morning"
  | "afternoon"
  | "evening"
  | "noEarly"
  | "weekdays";

export const TIME_PRESETS: Record<TimePresetKey, TimePreset> = {
  morning: {
    endHour: 12,
  },
  afternoon: {
    startHour: 12,
    endHour: 17,
  },
  evening: {
    startHour: 17,
  },
  noEarly: {
    startHour: 9,
  },
  weekdays: {
    days: { Saturday: false, Sunday: false },
  },
};

export const DEFAULT_DAYS: Record<DayOfWeek, boolean> = {
  Monday: true,
  Tuesday: true,
  Wednesday: true,
  Thursday: true,
  Friday: true,
  Saturday: true,
  Sunday: true,
};

export const DEFAULT_FILTERS: CourseFilters = {
  days: { ...DEFAULT_DAYS },
  timeRange: { startHour: null, endHour: null },
  preset: null,
  hideConflicts: false,
};

export function isTimePresetKey(value: string): value is TimePresetKey {
  return Object.prototype.hasOwnProperty.call(TIME_PRESETS, value);
}

/**
 * Replace the day and time filters with a preset. Clearing the preset resets
 * the day and time filters. The conflict toggle is independent of presets, so
 * it is kept either way.
 */
export function applyPresetToFilters(
  current: CourseFilters,
  presetKey: string | null,
): CourseFilters {
  if (!presetKey || !isTimePresetKey(presetKey)) {
    return {
      ...DEFAULT_FILTERS,
      days: { ...DEFAULT_DAYS },
      hideConflicts: current.hideConflicts,
    };
  }

  const preset = TIME_PRESETS[presetKey];
  return {
    days: {
      ...DEFAULT_DAYS,
      ...(preset.days || {}),
    },
    timeRange: {
      startHour: preset.startHour ?? null,
      endHour: preset.endHour ?? null,
    },
    preset: presetKey,
    hideConflicts: current.hideConflicts,
  };
}
