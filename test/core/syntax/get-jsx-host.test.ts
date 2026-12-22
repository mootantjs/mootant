import type { Node } from 'oxc-parser'

import { describe, expect, it } from 'vitest'

import { createTestFile } from '../../helpers/create-test-file'

describe('getJsxHost', () => {
  it('hosts an element or fragment among children or in a value position on itself', () => {
    let { syntax, find } = createTestFile(
      'let view = <><section><input value={x} /></section></>',
      'example.tsx',
    )
    let field = find('JSXElement', '<input value={x} />')
    let section = find('JSXElement')

    expect(syntax.getJsxHost(field)).toBe(field)
    expect(syntax.getJsxHost(section)).toBe(section)
    expect(syntax.getJsxHost(find('JSXFragment'))).toBe(find('JSXFragment'))
  })

  it('hosts an attribute, a tag or a child on the nearest element that is a child or a value', () => {
    let { syntax, find } = createTestFile(
      'let view = <p>Hi {name}<input {...rest} value={x} /></p>',
      'example.tsx',
    )
    let paragraph = find('JSXElement')
    let field = find('JSXElement', '<input {...rest} value={x} />')

    expect(syntax.getJsxHost(find('JSXText'))).toBe(paragraph)
    expect(syntax.getJsxHost(find('JSXExpressionContainer', '{name}'))).toBe(
      paragraph,
    )
    expect(syntax.getJsxHost(find('JSXAttribute'))).toBe(field)
    expect(syntax.getJsxHost(find('JSXSpreadAttribute'))).toBe(field)
    expect(
      syntax.getJsxHost(
        find('JSXOpeningElement', '<input {...rest} value={x} />'),
      ),
    ).toBe(field)
  })

  it('hosts an element that is the value of an attribute on the element around it', () => {
    let { syntax, find } = createTestFile(
      '<Box icon=<Icon size={1} /> />',
      'example.jsx',
    )

    expect(syntax.getJsxHost(find('JSXElement', '<Icon size={1} />'))).toBe(
      find('JSXElement'),
    )
    expect(syntax.getJsxHost(find('JSXAttribute', 'size={1}'))).toBe(
      find('JSXElement'),
    )
  })

  it('rejects closing tags, attribute values in braces, foreign targets and JSX it cannot wrap', () => {
    let { syntax, find } = createTestFile('delete <Box open />', 'example.jsx')
    let other = createTestFile('<Box value={x}>child</Box>', 'example.jsx')

    expect(syntax.getJsxHost(other.find('JSXElement'))).toBeNull()
    expect(syntax.getJsxHost(find('JSXElement'))).toBeNull()
    expect(syntax.getJsxHost(find('JSXAttribute'))).toBeNull()
    expect(other.syntax.getJsxHost(other.find('JSXClosingElement'))).toBeNull()
    expect(
      other.syntax.getJsxHost(other.find('JSXExpressionContainer')),
    ).toBeNull()
    expect(other.syntax.getJsxHost(other.find('Identifier', 'x'))).toBeNull()
  })

  it.each<Node['type']>([
    'JSXIdentifier',
    'JSXMemberExpression',
    'JSXNamespacedName',
    'JSXOpeningFragment',
    'JSXClosingFragment',
    'JSXEmptyExpression',
  ])('rejects a %s inside an element that is a value', type => {
    let { syntax, find } = createTestFile(
      'let view = <ui.Box x:y="1">{/* note */}<></></ui.Box>',
      'example.jsx',
    )

    expect(syntax.getJsxHost(find(type))).toBeNull()
  })
})
