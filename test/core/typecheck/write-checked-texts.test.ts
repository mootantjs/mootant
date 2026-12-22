import { describe, expect, it } from 'vitest'

import type { Mutant } from '../../../types/mutant/mutant'

import { writeCheckedTexts } from '../../../core/typecheck/write-checked-texts'
import { createMutant } from '../../helpers/create-mutant'

/**
 * Places of a file without statement starts or quoted attribute values.
 */
const NO_PLACES = {
  statementStarts: new Map<number, string>(),
  jsxBraceStarts: new Set<number>(),
}

/**
 * Builds a mutant that replaces the first occurrence of a fragment.
 *
 * @param source - Text of the file.
 * @param fragment - Text it replaces.
 * @param fields - Its replacement and the fields that differ from an expression
 *   mutant.
 * @returns The mutant.
 */
function replace(
  source: string,
  fragment: string,
  fields: Pick<Mutant, 'replacement'> & Partial<Mutant>,
): Mutant {
  let start = source.indexOf(fragment)
  return createMutant({ end: start + fragment.length, start, ...fields })
}

describe('writeCheckedTexts', () => {
  it('writes an expression in parentheses as tested and as it is as shown', () => {
    let source = 'let total = a && b && c\n'
    let mutant = replace(source, 'a && b', { replacement: 'a || b' })

    expect(writeCheckedTexts(source, mutant, NO_PLACES)).toStrictEqual({
      tested: 'let total = (a || b) && c\n',
      shown: 'let total = a || b && c\n',
    })
  })

  it('keeps a shown expression apart from the tokens around it', () => {
    let source = 'function f() {\n  return!flag\n}\n'
    let mutant = replace(source, '!flag', { replacement: 'true' })

    expect(writeCheckedTexts(source, mutant, NO_PLACES)).toStrictEqual({
      tested: 'function f() {\n  return(true)\n}\n',
      shown: 'function f() {\n  return true\n}\n',
    })
  })

  it('keeps the guard of a statement start in both forms', () => {
    let source = 'let a = b\nc.d()\n'
    let mutant = replace(source, 'c.d()', { replacement: 'c.e()' })
    let places = {
      statementStarts: new Map([[mutant.start, ';']]),
      jsxBraceStarts: new Set<number>(),
    }

    expect(writeCheckedTexts(source, mutant, places)).toStrictEqual({
      tested: 'let a = b\n;(c.e())\n',
      shown: 'let a = b\n;c.e()\n',
    })
  })

  it('writes braces in place of a quoted JSX attribute value', () => {
    let source = 'let view = <Button size="large" />\n'
    let mutant = replace(source, '"large"', { replacement: '""' })
    let places = {
      statementStarts: new Map<number, string>(),
      jsxBraceStarts: new Set([mutant.start]),
    }

    expect(writeCheckedTexts(source, mutant, places)).toStrictEqual({
      tested: 'let view = <Button size={("")} />\n',
      shown: 'let view = <Button size={""} />\n',
    })
  })

  it('writes braces around an element among JSX children', () => {
    let source = 'let view = <Form>Email: <Field name="email" /></Form>\n'
    let mutant = replace(source, '<Field name="email" />', {
      replacement: '<Field />',
    })
    let places = {
      statementStarts: new Map<number, string>(),
      jsxBraceStarts: new Set([mutant.start]),
    }

    expect(writeCheckedTexts(source, mutant, places)).toStrictEqual({
      tested: 'let view = <Form>Email: {(<Field />)}</Form>\n',
      shown: 'let view = <Form>Email: {<Field />}</Form>\n',
    })
  })

  it('writes a block in braces in both forms', () => {
    let source = 'function f() {\n  return 1\n}\n'
    let mutant = replace(source, 'return 1', { replacement: '', kind: 'block' })

    expect(writeCheckedTexts(source, mutant, NO_PLACES)).toStrictEqual({
      tested: 'function f() {\n  {}\n}\n',
      shown: 'function f() {\n  {}\n}\n',
    })
  })

  it('writes the removal of an element as it is in both forms', () => {
    let source = 'let pair = [1, 2]\n'
    let mutant = replace(source, '[1, 2]', {
      replacement: '[1]',
      kind: 'element',
    })

    expect(writeCheckedTexts(source, mutant, NO_PLACES)).toStrictEqual({
      tested: 'let pair = [1]\n',
      shown: 'let pair = [1]\n',
    })
  })
})
