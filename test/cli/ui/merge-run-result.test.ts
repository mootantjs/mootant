import { describe, expect, it } from 'vitest'

import type { FileMutants } from '../../../types/mutant/file-mutants'
import type { MutantResult } from '../../../types/run/mutant-result'
import type { Diagnostic } from '../../../types/mutant/diagnostic'
import type { RunResult } from '../../../types/run/run-result'
import type { DryTest } from '../../../types/adapter/dry-test'

import { mergeRunResult } from '../../../cli/ui/merge-run-result'
import { createRunResult } from '../../helpers/create-run-result'
import { createMutant } from '../../helpers/create-mutant'

/**
 * Builds a result of the project `/repo` with no tests, costs or diagnostics.
 *
 * @param files - Its files.
 * @param results - Its verdicts.
 * @param fields - Other fields that differ.
 * @returns Result of a run.
 */
function createResult(
  files: FileMutants[],
  results: MutantResult[],
  fields: Partial<RunResult> = {},
): RunResult {
  return {
    ...createRunResult(),
    listedIds: files.flatMap(file => file.mutants.map(mutant => mutant.id)),
    diagnostics: [],
    staticCost: [],
    tests: [],
    results,
    files,
    ...fields,
  }
}

/**
 * Builds the verdict of a mutant of a file.
 *
 * @param file - File of the mutant, as `createFile` built it.
 * @param id - Id of the mutant.
 * @param fields - Fields that differ from a survivor that no test covers.
 * @returns Verdict of the mutant.
 */
function createVerdict(
  file: FileMutants,
  id: string,
  fields: Partial<MutantResult> = {},
): MutantResult {
  return {
    ...createRunResult().results[0]!,
    mutant: file.mutants.find(mutant => mutant.id === id)!,
    status: 'Survived',
    killedBy: null,
    coveredBy: [],
    ...fields,
  }
}

/**
 * Builds a file of the project `/repo` with one mutant per id.
 *
 * @param file - Path of the file from the root.
 * @param ids - Ids of its mutants, in their order.
 * @param source - Text of the file.
 * @returns File with its mutants.
 */
function createFile(
  file: string,
  ids: string[],
  source = `// ${file}`,
): FileMutants {
  return {
    mutants: ids.map(id => createMutant({ start: 0, end: 1, file, id })),
    absolute: `/repo/${file}`,
    diagnostics: [],
    parsed: true,
    skipped: [],
    source,
    file,
  }
}

/**
 * Builds a diagnostic.
 *
 * @param file - File it is about, or null for the run as a whole.
 * @param message - What it tells.
 * @returns Warning about the file.
 */
function createDiagnostic(file: string | null, message: string): Diagnostic {
  return {
    code: 'config-overridden',
    severity: 'warning',
    column: null,
    line: null,
    message,
    file,
  }
}

/**
 * Builds a test the dry run saw.
 *
 * @param id - Its id.
 * @param name - Its name.
 * @returns Test of `test/a.test.ts`.
 */
function createTest(id: string, name = id): DryTest {
  return { ...createRunResult().tests[1]!, name, id }
}

describe('mergeRunResult', () => {
  it('replaces every file under the folders and files of a run, drops those it no longer lists, and orders the verdicts by file and mutant', () => {
    let a = createFile('src/a.ts', ['a1', 'a2'])
    let b = createFile('src/b.ts', ['b1'])
    let library = createFile('lib/c.ts', ['c1'])
    let near = createFile('src-old/d.ts', ['d1'])
    let session = createResult(
      [library, a, b, near],
      [
        createVerdict(library, 'c1'),
        createVerdict(a, 'a1'),
        createVerdict(a, 'a2'),
        createVerdict(b, 'b1'),
        createVerdict(near, 'd1'),
      ],
    )
    let next = createFile('src/a.ts', ['a3', 'a1'], '// changed')
    let run = createResult(
      [next],
      [
        createVerdict(next, 'a3', { status: 'Killed' }),
        createVerdict(next, 'a1', { status: 'Killed' }),
      ],
    )

    let merged = mergeRunResult(session, run, ['/repo/src'])

    expect(merged.files).toStrictEqual([library, near, next])
    expect(merged.results).toStrictEqual([
      session.results[0],
      session.results[4],
      run.results[0],
      run.results[1],
    ])
  })

  it('keeps the file of an unchanged mutant with its other verdicts and replaces the verdict a run of single mutants decided', () => {
    let a = createFile('src/a.ts', ['a1', 'a2', 'a3'])
    let session = createResult(
      [a],
      [createVerdict(a, 'a1'), createVerdict(a, 'a2'), createVerdict(a, 'a3')],
    )
    let picked = createFile('src/a.ts', ['a2'])
    let run = createResult(
      [picked],
      [createVerdict(picked, 'a2', { status: 'Killed' })],
      { listedIds: ['a1', 'a2', 'a3'] },
    )

    let merged = mergeRunResult(session, run, null)

    expect(merged.files).toStrictEqual([a])
    expect(merged.results).toStrictEqual([
      session.results[0],
      run.results[0],
      session.results[2],
    ])
  })

  it('adds the mutants of a run of single mutants to a file the session holds without them, in the order of the listing', () => {
    let listed = createFile('src/a.ts', [])
    let b = createFile('src/b.ts', ['b1'])
    let session = createResult([listed, b], [createVerdict(b, 'b1')])
    let order = { listedIds: ['b1', 'a1', 'a2', 'a3'] }
    let third = createFile('src/a.ts', ['a3'])
    let first = createFile('src/a.ts', ['a1'])
    let unlisted = createMutant({
      file: 'src/a.ts',
      id: 'a0',
      start: 0,
      end: 1,
    })

    let merged = mergeRunResult(
      session,
      createResult([third], [createVerdict(third, 'a3')], order),
      null,
    )
    merged = mergeRunResult(
      {
        ...merged,
        files: [
          {
            ...merged.files[0]!,
            mutants: [...merged.files[0]!.mutants, unlisted],
          },
          b,
        ],
      },
      createResult([first], [createVerdict(first, 'a1')], order),
      null,
    )

    expect(merged.files).toStrictEqual([
      { ...first, mutants: [...first.mutants, ...third.mutants, unlisted] },
      b,
    ])
    expect(merged.results.map(result => result.mutant.id)).toStrictEqual([
      'a1',
      'a3',
      'b1',
    ])
  })

  it('takes the copy of a run of single mutants for a file that changed and drops its other verdicts', () => {
    let a = createFile('src/a.ts', ['a1', 'a2'])
    let b = createFile('src/b.ts', ['b1'])
    let session = createResult(
      [a, b],
      [createVerdict(a, 'a1'), createVerdict(a, 'a2'), createVerdict(b, 'b1')],
    )
    let changed = createFile('src/a.ts', ['a2'], '// changed')
    let run = createResult(
      [changed],
      [createVerdict(changed, 'a2', { status: 'Killed' })],
    )

    let merged = mergeRunResult(session, run, null)

    expect(merged.files).toStrictEqual([changed, b])
    expect(merged.results).toStrictEqual([run.results[0], session.results[2]])
  })

  it('matches the tests of the session with those of the run by project, file and name, and keeps those that the verdicts name or the run had', () => {
    let a = createFile('src/a.ts', ['a1'])
    let b = createFile('src/b.ts', ['b1', 'b2'])
    let removes = createTest('v2', 'removes')
    let session = createResult(
      [a, b],
      [
        createVerdict(a, 'a1', { coveredBy: ['v3'] }),
        createVerdict(b, 'b1', { coveredBy: ['v1'] }),
        createVerdict(b, 'b2', {
          coveredBy: ['v2'],
          status: 'Killed',
          killedBy: 'v2',
        }),
      ],
      {
        tests: [createTest('v1', 'adds'), removes, createTest('v3', 'gone')],
      },
    )
    let inserted = createTest('v1', 'inserted')
    let adds = createTest('v2', 'adds')
    let again = createTest('v3', 'adds')
    let run = createResult([a], [createVerdict(a, 'a1')], {
      tests: [inserted, adds, again],
    })

    let merged = mergeRunResult(session, run, ['/repo/src/a.ts'])

    expect(merged.tests).toStrictEqual([
      { ...removes, id: 'v2~1' },
      inserted,
      adds,
      again,
    ])
    expect(
      merged.results.map(({ coveredBy, killedBy }) => ({
        coveredBy,
        killedBy,
      })),
    ).toStrictEqual([
      { killedBy: null, coveredBy: [] },
      { coveredBy: ['v2'], killedBy: null },
      { coveredBy: ['v2~1'], killedBy: 'v2~1' },
    ])
  })

  it('names no test for a kept kill by a test that the session did not have, even when the run has a test with its id', () => {
    let a = createFile('src/a.ts', ['a1'])
    let b = createFile('src/b.ts', ['b1'])
    let session = createResult(
      [a, b],
      [
        createVerdict(a, 'a1'),
        createVerdict(b, 'b1', { status: 'Killed', killedBy: 'v2' }),
      ],
      { tests: [createTest('v1', 'adds')] },
    )
    let run = createResult([a], [createVerdict(a, 'a1')], {
      tests: [createTest('v1', 'adds'), createTest('v2', 'inserted')],
    })

    let merged = mergeRunResult(session, run, ['/repo/src/a.ts'])

    expect(merged.results[1]).toStrictEqual({
      ...session.results[1],
      killedBy: null,
    })
    expect(merged.tests).toStrictEqual(run.tests)
  })

  it('keeps the costs of the files that stay, by duration and then by path, and none the run replaced without measuring', () => {
    let a = createFile('src/a.ts', ['a1'])
    let b = createFile('src/b.ts', ['b1'])
    let library = createFile('lib/c.ts', ['c1'])
    let session = createResult([a, b, library], [], {
      staticCost: [
        { file: 'src/a.ts', duration: 100, mutants: 1, units: 1 },
        { file: 'src/b.ts', duration: 50, mutants: 0, units: 1 },
        { file: 'lib/c.ts', duration: 50, mutants: 0, units: 2 },
        { file: 'src/gone.ts', duration: 70, mutants: 0, units: 1 },
      ],
    })
    let run = createResult([a], [], {
      staticCost: [{ file: 'src/a.ts', duration: 10, mutants: 0, units: 1 }],
    })

    expect(
      mergeRunResult(session, run, ['/repo/src/a.ts']).staticCost,
    ).toStrictEqual([
      session.staticCost[2],
      session.staticCost[1],
      run.staticCost[0],
    ])
    expect(
      mergeRunResult(session, createResult([a], []), ['/repo/src/a.ts'])
        .staticCost,
    ).toStrictEqual([session.staticCost[2], session.staticCost[1]])
    expect(
      mergeRunResult(session, createResult([a], []), null).staticCost,
    ).toStrictEqual([
      session.staticCost[0],
      session.staticCost[2],
      session.staticCost[1],
    ])
  })

  it('keeps the diagnostics of the files the run left alone and takes the rest from the run, once each', () => {
    let a = createFile('src/a.ts', ['a1'])
    let b = createFile('src/b.ts', ['b1'])
    let ofB = createDiagnostic('src/b.ts', 'b was left out')
    let session = createResult([a, b], [], {
      diagnostics: [
        createDiagnostic(null, 'the pool changed'),
        createDiagnostic('src/a.ts', 'a was left out'),
        ofB,
        createDiagnostic('src/gone.ts', 'gone was left out'),
      ],
    })
    let run = createResult([a], [], {
      diagnostics: [
        createDiagnostic(null, 'the pool changed again'),
        createDiagnostic('src/a.ts', 'a is still left out'),
        createDiagnostic('src/b.ts', 'b was left out'),
      ],
    })

    expect(
      mergeRunResult(session, run, ['/repo/src/a.ts']).diagnostics,
    ).toStrictEqual([ofB, run.diagnostics[0], run.diagnostics[1]])
  })

  it('gives a result of two configurations a hash of its own until nothing of the first one is left', () => {
    let a = createFile('src/a.ts', ['a1', 'a2'])
    let b = createFile('src/b.ts', ['b1'])
    let session = createResult(
      [a, b],
      [createVerdict(a, 'a1'), createVerdict(a, 'a2'), createVerdict(b, 'b1')],
      { configHash: 'before' },
    )
    let next = createFile('src/a.ts', ['a1', 'a2'])
    let picked = createFile('src/a.ts', ['a2'])
    let partial = createResult([next], [], { configHash: 'after' })
    let single = createResult([picked], [], { configHash: 'after' })
    let whole = createResult([next, createFile('src/b.ts', ['b1'])], [], {
      configHash: 'after',
    })

    let hashes = [
      mergeRunResult(session, partial, ['/repo/src/a.ts']),
      mergeRunResult(session, partial, ['/repo/src/a.ts']),
      mergeRunResult(session, single, null),
    ].map(merged => merged.configHash)
    let mixed = mergeRunResult(session, partial, ['/repo/src/a.ts'])

    let known = new Set([...hashes, 'before', 'after'])
    expect(known.size).toBe(5)
    expect(hashes[0]).toMatch(/^[\da-f]{64}$/u)
    expect(mergeRunResult(mixed, whole, ['/repo/src']).configHash).toBe('after')
  })

  it('keeps the hash of a configuration that did not change', () => {
    let a = createFile('src/a.ts', ['a1'])
    let b = createFile('src/b.ts', ['b1'])
    let session = createResult([a, b], [], { configHash: 'same' })
    let run = createResult([a], [], { configHash: 'same' })

    expect(mergeRunResult(session, run, ['/repo/src/a.ts']).configHash).toBe(
      'same',
    )
    expect(mergeRunResult(session, run, null).configHash).toBe('same')
  })

  it('counts as filtered by id once ids picked a run, until nothing of the earlier session is left', () => {
    let a = createFile('src/a.ts', ['a1', 'a2'])
    let b = createFile('src/b.ts', ['b1'])
    let session = createResult([a, b], [])
    let picked = createResult([createFile('src/a.ts', ['a2'])], [], {
      filteredById: true,
    })
    let partial = createResult([createFile('src/a.ts', ['a1', 'a2'])], [])
    let whole = createResult(
      [createFile('src/a.ts', ['a1', 'a2']), createFile('src/b.ts', ['b1'])],
      [],
    )

    let filtered = mergeRunResult(session, picked, null)

    expect(filtered.filteredById).toBe(true)
    expect(
      mergeRunResult(filtered, partial, ['/repo/src/a.ts']).filteredById,
    ).toBe(true)
    expect(mergeRunResult(filtered, whole, ['/repo/src']).filteredById).toBe(
      false,
    )
    expect(
      mergeRunResult(session, partial, ['/repo/src/a.ts']).filteredById,
    ).toBe(false)
  })

  it('counts as incremental once a run was, until nothing of the earlier session is left', () => {
    let a = createFile('src/a.ts', ['a1'])
    let b = createFile('src/b.ts', ['b1'])
    let session = createResult([a, b], [])
    let incremental = createResult([createFile('src/a.ts', ['a1'])], [], {
      incremental: true,
    })
    let partial = createResult([createFile('src/a.ts', ['a1'])], [])
    let whole = createResult(
      [createFile('src/a.ts', ['a1']), createFile('src/b.ts', ['b1'])],
      [],
    )

    let merged = mergeRunResult(session, incremental, ['/repo/src/a.ts'])

    expect(merged.incremental).toBe(true)
    expect(
      mergeRunResult(merged, partial, ['/repo/src/a.ts']).incremental,
    ).toBe(true)
    expect(mergeRunResult(merged, whole, ['/repo/src']).incremental).toBe(false)
    expect(
      mergeRunResult(session, partial, ['/repo/src/a.ts']).incremental,
    ).toBe(false)
  })

  it('takes the timings and the runner from the run, the revision of --since from the session, and every listed id of both', () => {
    let a = createFile('src/a.ts', ['a1'])
    let session = createResult([a], [], {
      since: { base: 'abc123', ref: 'main' },
      listedIds: ['a1', 'b1'],
    })
    let run = createResult([a], [], {
      timing: {
        typecheck: null,
        isolated: 2,
        batch: null,
        startup: 1,
        dryRun: 3,
        total: 6,
      },
      listedIds: ['a1', 'a2'],
      runnerVersion: '5.1.2',
      since: null,
    })

    let merged = mergeRunResult(session, run, ['/repo/src'])

    expect(merged).toMatchObject({
      listedIds: ['a1', 'b1', 'a2'],
      runnerVersion: '5.1.2',
      since: session.since,
      timing: run.timing,
    })
  })
})
