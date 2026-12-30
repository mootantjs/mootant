import type { Scenario } from './types/scenario'

/**
 * Arguments that make a run report every mutant with its evidence.
 */
const FULL_REPORT = ['--json', '--all', '--verbose', '--concurrency', '1']

/**
 * What the bench measures. The time of a short list is the start of Node and
 * the CLI, of a cold run the test processes, and of a warm run the walk over
 * the files of the project, so each has a budget of its own. The runs of the
 * test runners compare verdicts first of all.
 */
export const SCENARIOS: Scenario[] = [
  {
    command: ['list', 'core/git', '--json'],
    project: 'bench-sources',
    name: 'list core/git',
  },
  {
    command: ['list', 'core', '--json'],
    project: 'bench-sources',
    name: 'list core',
  },
  {
    command: ['run', 'src', ...FULL_REPORT],
    name: 'cold run, 1,000 files',
    project: 'bench-files',
    runner: 'node-test',
    cache: 'empty',
  },
  {
    command: ['run', 'src', ...FULL_REPORT],
    name: 'warm run, 1,000 files',
    project: 'bench-files',
    runner: 'node-test',
    cache: 'full',
  },
  ...['jest', 'mocha', 'node-test', 'vitest'].map(runner => ({
    command: ['run', 'src', '--no-cache', ...FULL_REPORT],
    project: `bench-${runner}`,
    name: runner,
    runner,
  })),
]
