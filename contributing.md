# Contributing

You can help by reporting bugs, suggesting mutators or submitting a pull
request.

## How to Contribute

### Reporting Issues

Search [existing issues](https://github.com/mootantjs/mootant/issues) before
opening a new one. For a bug report, name the failing command or behavior in the
title and include:

- Your Mootant, Node.js and test runner versions
- The command and configuration you used
- The smallest code example and steps that reproduce the problem
- The expected result and the actual result, including error output

For a missing, wrong or useless mutant, include the smallest snippet that shows
it, the output of `mootant list <file>` and the mutant you expected.

### Suggesting Features

Search existing issues for the feature first. In a new request, describe the
task you want to complete, what prevents it today and how the feature would
help. Include a code example when it helps explain the task.

For a new mutator, show a bug in real code that its mutants would catch and the
existing mutators miss.

## Pull Requests

### Prerequisites

- Node.js 24, matching the version used in CI
- pnpm 12
- Git

### Submit a Pull Request

1. **Fork & Clone**

   ```bash
   git clone https://github.com/your-username/mootant.git
   cd mootant
   ```

2. **Install Dependencies**

   ```bash
   pnpm install
   ```

3. **Create Feature Branch**

   ```bash
   git checkout -b feature/your-feature-name
   ```

4. **Make Changes**
   - Follow existing code style
   - Add/update tests as needed
   - Update the documentation in
     [mootantjs/website](https://github.com/mootantjs/website) if required

5. **Run Tests & Checks**

   ```bash
   pnpm test          # Full suite: lint, types, unit (with coverage), etc.
   # Or target specific checks during iteration:
   pnpm test:unit     # Unit tests with coverage (Vitest)
   pnpm test:js       # ESLint
   pnpm test:types    # TypeScript type check
   pnpm test:format   # Prettier formatting check
   pnpm test:spelling # Spell check (cspell)
   ```

6. **Commit Changes**

   ```bash
   git commit -m "feat: add date-setter mutator"
   ```

   Follow [Conventional Commits](https://www.conventionalcommits.org/):
   - `feat:` New feature
   - `fix:` Bug fix
   - `docs:` Documentation changes
   - `style:` Code style changes (formatting, etc)
   - `refactor:` Code refactoring
   - `test:` Test changes
   - `chore:` Build process or auxiliary tool changes
   - `perf:` Performance improvements

7. **Push & Create PR**
   ```bash
   git push origin feature/your-feature-name
   ```

## Development Setup

### Project Structure

```
mootant/
├── adapters/          # Test runner adapters
│   ├── bun/           # Bun: session, test processes, preload
│   ├── jest/          # Jest: session, host runner, worker pool, workers
│   ├── mocha/         # Mocha: session, test processes, preload
│   ├── node-test/     # Node Test: session, test processes, preload
│   ├── shared/        # Helpers shared by adapters
│   └── vitest/        # Vitest: session, Vite plugin, worker runner
│       ├── types/     # Types used only by the Vitest adapter
│       └── worker/    # Code that runs inside Vitest workers
├── bin/               # CLI launcher pointing to dist
├── cli/               # CLI entry point (TypeScript)
├── core/              # Core logic
│   ├── config/        # Configuration file loading and run setup
│   ├── files/         # Expansion of paths into source files
│   ├── generate/      # Mutant generation: candidates, filters, deduplication
│   ├── hints/         # Scope analysis and syntactic type hints
│   ├── identity/      # Stable mutant ids
│   ├── ignore/        # mootant-ignore comments
│   ├── instrument/    # Switched files that hold every mutant of a file
│   ├── mutators/      # Built-in mutators, one per file
│   │   └── shared/    # Helpers shared by mutators
│   ├── parser/        # Parsing with oxc-parser, Svelte and Vue templates
│   ├── plugins/       # Mutator registry, core plugin, preset resolution
│   ├── presets/       # recommended and strict presets
│   ├── regex/         # Regular expression parsing, checks and pattern changes
│   ├── run/           # Runner-agnostic run: dry run, batch, isolated rounds
│   ├── runtime/       # Runtime the switched files call inside test workers
│   ├── skips/         # Rules that skip redundant or noisy mutants
│   ├── syntax/        # Questions about the syntactic position of a node
│   ├── testing/       # mootant/testing: mutants of a snippet, for mutator tests
│   ├── text/          # Source text helpers: positions, operators, edits
│   └── tree/          # Runtime tree: parents, slots, parentheses
├── scripts/           # Development scripts
│   └── bench/         # Speed and results of two commits, side by side
├── test/              # Tests (Vitest), at the path of the file under test
│   ├── fixtures/      # Acceptance fixtures of the list and run commands
│   └── helpers/       # Test helpers
└── types/             # Shared TypeScript types, grouped by area
    ├── adapter/       # Contract between the run and a test runner adapter
    ├── config/        # Configuration, plugins and presets
    ├── hints/         # Type hints
    ├── mutant/        # Mutants, skips, ignore comments and diagnostics
    ├── mutator/       # Mutator API
    ├── regex/         # Regular expression literals, calls and pattern changes
    ├── report/        # List and run reports
    ├── run/           # Run state, verdicts and results
    ├── source/        # Source files, positions and edits
    ├── syntax/        # Syntax tree helpers and scope analysis
    └── testing/       # Options and results of mootant/testing
```

The HTML report takes its tokens, base styles, fonts, icons and wordmark from
the development dependency `@mootant/design`. The build embeds them, so the
published package does not depend on it.

### Available Scripts

```bash
# Build
pnpm build          # Build the project (Vite)

# Full test suite
pnpm test           # Runs all test:* scripts

# Focused checks
pnpm test:unit      # Unit tests with coverage (Vitest)
pnpm test:js        # ESLint
pnpm test:types     # TypeScript type check (no emit)
pnpm test:format    # Prettier formatting check
pnpm test:spelling  # Spell check (cspell)
pnpm test:usage     # Unused files/exports/deps (knip)
pnpm test:packages  # Dependency dedupe check

# Speed and results of two commits
pnpm bench <base> [head]

# Local CLI run (after build)
node bin/mootant.js --help
node bin/mootant.js list core
```

For local CLI testing, build first, then run `node bin/mootant.js`.

## Adding a Mutator

1. Create `core/mutators/<name>.ts`. A mutator has `meta` with a description and
   a `create(context)` function that returns visitors by AST node type. Each
   visitor returns replacements: the node and its new source text.
2. Register it in `core/plugins/core-plugin.ts`.
3. Enable it in `core/presets/recommended.ts`. Options that add noisier mutants
   belong to `core/presets/strict.ts`.
4. Add `test/core/mutators/<name>.test.ts`.
5. If the mutator changes the mutants of the acceptance fixture, update the
   fixture (see below).
6. Add a row for the mutator to `skills/mootant/references/mutators.md`.
7. After the release, add its page `content/mutators/<id>.md` to
   [mootantjs/website](https://github.com/mootantjs/website).

## Testing Guidelines

- Write tests for new features
- Keep coverage at 100%: statements, branches, functions and lines
- Test edge cases and error scenarios
- Use descriptive test names
- Put the test at the path of the file under test: `core/text/edit-text.ts` is
  tested in `test/core/text/edit-text.test.ts`

Example test:

```typescript
import { describe, expect, it } from 'vitest'

import { runMutator } from '../../helpers/run-mutator'

describe('updateOperator', () => {
  it('swaps ++ and --', () => {
    expect(runMutator('update-operator', 'count++')).toMatchObject([
      { replacement: 'count--', original: 'count++' },
    ])
  })
})
```

### Acceptance Fixture

`test/fixtures/list/` checks the whole `list` command:

- `source/` holds the input files. They are written for the test, not to run:
  Prettier, ESLint and TypeScript skip them.
- `expectations.json` lists every expected mutant by hand.
- `derive-expected-mutants.mjs` turns the expectations into the expected JSON
  reports of both presets. It never imports the implementation.

After changing the sources or the expectations, regenerate the reports:

```bash
node test/fixtures/list/derive-expected-mutants.mjs
```

`expected-skipped.json` and `expected-skipped-strict.json` hold the skipped
candidates of `--skipped` with their summary counts. These files come from the
CLI rather than the handwritten expectations. To regenerate them:

1. Build the CLI with `pnpm build`.
2. Run
   `node bin/mootant.js list test/fixtures/list/source --json --verbose --skipped`.
   Add `--preset strict` for the strict file.
3. Keep only `skipped`, `summary.totalSkipped` and `summary.skippedByCategory`
   from the output in the corresponding file.
4. Review the diff by hand before committing it: these files reflect the CLI's
   current behavior, which may include the bug you are fixing.

### Adapter Contract Suite

`test/adapters/<adapter>/index.contract.test.ts` runs each built-in adapter
through the same scenarios on one fixture, `test/fixtures/contract/`. A scenario
checks what the adapter contract in `types/adapter/` promises, not what one
adapter happens to do. The scenarios live in
`test/helpers/describe-adapter-contract.ts`:

- dry run coverage by test name, for tests and for test files;
- verdicts equal to plain runs of the test runner with each mutant applied by
  hand, also in fast mode (adapters with `batch`) and with parallel units
  (adapters with `parallelUnits`);
- units of one test file never at the same time without parallel units;
- a saved dry run reused only with the same options of the adapter;
- a load error, a failed suite hook, a suite hook past its own timeout, a test
  within its own timeout in the dry run, an endless loop, a process crash and a
  one-off kill from outside;
- setup files listed by `listTestFiles` and never mutated;
- an aborted run that ends soon and leaves no process or `mootant-*` directory,
  except on Windows and in worker threads, where the suite cannot tell the
  processes of the run.

The fixture has one `src/`, one `lib/` and a folder of equivalent tests per test
runner, with the same test and suite names. Each run of mootant happens once per
test file, on its own copy (the runs that reuse a dry run share one), and the
scenarios read its results and what the adapter reported through the public
contract.

When an adapter breaks the contract in a known way, its test file passes the
scenario to `describeAdapterContract` as a divergence, with a reference: a bug,
a plan step or the contract field it breaks. The scenario then becomes
`it.fails`, and a plain test next to it pins what the adapter does today, so a
run that never reaches a verdict does not pass as the known divergence. Once the
adapter keeps the contract, `it.fails` fails: remove the divergence.

To add an adapter:

1. Add a folder of tests to `test/fixtures/contract/` with the same test files,
   test names, suite names and timeouts as the other folders, a setup file at
   `test/setup.js` and a default test timeout of 1 second.
2. Add `test/adapters/<adapter>/index.contract.test.ts` with one `describe`
   named after the factory of the adapter. It calls `describeAdapterContract`
   with the folder, the packages the copies link to, how to create the adapter,
   also with options that run one test file, and how a plain run of the test
   runner goes.
3. Run the file alone:
   `pnpm exec vitest --run test/adapters/<adapter>/index.contract.test.ts`. Fix
   each failing scenario in the adapter, or add it as a divergence with a
   reference.
4. Make sure CI runs the file. Files in `test/adapters/<adapter>/` run in the
   shard of the adapter in `.github/workflows/test.yml`; a file that runs on
   each major version of its test runner goes into `PER_JEST_VERSION` or
   `PER_MOCHA_VERSION` in `vitest.config.ts`.

Keep the scenarios few: each one runs a real test runner.

### Bench

`pnpm bench <base> [head]` builds two commits and compares their speed and
results. It takes about a minute and a half. Both builds get the same commands:
a short and a long `list`, a cold and a warm run in a project of 1,000 files,
and a run of three mutants on Jest, Mocha, Node Test and Vitest.

```bash
pnpm bench v0.7.0                     # A release against HEAD
pnpm bench HEAD "$(git stash create)" # HEAD against your uncommitted changes
```

`git stash create` leaves out untracked files, so `git add` new ones first.

- **Speed**: each command runs once to warm up and then in seven pairs, one run
  of each build. The bench warns when the median pair is more than 5% and more
  than 10 ms slower and at least six pairs are slower. A warning does not fail
  the bench. Close other programs, never run two benches at once, and repeat the
  bench on the same machine before you act on a few percent.
- **Results**: other mutants, verdicts, causes or numbers of test runs fail the
  bench unless `scripts/bench/expected.json` lists them. When your change means
  them, add the differences from the report to that file. Entries of changes
  that are already on main can go.

A command that one of the builds cannot run, as an old release without the
adapter, is named in the report and fails the bench. The others are still
compared.

CI runs the bench on pushes to main and on pull requests, apart from the tests,
so a release does not wait for it. To compare any two commits there, run the
Bench workflow by hand. Such a run stays green whatever it finds, so read its
report.

## Code Style

### TypeScript

- Use `let` for variables; `const` only for true constants such as
  `KEBAB_CASE_PATTERN`
- One exported function per file, named after the file
- Put shared types in a subfolder of `types/`, one per file; types used by one
  adapter only go in its own `types/` folder
- Prefer early returns
- Use meaningful variable names
- Add JSDoc comments to functions, types and their fields

### Formatting

- 2 spaces for indentation
- No semicolons
- Single quotes for strings
- Trailing commas in multiline structures
- Max line length: 80 characters

### File Naming

- Kebab case for files: `get-comparison-plan.ts`

## Security

Report vulnerabilities through a
[private vulnerability report](https://github.com/mootantjs/mootant/security).
Do not publish the details in a public issue. Allow time for a patch before
disclosure.

## Tips

- Commit messages follow Conventional Commits. A commit-msg hook is configured
  via `simple-git-hooks`. To enable hooks locally after install, run:
  `pnpm exec simple-git-hooks`.
- Use `pnpm` v12 to ensure script features like regex runs (e.g.
  `pnpm run /^test:/`).
