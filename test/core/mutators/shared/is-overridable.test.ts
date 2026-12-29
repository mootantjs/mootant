import { describe, expect, it } from 'vitest'

import { isOverridable } from '../../../../core/mutators/shared/is-overridable'
import { createTestContext } from '../../../helpers/create-test-context'

describe('isOverridable', () => {
  it.each(['link', 'public link', 'protected link', "'link'"])(
    'accepts the method %s',
    method => {
      let { context, find } = createTestContext(`class A { ${method}() {} }`)

      expect(isOverridable(find('FunctionExpression'), context)).toBe(true)
    },
  )

  it.each(['private link', '#link'])('refuses the method %s', method => {
    let { context, find } = createTestContext(`class A { ${method}() {} }`)

    expect(isOverridable(find('FunctionExpression'), context)).toBe(false)
  })

  it('refuses a function that is not a method', () => {
    let { context, find } = createTestContext('let link = function () {}')

    expect(isOverridable(find('FunctionExpression'), context)).toBe(false)
  })
})
