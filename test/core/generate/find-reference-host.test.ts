import { describe, expect, it } from 'vitest'

import { findReferenceHost } from '../../../core/generate/find-reference-host'
import { createTestFile } from '../../helpers/create-test-file'

/**
 * Finds the code to host whole when a text replaces the first `a || b` of a
 * snippet.
 *
 * @param code - Text of the snippet.
 * @param text - Text of the replacement.
 * @returns Source text of that code, or null.
 */
function findHost(code: string, text: string): string | null {
  let { parsed, find, tree } = createTestFile(code)
  let node = find('LogicalExpression', 'a || b')
  let host = findReferenceHost({ node, text }, { parsed, tree })
  return host && code.slice(host.start, host.end)
}

describe('findReferenceHost', () => {
  it.each([
    { code: 'x = (a || b)(c)', host: '(a || b)(c)' },
    { code: 'x = (a || b)`c`', host: '(a || b)`c`' },
    { code: 'x = ((a || b)! as F)<T>(c)', host: '((a || b)! as F)<T>(c)' },
    { code: 'x = [(a || b)(c).d]', host: '(a || b)(c)' },
    { code: 'x = (a || b)?.(c).d + e', host: '(a || b)?.(c).d' },
    { code: 'x = (a || b)(c)?.d', host: '(a || b)(c)' },
    { code: 'x = ((a || b)?.(c).d)(e)', host: '((a || b)?.(c).d)(e)' },
    { code: 'x = ((a || b)?.(c).d)`e`', host: '((a || b)?.(c).d)`e`' },
    { code: 'x = (a || b)(c)(d)', host: '(a || b)(c)' },
    { code: 'x = !delete (a || b)(c)', host: 'delete (a || b)(c)' },
    { host: 'delete (a || b)?.(c).d', code: 'delete (a || b)?.(c).d' },
  ])('hosts a member written in $code around $host', ({ code, host }) => {
    expect(findHost(code, 'o.m')).toBe(host)
  })

  it.each([
    'o.m',
    "o['m']",
    'o?.m',
    '(o.m)',
    '(o?.m)!',
    'o?.m!',
    'o.m as F',
    '<F>o.m',
    'this.m',
    'm',
    'eval',
  ])('hosts %s in place of a callee around the call', text => {
    expect(findHost('(a || b)(c)', text)).toBe('(a || b)(c)')
  })

  it.each(['o.m()', 'o?.m()', '(0, o.m)', 'o.m || m', '() => m', 'new M', '1'])(
    'leaves %s in place of a callee, which passes no object on',
    text => {
      expect(findHost('(a || b)(c)', text)).toBeNull()
    },
  )

  it('hosts only a name in place of the operand of typeof around it', () => {
    let code = 'x = typeof (a || b) + c'

    expect(findHost(code, '(m as T)')).toBe('typeof (a || b)')
    expect(findHost(code, 'o.m')).toBeNull()
  })

  it.each([
    'f(a || b)',
    'new (a || b)(c)',
    '(a || b).c()',
    `x = \`\${a || b}\``,
    `f\`\${a || b}\``,
    '!(a || b)',
  ])('leaves a member or a name in %s, which reads a value', code => {
    expect(findHost(code, 'o.m')).toBeNull()
    expect(findHost(code, 'm')).toBeNull()
  })

  it('leaves a text that does not parse', () => {
    expect(findHost('(a || b)(c)', 'o.m) + (m')).toBeNull()
  })

  it('takes the reading of a text over the text', () => {
    let { parsed, find, tree } = createTestFile('(a || b)(c)')
    let replacement = { node: find('LogicalExpression'), text: 'o.m' }
    let file = { parsed, tree }

    expect(findReferenceHost(replacement, file, null)).toBeNull()
    expect(
      findReferenceHost(replacement, file, find('CallExpression')),
    ).toBeNull()
    expect(
      findReferenceHost(
        { ...replacement, text: 'm()' },
        file,
        find('Identifier', 'c'),
      ),
    ).toStrictEqual({ start: 0, end: 11 })
  })
})
