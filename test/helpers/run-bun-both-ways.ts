import { writeFile, readFile, readdir } from 'node:fs/promises'
import path from 'node:path'

import type { runMutants } from '../../core/run-mutants'

import { bunAdapter } from '../../adapters/bun/index'
import { getBunBinary } from './get-bun-binary'
import { runBothWays } from './run-both-ways'
import { runOnCopies } from './run-on-copies'
import { runByHand } from './run-by-hand'

/**
 * Name of a test file of the fixtures.
 */
const TEST_FILE = /\.test\.\w+$/u

/**
 * A failure in Bun's JUnit report.
 */
const FAILURE = /<(?:error|failure)\b/u

/**
 * Milliseconds that one test file of the fixtures may take by hand.
 */
const LIMIT = 5000

/**
 * Runs the mutants of a copy of a Bun fixture with mootant and by hand. The run
 * by hand is the command of the project's own test script, a plain `bun test`
 * with its flags, on one test file at a time: on `test/<name>.test.<ext>` for
 * the source file `src/<name>.<ext>`, and on every test file for a source file
 * that the setup file loads. It reads nothing from the adapter. A mutant is
 * killed by hand when for one of the files the JUnit report of Bun names a
 * failure or is not whole, or Bun ends with another code than 0, and ends as
 * `Timeout` when a run does not end, each only when a second run ends in the
 * same way. A source file without a test file fails the run, as its mutants
 * would all survive by hand. The caller clears the variables that must not
 * reach Bun for both runs (`clearVariables` of `createBunScope`).
 *
 * @param root - Root of the copy of the fixture.
 * @param shared - Names of the source files that the setup file loads, without
 *   their extensions.
 * @returns Mootant's run, whether every test file passed by hand without a
 *   mutant, and a row per mutant: its description, its verdict reduced by
 *   `classifyVerdict` and its verdict by hand.
 */
export async function runBunBothWays(
  root: string,
  shared: readonly string[],
): Promise<{
  rows: { reference: string; verdict: string; mutant: string }[]
  result: Awaited<ReturnType<typeof runMutants>>
  original: boolean
}> {
  let entries = await readdir(path.join(root, 'test'))
  let tests = entries.filter(name => TEST_FILE.test(name))
  let { scripts } = JSON.parse(
    await readFile(path.join(root, 'package.json'), 'utf8'),
  ) as { scripts: { test: string } }
  let [, ...words] = scripts.test.split(' ')
  return runBothWays(root, {
    reference: async mutants => {
      let { original, verdicts } = await runOnCopies(
        root,
        mutants,
        (copy, mutant) => {
          let { name } = path.parse(mutant?.file ?? '')
          let files = tests.filter(
            test =>
              mutant === null ||
              shared.includes(name) ||
              test.startsWith(`${name}.`),
          )
          if (files.length === 0) {
            throw new Error(`No test file for src/${name}`)
          }
          return judgeFiles(copy, words, files)
        },
      )
      return { original: original === 'survived', verdicts }
    },
    adapter: bunAdapter(),
  })
}

/**
 * Runs one test file.
 *
 * @param root - Root of the copy.
 * @param words - Words of the test script after `bun`.
 * @param file - Name of the test file in `test`.
 * @returns How it ended.
 */
async function runFile(
  root: string,
  words: string[],
  file: string,
): Promise<string> {
  let report = path.join(root, 'report.xml')
  await writeFile(report, '')
  let code = await runByHand(
    root,
    [
      getBunBinary(),
      ...words,
      '--reporter=junit',
      `--reporter-outfile=${report}`,
      path.join(root, 'test', file),
    ],
    { timeout: LIMIT },
  )
  if (code === 'Timeout') {
    return code
  }
  let text = await readFile(report, 'utf8')
  return (
      code === 0 &&
        text.trimEnd().endsWith('</testsuites>') &&
        !FAILURE.test(text)
    ) ?
      'survived'
    : 'killed'
}

/**
 * Runs one test file, and once more when it does not pass.
 *
 * @param root - Root of the copy.
 * @param words - Words of the test script after `bun`.
 * @param file - Name of the test file in `test`.
 * @returns How it ended; `survived` when the two runs differ.
 */
async function judgeFile(
  root: string,
  words: string[],
  file: string,
): Promise<string> {
  let first = await runFile(root, words, file)
  let again = first === 'survived' ? first : await runFile(root, words, file)
  return first === again ? first : 'survived'
}

/**
 * Runs test files one after another until one of them kills.
 *
 * @param root - Root of the copy.
 * @param words - Words of the test script after `bun`.
 * @param files - Names of the test files in `test`.
 * @returns Verdict of the first file that does not pass, twice; `survived`
 *   without one.
 */
async function judgeFiles(
  root: string,
  words: string[],
  files: string[],
): Promise<string> {
  for await (let verdict of runFiles(root, words, files)) {
    if (verdict !== 'survived') {
      return verdict
    }
  }
  return 'survived'
}

/**
 * Judges test files one after another.
 *
 * @param root - Root of the copy.
 * @param words - Words of the test script after `bun`.
 * @param files - Names of the test files in `test`.
 * @yields {string} How each file ended.
 */
async function* runFiles(
  root: string,
  words: string[],
  files: string[],
): AsyncGenerator<string> {
  for (let file of files) {
    yield judgeFile(root, words, file)
  }
}
