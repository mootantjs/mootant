import { describe, expect, it } from 'vitest'

import type { TemplateExpression } from '../../../types/source/template-expression'

import { createDeclarationCheck } from '../../../core/syntax/create-declaration-check'
import { getMemberRoot } from '../../../core/syntax/get-member-root'
import { createTestFile } from '../../helpers/create-test-file'

/**
 * Checks whether the name at the root of the callee of a call is declared.
 *
 * @param source - Text of the program.
 * @param text - Text of the call.
 * @param expressions - Template code of the program, or null for a script.
 * @returns Whether the check reads the name as declared.
 */
function check(
  source: string,
  text: string,
  expressions: readonly TemplateExpression[] | null = null,
): boolean {
  let { sourceCode, find, tree } = createTestFile(source)
  let { callee } = find('CallExpression', text)
  return createDeclarationCheck(
    tree,
    sourceCode,
    expressions,
  )(getMemberRoot(callee))
}

describe('createDeclarationCheck', () => {
  it.each([
    ['function watch($effect) { $effect(sync) }', '$effect(sync)'],
    ['let $state = load()\n$state.snapshot(a)', '$state.snapshot(a)'],
    ["import { $effect } from './effect'\n$effect(sync)", '$effect(sync)'],
    [
      'function $state<T>(value: T): T\nfunction $state(value) { return value }\n$state(0)',
      '$state(0)',
    ],
  ])('reads a name that code declares in %s', (source, text) => {
    expect(check(source, text)).toBe(true)
  })

  it.each([
    ['$effect(sync)', '$effect(sync)'],
    ['declare function $state<T>(value: T): T\n$state(0)', '$state(0)'],
    ['declare const $effect: Rune\n$effect(sync)', '$effect(sync)'],
    ['export declare let $inspect: Rune\n$inspect(a)', '$inspect(a)'],
    ['declare class $state {}\n$state(0)', '$state(0)'],
  ])('reads no declaration of the name in %s', (source, text) => {
    expect(check(source, text)).toBe(false)
  })

  it('reads a name that a block of a template declares around it', () => {
    let source = '$effect(1, 2); $inspect(a)'
    let expressions: TemplateExpression[] = [
      { declared: ['$effect'], wrap: 'value', start: 0, end: 13 },
      { wrap: 'value', start: 15, end: 26 },
    ]

    expect(check(source, '$effect(1, 2)', expressions)).toBe(true)
    expect(check(source, '$inspect(a)', expressions)).toBe(false)
    expect(check(source, '$effect(1, 2)', expressions.slice(1))).toBe(false)
  })

  it('reads no declaration of a node that is not a name', () => {
    let { sourceCode, find, tree } = createTestFile('this.run()')
    let isDeclared = createDeclarationCheck(tree, sourceCode, [
      { declared: ['$effect'], wrap: 'value', start: 0, end: 10 },
    ])

    expect(isDeclared(find('ThisExpression'))).toBe(false)
  })
})
