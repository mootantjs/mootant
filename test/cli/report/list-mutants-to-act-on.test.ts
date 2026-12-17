import { describe, expect, it } from 'vitest'

import { listMutantsToActOn } from '../../../cli/report/list-mutants-to-act-on'
import { createRunReport } from '../../helpers/create-run-report'

describe('listMutantsToActOn', () => {
  it('lists the survivors, then the mutants without coverage, then the errors, each by location, as the text report does', () => {
    let report = createRunReport()
    let [killed, timeout, survivor, errored, uncovered, ignored, compile] =
      report.mutants
    report.mutants = [
      errored!,
      { ...uncovered!, id: 'uncovered002', file: 'src/b.ts' },
      { ...survivor!, id: 'survived0002', file: 'src/b.ts' },
      killed!,
      { ...uncovered!, id: 'uncovered003', column: 1 },
      timeout!,
      survivor!,
      ignored!,
      uncovered!,
      compile!,
    ]

    expect(listMutantsToActOn(report).map(mutant => mutant.id)).toStrictEqual([
      'survived0001',
      'survived0002',
      'uncovered003',
      'uncovered001',
      'uncovered002',
      'errored00001',
    ])
  })
})
