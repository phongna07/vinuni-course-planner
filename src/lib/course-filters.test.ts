import assert from "node:assert/strict";
import test from "node:test";

import {
  applyPresetToFilters,
  type CourseFilters,
  DEFAULT_FILTERS,
} from "./course-filters";

const hidingConflicts: CourseFilters = {
  ...DEFAULT_FILTERS,
  days: { ...DEFAULT_FILTERS.days, Sunday: false },
  timeRange: { startHour: 8, endHour: 20 },
  hideConflicts: true,
};

test("applyPresetToFilters keeps the hide-conflicts toggle when choosing a preset", () => {
  const filters = applyPresetToFilters(hidingConflicts, "morning");

  assert.equal(filters.hideConflicts, true);
  assert.equal(filters.preset, "morning");
  assert.deepEqual(filters.timeRange, { startHour: null, endHour: 12 });
  assert.equal(filters.days.Sunday, true);
});

test("applyPresetToFilters keeps the hide-conflicts toggle when clearing a preset", () => {
  const filters = applyPresetToFilters(hidingConflicts, null);

  assert.equal(filters.hideConflicts, true);
  assert.equal(filters.preset, null);
  assert.deepEqual(filters.timeRange, { startHour: null, endHour: null });
  assert.equal(filters.days.Sunday, true);
});

test("applyPresetToFilters treats unknown keys as clearing the preset", () => {
  const filters = applyPresetToFilters(hidingConflicts, "toString");

  assert.equal(filters.preset, null);
  assert.deepEqual(filters.timeRange, { startHour: null, endHour: null });
});

test("applyPresetToFilters does not share the default days object", () => {
  const filters = applyPresetToFilters(DEFAULT_FILTERS, "weekdays");

  assert.equal(filters.days.Saturday, false);
  assert.equal(DEFAULT_FILTERS.days.Saturday, true);
});
