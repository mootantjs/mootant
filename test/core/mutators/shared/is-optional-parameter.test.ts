import type { ParamPattern } from 'oxc-parser'

import { describe, expect, it } from 'vitest'

import { isOptionalParameter } from '../../../../core/mutators/shared/is-optional-parameter'
import { createTestContext } from '../../../helpers/create-test-context'

/**
 * Reads the only parameter of a function.
 *
 * @param parameter - Text of the parameter.
 * @returns Its node.
 */
function readParameter(parameter: string): ParamPattern {
  let { find } = createTestContext(`function f(${parameter}) {}`)
  return find('FunctionDeclaration').params[0]!
}

describe('isOptionalParameter', () => {
  it.each(['a?: string', 'a = 1', 'a: string = b', '{ a }: A = {}'])(
    'accepts %s',
    parameter => {
      expect(isOptionalParameter(readParameter(parameter))).toBe(true)
    },
  )

  it.each([
    'a',
    'a: string',
    'a: string | undefined',
    '{ a }: A',
    '[a]: A',
    '...a: string[]',
  ])('refuses %s', parameter => {
    expect(isOptionalParameter(readParameter(parameter))).toBe(false)
  })
})
