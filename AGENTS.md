# Repository Guidelines

## Project Structure & Module Organization

This Next.js 16 App Router project keeps routes and global styles in `src/app/`. Feature components belong in `src/components/`, while reusable shadcn/Radix primitives are under `src/components/ui/`. Put shared logic in `src/lib/`, client state hooks in `src/hooks/`, domain types in `src/types/`, app-wide constants (storage keys, countdown, analytics, links) in `src/config.ts`, locale configuration in `src/i18n/`, and translated messages in `src/messages/`. Static files belong in `public/`.

Keep hooks and components thin: put filtering, selection, search, conflict, and scheduling rules in pure functions under `src/lib/` (for example `course-filters.ts`, `course-selection.ts`, `course-search.ts`, `schedule-utils.ts`) so they can be unit-tested without React. The auto-fit solver in `src/lib/auto-fit-algorithm.ts` runs in a Web Worker; keep it free of DOM and translation APIs.

Course records in `src/data/` are generated from `scripts/raw-data.js` by `scripts/parse-courses.js`; do not edit the JSON outputs or `scripts/raw-data.js` manually. `scripts/raw-data.js` holds the paginated VinUniDigi course-list API responses written by the `monitor/` workspace. Parser tests live beside the script in `scripts/parse-courses.test.js`.

The `monitor/` Bun workspace uses Playwright with a saved login state in `monitor/auth.json` to fetch course data. `monitor/auth.json` and `monitor/result.json` are git-ignored and must never be committed; in CI the auth state comes from the `VINUNI_AUTH_JSON` secret.

## Build, Test, and Development Commands

Use Bun, matching the committed `bun.lock`:

- `bun install` installs dependencies.
- `bun run dev` regenerates course data and starts the local server at `http://localhost:3000`.
- `bun run build` regenerates data and creates a production build.
- `bun run start` serves an existing production build.
- `bun run lint` runs the Next.js Core Web Vitals and TypeScript ESLint rules.
- `bun run test` runs the unit tests listed in the `test` script with `bun test`.
- `bunx tsc --noEmit` type-checks the project.
- `bun run parse` regenerates `courses.json` and `courses.meta.json` only.
- `bun run monitor:login` refreshes `monitor/auth.json`; `bun run monitor:headless` fetches the current course list into `scripts/raw-data.js`; `bun run monitor:test` runs the monitor tests with `node --test`.

## Coding Style & Naming Conventions

TypeScript runs in strict mode. Follow existing formatting: two-space indentation, semicolons, double quotes in TypeScript/TSX, and single quotes in CommonJS parser files. Use `PascalCase` for React components and types, `camelCase` for functions and variables, and kebab-case filenames such as `weekly-calendar.tsx`. Name hooks with a `use-` filename and `use...` export. Prefer the `@/` alias for imports from `src/`, and reuse `src/components/ui/` primitives before adding new controls.

## Internationalization Guidelines

Treat internationalization as part of every user-facing change. English is the default language at `/`, and Vietnamese is available at `/vi`. Both routes must remain statically generated under `output: "export"`; do not introduce middleware/proxy locale routing, cookies, headers, redirects, browser-language detection, or other request-time locale behavior. When adding a public page, provide corresponding literal static routes for both locales and keep language-switch navigation aligned with them.

- Add or update every user-facing string in both `src/messages/en.json` and `src/messages/vi.json`. Do not hardcode application copy in components, hooks, or workers.
- Use `next-intl` APIs such as `useTranslations` and `useFormatter`. Prefer ICU interpolation, selects, and plurals over string concatenation, and use locale-aware formatting for visible dates, times, and numbers.
- Organize keys by feature and reuse shared namespaces such as `Common` and `Days`. Keep English and Vietnamese keys and ICU placeholders identical; `src/i18n/messages.test.ts` enforces this parity.
- Localize accessibility labels, tooltips, toasts, loading/empty/error states, dialogs, and text supplied by shared UI primitives. Return structured reason codes and values from workers or domain logic, then translate them at the UI boundary; log raw exceptions only for developers.
- Keep internal weekday and domain identifiers language-neutral or in their existing canonical English form, translating only their display labels. Search should match both canonical and localized labels (see `getCourseSearchText`) and ignore Vietnamese diacritics. Preserve storage keys across locales so state survives navigation between `/` and `/vi`.
- Unless a task explicitly changes the translation scope, leave official course titles, codes, sections, instructors, raw catalog records, page metadata, copied course-list content, and downloaded `.ics` content in English. Preserve proper names such as VinUni, VinUniversity, VinUniDigi, and VinUni Course Planner.
- For user-facing changes, verify both locales, the correct `<html lang>` value, language switching, and relevant responsive states. Run `bun run test`, `bunx tsc --noEmit`, and `bun run build`, and confirm the build reports both `/` and `/vi` as static routes.

## Testing Guidelines

Tests are written with `node:test` and `node:assert/strict` and executed by `bun test`. Place `*.test.ts` files beside the module under test (for example `src/lib/course-search.test.ts`). The `test` script lists files explicitly, so **add every new test file to the `test` script in `package.json`** or it will not run. Use behavior-focused test names.

Add parser cases to `scripts/parse-courses.test.js`, covering validation failures, Git metadata behavior, and file-write edge cases when changing the importer. There is no enforced coverage threshold; bug fixes should include a focused regression test, which usually means extracting the rule into `src/lib/` first. Run `bun run test`, `bunx tsc --noEmit`, `bun run lint`, and `bun run build` before opening a PR; lint must pass with zero errors.

## Performance Guidelines

The catalog can contain thousands of sections, and the course search re-filters on every keystroke. Parse schedules once with `getCourseTimeProfile` and compare the cached profiles with `timeProfilesConflict` and `timeProfileMatchesFilter`; avoid calling `coursesConflict` or `parseSchedule` inside per-render loops. Build per-catalog data (profiles, normalized search text) with `indexCourses` in `useMemo` keyed on the catalog. `findCourseResults` counts every match but renders only `COURSE_RESULTS_PAGE_SIZE` more per "Show more" click, and skips conflict work for matches beyond the visible limit unless conflicts are being hidden; never render the whole catalog at once. Use `Set`s for repeated membership checks on the selection.

## Course Data Updates

Refresh `scripts/raw-data.js` with `bun run monitor:headless` (or the manually dispatched `Update course data` GitHub Actions workflow), run `bun run parse`, and commit `scripts/raw-data.js` together with both generated files in `src/data/` only when `src/data/courses.json` changed; otherwise discard the raw-data change. The monitor sorts object keys so API field order does not create diffs, but raw fields the parser ignores (enrolment counts, audit timestamps) still change often, and committing them would advance `lastUpdated` without any visible course change. The workflow applies the same rule. Verify the diff for unexpected course removals or malformed schedules. The monitor's endpoint, academic term, and registration round live in `monitor/index.js` and must be reviewed each registration period. The monitor fetches both the registration-round list (what the portal shows) and the whole-term list of open sections (which includes sections not yet attached to the round), then merges them by `_id` and re-paginates them into `scripts/raw-data.js`. The metadata date is derived from the Git history of `scripts/raw-data.js`, with Vietnam time used for uncommitted previews; unchanged input leaves the generated files untouched.

## Commit & Pull Request Guidelines

Recent history follows Conventional Commit prefixes, chiefly `feat:` and `chore:`. Write concise, imperative subjects (for example, `feat: add schedule conflict filter`). Keep commits focused. PRs should explain user-visible impact, list verification commands, link relevant issues, and include screenshots for UI changes. Call out regenerated course data and any assumptions about VinUniDigi source content.
