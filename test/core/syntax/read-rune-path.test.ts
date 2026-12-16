import { describe, expect, it } from 'vitest'

import { createDeclarationCheck } from '../../../core/syntax/create-declaration-check'
import { readRunePath } from '../../../core/syntax/read-rune-path'
import { createTestFile } from '../../helpers/create-test-file'

describe('readRunePath', () => {
  it.each([
    ['$effect.pre(sync)', '$effect.pre(sync)', '$effect.pre'],
    ['$inspect(a).with(log)', '$inspect(a)', '$inspect'],
    ["$state['snapshot'](a)", "$state['snapshot'](a)", '$state.snapshot'],
    ['($effect as any)(sync)', '($effect as any)(sync)', '$effect'],
    ['this.run()', 'this.run()', 'this.run'],
    ['declare const $effect: Rune\n$effect(sync)', '$effect(sync)', '$effect'],
  ])('reads the rune of %s', (source, text, path) => {
    let { sourceCode, find, tree } = createTestFile(source)
    let isDeclared = createDeclarationCheck(tree, sourceCode, null)

    expect(readRunePath(find('CallExpression', text), isDeclared)).toBe(path)
  })

  it.each([
    ['function watch($effect) { $effect(sync) }', '$effect(sync)'],
    ['let $state = load()\n$state.snapshot(a)', '$state.snapshot(a)'],
    ['$inspect(a).with(log)', '$inspect(a).with(log)'],
    ['runes[name](a)', 'runes[name](a)'],
  ])('reads no rune in %s', (source, text) => {
    let { sourceCode, find, tree } = createTestFile(source)
    let isDeclared = createDeclarationCheck(tree, sourceCode, null)

    expect(readRunePath(find('CallExpression', text), isDeclared)).toBeNull()
  })
})
