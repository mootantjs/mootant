import { describe, expect, it } from 'vitest'

import { listMutants } from '../../../core/testing/list-mutants'
import * as testing from '../../../core/testing/index'

describe('listMutants', () => {
  it('exports listMutants', () => {
    expect({ ...testing }).toStrictEqual({ listMutants })
  })
})
