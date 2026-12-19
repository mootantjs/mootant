import { readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'

/**
 * Exact offsets of one change in a disposable fixture's source.
 */
interface Change {
  replacement: string
  killedIn: string | null
  original: string
  status: string
  start: number
  file: string
  end: number
  id: string
}

/**
 * Run from probe/, passing a verbose Mootant report followed by the project's
 * ordinary test command. Only for these deterministic, single-failure fixtures.
 * A runner startup error must not be interpreted as a kill.
 */
let [report, executable, ...args] = process.argv.slice(2)
assert(report && executable)
let { mutants } = JSON.parse(readFileSync(report, 'utf8')) as {
  mutants: Change[]
}
assert(mutants.length > 0)
for (let mutant of [null, ...mutants, null]) {
  let source = ''
  if (mutant) {
    assert(
      /^(?:packages\/(?:app|audit)\/)?src\/(?:add\.cjs|is-positive\.[jt]s)$/u.test(
        mutant.file,
      ),
    )
    source = readFileSync(mutant.file, 'utf8')
    assert.equal(source.slice(mutant.start, mutant.end), mutant.original)
  }
  try {
    if (mutant) {
      writeFileSync(
        mutant.file,
        source.slice(0, mutant.start) +
          mutant.replacement +
          source.slice(mutant.end),
      )
    }
    let result = spawnSync(executable, args, {
      env: { ...process.env, NO_COLOR: '1' },
      encoding: 'utf8',
      timeout: 60_000,
    })
    let text = result.stdout + result.stderr
    assert.equal(result.error, undefined, text)
    let cause = text.match(/AssertionError|add is not a function/u)?.[0] ?? null
    let expected = mutant?.status === 'Killed' ? 1 : 0
    let killedIn = mutant?.killedIn ?? null
    let pathInLog = killedIn?.replace(/^packages\/([^/]+)\//u, '|$1| ') ?? null
    console.info(
      JSON.stringify({
        id: mutant?.id ?? null,
        switched: mutant?.status ?? 'baseline',
        exit: result.status,
        file: mutant?.file ?? null,
        replacement: mutant?.replacement ?? null,
        killedIn,
        fileInLog: pathInLog === null ? null : text.includes(pathInLog),
        cause,
      }),
    )
    assert.equal(result.status, expected, text)
    if (mutant) {
      assert(mutant.status === 'Killed' || mutant.status === 'Survived')
    }
    if (expected === 1) {
      assert(cause && pathInLog && text.includes(pathInLog), text)
    }
  } finally {
    if (mutant) {
      writeFileSync(mutant.file, source)
    }
  }
}
