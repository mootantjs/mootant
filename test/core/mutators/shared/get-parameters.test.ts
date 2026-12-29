import { describe, expect, it } from 'vitest'

import { getParameters } from '../../../../core/mutators/shared/get-parameters'
import { createTestContext } from '../../../helpers/create-test-context'

/**
 * Lists the parameters of the function that a snippet declares.
 *
 * @param source - Text of the snippet.
 * @returns Texts of the parameters.
 */
function readParameters(source: string): string[] {
  let { context, find } = createTestContext(source)
  return getParameters(find('FunctionDeclaration')).map(parameter =>
    context.sourceCode.getText(parameter),
  )
}

describe('getParameters', () => {
  it('lists every parameter that takes an argument', () => {
    expect(
      readParameters('function f(a: A, { b }: B, c = 1, ...rest: D[]) {}'),
    ).toStrictEqual(['a: A', '{ b }: B', 'c = 1', '...rest: D[]'])
  })

  it('leaves out the type of this', () => {
    expect(readParameters('function f(this: App, a: A) {}')).toStrictEqual([
      'a: A',
    ])
  })
})
