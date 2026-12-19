"use client";

import { useState, useMemo } from "react";
import { useTranslations } from "next-intl";
import {
  Check,
  ChevronsUpDown,
  Clock,
  User,
  Calendar,
  AlertTriangle,
  ChevronDown,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Badge } from "@/components/ui/badge";
import { Course, DayOfWeek } from "@/types/course";
import { getCourseTimeProfile } from "@/lib/schedule-utils";
import { getInstructorDisplayName } from "@/lib/course-utils";
import { tokenizeSearchQuery } from "@/lib/course-search";
import {
  COURSE_RESULTS_PAGE_SIZE,
  findCourseResults,
  indexCourses,
} from "@/lib/course-results";
import { CourseFilters as CourseFiltersType } from "@/hooks/use-course-filters";

interface CourseSelectorProps {
  courses: Course[];
  selectedCourses: Course[];
  onSelectCourse: (course: Course) => void;
  isCourseSelected: (sectionId: string) => boolean;
  isCourseCodeSelected: (courseCode: string) => boolean;
  filters: CourseFiltersType;
  hasActiveFilters: boolean;
  resetFilters: () => void;
}

function formatSchedule(
  course: Course,
  formatDay: (day: DayOfWeek) => string,
): string {
  return course.Schedule.map(
    (schedule) => `${formatDay(schedule.day)} ${schedule.time}`,
  ).join(", ");
}

export function CourseSelector({
  courses,
  selectedCourses,
  onSelectCourse,
  isCourseSelected,
  isCourseCodeSelected,
  filters,
  hasActiveFilters,
  resetFilters,
}: CourseSelectorProps) {
  const [open, setOpen] = useState(false);
  const [searchValue, setSearchValue] = useState("");
  const [visibleLimit, setVisibleLimit] = useState(COURSE_RESULTS_PAGE_SIZE);
  const t = useTranslations("CourseSelector");
  const tCommon = useTranslations("Common");
  const tDays = useTranslations("Days");

  // Parse schedules and build search text once per catalog, not per keystroke.
  const indexedCourses = useMemo(
    () =>
      indexCourses(courses, {
        dayLabels: (day: DayOfWeek) => [tDays(day), tDays(`${day}Short`)],
        unassignedLabel: tCommon("unassigned"),
      }),
    [courses, tCommon, tDays],
  );

  const selectedProfiles = useMemo(
    () =>
      selectedCourses.map((course) => ({
        course,
        profile: getCourseTimeProfile(course),
      })),
    [selectedCourses],
  );

  // Render up to `visibleLimit` matches and count the rest for "Show more".
  const { results: filteredCourses, total: totalMatches } = useMemo(
    () =>
      findCourseResults(indexedCourses, {
        terms: tokenizeSearchQuery(searchValue),
        timeFilter: {
          days: filters.days,
          timeRange: filters.timeRange,
          hasActiveFilters,
        },
        hideConflicts: filters.hideConflicts,
        selected: selectedProfiles,
        limit: visibleLimit,
      }),
    [
      indexedCourses,
      selectedProfiles,
      searchValue,
      filters,
      hasActiveFilters,
      visibleLimit,
    ],
  );
  const hiddenMatches = totalMatches - filteredCourses.length;

  // A new search or a reopened list starts again from the first page.
  const handleSearchChange = (value: string) => {
    setSearchValue(value);
    setVisibleLimit(COURSE_RESULTS_PAGE_SIZE);
  };

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) {
      setVisibleLimit(COURSE_RESULTS_PAGE_SIZE);
    }
  };

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className="w-full justify-between h-auto min-h-10 py-2"
        >
          <span className="text-muted-foreground">{t("trigger")}</span>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="w-[var(--radix-popover-trigger-width)] p-0"
        align="start"
      >
        <Command shouldFilter={false}>
          <CommandInput
            placeholder={t("placeholder")}
            value={searchValue}
            onValueChange={handleSearchChange}
          />
          <CommandList className="max-h-[400px]">
            <CommandEmpty>
              {hasActiveFilters ? (
                <div className="py-6 text-center">
                  <p className="text-sm text-muted-foreground mb-2">
                    {t("noFilterMatches")}
                  </p>
                  <Button
                    variant="link"
                    size="sm"
                    onClick={resetFilters}
                    className="text-primary"
                  >
                    {t("resetFilters")}
                  </Button>
                </div>
              ) : (
                t("noCourses")
              )}
            </CommandEmpty>
            <CommandGroup>
              {filteredCourses.map(({ course, conflictingCourses }) => {
                const isSelected = isCourseSelected(course.Section);
                const isCourseCodeAlreadyAdded = isCourseCodeSelected(
                  course.Course
                );
                const instructorDisplayName = getInstructorDisplayName(
                  course.Instructor,
                  tCommon("unassigned"),
                );

                const hasConflict = conflictingCourses.length > 0;

                // Disable if this exact section is selected OR if any section of this course is already added
                const isDisabled = isSelected || isCourseCodeAlreadyAdded;

                return (
                  <CommandItem
                    key={course.Section}
                    value={course.Section}
                    onSelect={() => {
                      if (!isDisabled) {
                        onSelectCourse(course);
                      }
                      handleOpenChange(false);
                      setSearchValue("");
                    }}
                    className={cn(
                      "flex flex-col items-start gap-1 py-3 cursor-pointer",
                      hasConflict &&
                        !isDisabled &&
                        "bg-yellow-50 dark:bg-yellow-950/30 border-l-2 border-yellow-400"
                    )}
                    disabled={isDisabled}
                  >
                    <div className="flex items-center justify-between w-full gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Badge
                          variant="secondary"
                          className="font-mono text-xs"
                        >
                          {course.Course}
                        </Badge>
                        <Badge variant="outline" className="text-xs">
                          {course.Section}
                        </Badge>
                        <Badge variant="outline" className="text-xs">
                          {tCommon("credits", {
                            count: Number.parseFloat(course.Credits),
                          })}
                        </Badge>
                      </div>
                      {isSelected && (
                        <Check className="h-4 w-4 text-primary shrink-0" />
                      )}
                    </div>
                    <span className="font-medium text-sm line-clamp-1">
                      {course["Course Title"]}
                    </span>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                      <span className="flex items-center gap-1">
                        <User className="h-3 w-3" />
                        {instructorDisplayName}
                      </span>
                      <span className="flex items-center gap-1">
                        <Calendar className="h-3 w-3" />
                        {course.Dates}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 text-xs text-muted-foreground">
                      <Clock className="h-3 w-3" />
                      <span className="line-clamp-1">
                        {formatSchedule(course, (day) =>
                          tDays(`${day}Short`),
                        )}
                      </span>
                    </div>
                    {hasConflict && !isSelected && (
                      <div className="flex items-center gap-1 mt-1 text-xs text-yellow-600 dark:text-yellow-400">
                        <AlertTriangle className="h-3 w-3" />
                        <span>
                          {t("conflictsWith", {
                            courses: conflictingCourses
                            .map(
                              (conflictingCourse) =>
                                `${conflictingCourse["Course Title"]} (${conflictingCourse.Section})`
                            )
                            .join(", "),
                          })}
                        </span>
                      </div>
                    )}
                  </CommandItem>
                );
              })}
            </CommandGroup>
            {hiddenMatches > 0 && (
              <>
                <CommandSeparator />
                <CommandGroup>
                  <CommandItem
                    value="__show-more-courses__"
                    onSelect={() =>
                      setVisibleLimit(
                        (limit) => limit + COURSE_RESULTS_PAGE_SIZE,
                      )
                    }
                    className="flex cursor-pointer flex-col items-center gap-0.5 py-2 text-center"
                  >
                    <span className="flex items-center gap-1 font-medium">
                      <ChevronDown className="h-4 w-4" aria-hidden="true" />
                      {t("showMore", {
                        count: Math.min(hiddenMatches, COURSE_RESULTS_PAGE_SIZE),
                      })}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {t("resultsCount", {
                        shown: filteredCourses.length,
                        total: totalMatches,
                      })}
                    </span>
                  </CommandItem>
                </CommandGroup>
              </>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
