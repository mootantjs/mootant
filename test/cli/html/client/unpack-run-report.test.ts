import { describe, expect, it } from 'vitest'

import { unpackRunReport } from '../../../../cli/html/client/unpack-run-report'
import { buildRunReport } from '../../../../cli/report/build-run-report'
import { buildHtmlReport } from '../../../../cli/html/build-html-report'
import { createRunResult } from '../../../helpers/create-run-result'
import { version } from '../../../../package.json'

describe('unpackRunReport', () => {
  it('keeps the mark of parallel units only when they were on', () => {
    let result = createRunResult()
    let options = {
      command: 'mootant run src --report mootant.html',
      date: '2026-10-27T10:05:00.000Z',
      recheck: 'mootant run src',
      version: '1.2.3',
      project: 'cart',
      idLength: 4,
    }

    expect(
      unpackRunReport(buildHtmlReport(result, options)),
    ).not.toHaveProperty('parallelUnits')

    result.parallelUnits = true
    let report = buildHtmlReport(result, options)

    expect(report.meta.parallelUnits).toBe(true)
    expect(unpackRunReport(report).parallelUnits).toBe(true)
  })

  it('rebuilds the run report the data was packed from', () => {
    let result = createRunResult()
    let [file] = result.files
    let [killed, timeout, survived] = file!.mutants
    killed!.focus = {
      start: killed!.start + 1,
      end: killed!.start + 3,
      text: '',
    }
    timeout!.kind = 'block'
    survived!.kind = 'property'
    survived!.scope = 'fits'
    result.results[0]!.killedIn = '/repo/test/other.test.ts'
    result.results[0]!.cached = true
    result.plugins = { acme: '2.0.1', bare: null }
    result.filteredById = true
    result.incremental = true
    let start = file!.source!.indexOf('size < limit')
    let end = start + 'size < limit'.length
    file!.skipped = [
      {
        by: { mutator: 'comparison-operator', id: 'survived0001', start },
        focus: { start: start + 5, end: start + 6, text: '<=' },
        reason: 'a lower bound makes it impossible',
        mutator: 'comparison-operator',
        replacement: 'size <= limit',
        category: 'equivalent',
        file: 'src/cart.ts',
        rule: 'lower-bound',
        kind: 'expression',
        heuristic: true,
        start,
        end,
      },
      {
        by: { mutator: 'logical-operator', start: start + 7, id: null },
        reason: 'another mutant makes the same change',
        replacement: `${'size'.repeat(20)} < limit`,
        mutator: 'comparison-operator',
        category: 'duplicate',
        file: 'src/cart.ts',
        rule: 'duplicate',
        heuristic: false,
        kind: null,
        start,
        end,
      },
      {
        mutator: 'comparison-operator',
        reason: 'it changes nothing',
        category: 'equivalent',
        replacement: 'size',
        file: 'src/cart.ts',
        heuristic: false,
        rule: 'O8',
        kind: null,
        by: null,
        start,
        end,
      },
    ]
    result.files.push({
      absolute: '/repo/src/broken.ts',
      file: 'src/broken.ts',
      diagnostics: [],
      parsed: false,
      source: null,
      skipped: [],
      mutants: [],
    })
    let report = buildHtmlReport(result, {
      command: 'mootant run src --report mootant.html',
      date: '2026-10-27T10:05:00.000Z',
      recheck: 'mootant run src',
      project: 'cart',
      idLength: 4,
      version,
    })

    expect(report.meta.filteredById).toBe(true)
    expect(report.meta.incremental).toBe(true)
    expect(report.mutants[0]).toMatchObject({ killedBy: 1, killedIn: 1 })
    expect(unpackRunReport(report)).toStrictEqual(
      buildRunReport(result, {
        recheck: 'mootant run src',
        skipped: true,
        all: true,
      }),
    )
  })

  it('names no test but the test file for a kill by a test that the dry run did not have, as the run report does', () => {
    let result = createRunResult()
    result.results[0]!.killedBy = 'renamed'
    let unpacked = unpackRunReport(
      buildHtmlReport(result, {
        command: 'mootant run src --report mootant.html',
        date: '2026-10-27T10:05:00.000Z',
        recheck: 'mootant run src',
        project: 'cart',
        idLength: 4,
        version,
      }),
    )

    expect(unpacked.mutants[0]).toMatchObject({
      killedIn: 'test/cart.test.ts',
      cause: 'assertion',
      status: 'Killed',
      killedBy: null,
    })
    expect(unpacked).toStrictEqual(
      buildRunReport(result, {
        recheck: 'mootant run src',
        skipped: true,
        all: true,
      }),
    )
  })

  it('shows the lines of a focus that the replacement amounts to', () => {
    let result = createRunResult()
    let [file] = result.files
    let source = file!.source!
    let start = source.indexOf('export function fits')
    let end = source.indexOf('}', start) + 1
    let focus = {
      end: source.indexOf('size < limit') + 'size < limit'.length,
      start: source.indexOf('size < limit'),
      text: 'size <= limit',
    }
    Object.assign(file!.mutants[2]!, {
      replacement: `${source.slice(start, focus.start)}${focus.text}${source.slice(focus.end, end)}`,
      start,
      focus,
      end,
    })
    let unpacked = unpackRunReport(
      buildHtmlReport(result, {
        command: 'mootant run src --report mootant.html',
        date: '2026-10-27T10:05:00.000Z',
        recheck: 'mootant run src',
        project: 'cart',
        idLength: 4,
        version,
      }),
    )

    expect(
      unpacked.mutants.find(mutant => mutant.id === 'survived0001'),
    ).toMatchObject({
      after: ['  return size <= limit'],
      before: ['  return size < limit'],
      endLine: 5,
      line: 3,
    })
    expect(unpacked).toStrictEqual(
      buildRunReport(result, {
        recheck: 'mootant run src',
        skipped: true,
        all: true,
      }),
    )
  })
})
