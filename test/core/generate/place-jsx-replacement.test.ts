import type { Node } from 'oxc-parser'

import { describe, expect, it } from 'vitest'

import type { MutatorVisitors } from '../../../types/mutator/mutator-visitors'
import type { Plugin } from '../../../types/config/plugin'

import { generateListing } from '../../../core/testing/generate-listing'
import { runSwitchedProgram } from '../../helpers/run-switched-program'
import { prepareListing } from '../../../core/testing/prepare-listing'
import { switchFile } from '../../../core/instrument/switch-file'
import { listMutants } from '../../../core/testing/list-mutants'
import { runProgram } from '../../helpers/run-program'

/**
 * Lists the mutants of a program with a JSX mutator and the number-literal
 * mutator, and switches the program.
 *
 * @param source - Program text; it declares a function `f`.
 * @param file - File whose extension selects the parser.
 * @param visitors - Visitors of the test mutator.
 * @returns Mutants of the program and its switched text.
 */
function switchProgram(
  source: string,
  file: string,
  visitors: MutatorVisitors,
): {
  mutants: ReturnType<typeof generateListing>['mutants']
  switched: string
} {
  let prepared = prepareListing({
    mutators: { 'number-literal': 'on', 'test/jsx': 'on' },
    plugins: { test: plugin(visitors) },
    filename: file,
    code: source,
  })
  let compilers = { svelte: null, vue: null }
  let { mutants } = generateListing(prepared, { diagnostics: [], compilers })
  return { switched: switchFile({ mutants, source, file }, compilers), mutants }
}

/**
 * Runs a JSX proposal through validation, listing and instrumentation.
 *
 * @param code - JSX snippet.
 * @param visitors - Visitors of the test mutator.
 * @param filename - File whose extension selects the parser.
 * @returns Mutants in the order the CLI reports them, with the skipped
 *   candidates.
 */
function list(
  code: string,
  visitors: MutatorVisitors,
  filename = 'example.tsx',
): ReturnType<typeof listMutants> {
  return listMutants({
    plugins: { test: plugin(visitors) },
    mutators: { 'test/jsx': 'on' },
    skipped: true,
    filename,
    code,
  })
}

/**
 * Wraps the visitors in a plugin, so replacement texts get the plugin checks.
 *
 * @param visitors - Visitors to run.
 * @returns Plugin with one JSX mutator.
 */
function plugin(visitors: MutatorVisitors): Plugin {
  return {
    mutators: {
      jsx: {
        meta: { description: 'Edits JSX.' },
        create: () => visitors,
      },
    },
  }
}

/**
 * Tells whether a JSX text holds a letter, so removing it changes what renders.
 *
 * @param node - JSX text.
 * @returns Whether the text holds a letter.
 */
function hasLetters(node: Node): boolean {
  return node.type === 'JSXText' && /\p{L}/u.test(node.value)
}

describe('placeJsxReplacement', () => {
  it.each([
    ['example.jsx', 'show(<input value={x} />)'],
    ['example.tsx', 'items.map(x => <input value={x} />)'],
    ['example.jsx', 'ready && <input value={x} />'],
    ['example.tsx', '<form><input value={x} /><b /></form>'],
    ['example.jsx', '<><input value={x} /></>'],
  ])('switches a field in %s in %s', async (filename, code) => {
    let { mutants } = await list(
      code,
      {
        JSXAttribute: node => [{ text: 'defaultValue={x}', node }],
      },
      filename,
    )

    expect(mutants).toMatchObject([
      {
        focus: { replacement: 'defaultValue={x}', original: 'value={x}' },
        code: code.replace('value', 'defaultValue'),
        replacement: '<input defaultValue={x} />',
        original: '<input value={x} />',
      },
    ])
  })

  it('keeps a key out of spreads and focuses the insertion', async () => {
    let { mutants } = await list('<form><Input /></form>', {
      JSXOpeningElement(node) {
        let { end } = node.name
        return node.selfClosing ?
            [
              {
                focus: { text: ' key={id}', start: end, end },
                text: '<Input key={id} />',
                node,
              },
            ]
          : []
      },
    })

    expect(mutants).toMatchObject([
      {
        focus: { replacement: ' key={id}', original: '', column: 13 },
        code: '<form><Input key={id} /></form>',
      },
    ])
  })

  it.each([
    ['let v = <div><b /></div>', 'let v = <div></div>'],
    ['let v = [<b />, 1]', 'let v = [1]'],
    ['f(<b />)', 'f()'],
  ])(
    'removes a self-closing element by its tag in %s',
    async (code, expected) => {
      let { mutants } = await list(
        code,
        {
          JSXOpeningElement: node =>
            node.selfClosing ? [{ text: '', node }] : [],
        },
        'example.jsx',
      )

      expect(mutants).toMatchObject([
        { focus: { original: '<b />', replacement: '' }, code: expected },
      ])
    },
  )

  it.each([
    [
      'let v = <div><X a=<b /> /></div>',
      'Mutator "test/jsx" returned an empty text for a JSXElement node that is the value of a JSX attribute; replace the JSXAttribute with an empty text to remove it.',
    ],
    [
      'let v = <b />',
      'Mutator "test/jsx" returned an empty text for a JSXElement node; only a JSX attribute or child',
    ],
  ])('rejects removing the element of %s', async (code, message) => {
    await expect(
      list(
        code,
        {
          JSXOpeningElement: node =>
            node.selfClosing && node.name.type === 'JSXIdentifier' ?
              [{ text: '', node }]
            : [],
        },
        'example.jsx',
      ),
    ).rejects.toThrow(message)
  })

  it('rejects a change of a closing tag alone', async () => {
    await expect(
      list('<><Box>ok</Box><Box /></>', {
        JSXClosingElement: node => [{ text: '</Box >', node }],
      }),
    ).rejects.toThrow(
      'Mutator "test/jsx" cannot replace a JSXClosingElement node; replace the JSXElement to change both of its tags.',
    )
  })

  it('hosts the replacement of a child element on the child itself', async () => {
    let source = '<Box><A>child</A><B /></Box>'
    let { mutants } = await list(source, {
      JSXElement: node =>
        node.start === 5 ? [{ text: '<>child</>', node }] : [],
    })
    let { switched } = switchProgram(source, 'example.tsx', {
      JSXElement: node =>
        node.start === 5 ? [{ text: '<>child</>', node }] : [],
    })

    expect(mutants).toStrictEqual([
      expect.objectContaining({
        code: '<Box><>child</><B /></Box>',
        replacement: '<>child</>',
        original: '<A>child</A>',
        column: 6,
      }),
    ])
    expect(mutants[0]).not.toHaveProperty('focus')
    expect(switched).toMatch(
      /^<Box>\{\(globalThis\.__mootant\?\.hit\("\w+"\) \? \(<>child<\/>\) : \(<A>child<\/A>\)\)\}<B \/><\/Box>$/u,
    )
  })

  it.each([
    ['Loading', '<p>Loading or {x}</p>'],
    ['<a /><b />', '<p><a /><b /> or {x}</p>'],
    ['<a /> ', '<p><a />  or {x}</p>'],
    ['<a /> + <b />', '<p><a /> + <b /> or {x}</p>'],
  ])(
    'writes %j in place of a child element into the parent',
    async (text, expected) => {
      let { mutants } = await list(
        '<p><Spinner /> or {x}</p>',
        {
          JSXElement: node => (node.start === 3 ? [{ node, text }] : []),
        },
        'example.jsx',
      )

      expect(mutants).toMatchObject([
        {
          focus: { original: '<Spinner />', replacement: text },
          replacement: expected,
          code: expected,
        },
      ])
    },
  )

  it.each<[string, string, MutatorVisitors]>([
    [
      'an attribute that ends its element',
      '<p><a x="1">{y}</a></p>',
      { JSXAttribute: node => [{ text: 'x="1">{y}</a> + <a', node }] },
    ],
    [
      'a text that closes its element',
      '<p><b>x</b></p>',
      { JSXText: node => [{ text: 'x</b>, <b>y', node }] },
    ],
  ])('rejects %s among children', async (_name, code, visitors) => {
    await expect(list(code, visitors)).rejects.toThrow(
      'Mutator "test/jsx" returned a text that does not leave one JSX element or fragment in place of a JSX child.',
    )
  })

  it.each<[string, string, MutatorVisitors]>([
    [
      'two elements in place of a child of a child',
      '<div><p><a /></p></div>',
      {
        JSXElement: node =>
          node.start === 8 ? [{ text: '<a /></p><p>', node }] : [],
      },
    ],
    [
      'an element that does not parse outside a generator',
      '<p><a /></p>',
      {
        JSXElement: node =>
          node.start === 3 ? [{ text: '<a>{yield x}</a>', node }] : [],
      },
    ],
  ])(
    'rejects %s among children as a text that does not parse',
    async (_name, code, visitors) => {
      await expect(list(code, visitors)).rejects.toThrow(
        'Mutator "test/jsx" returned a text that does not parse as an expression inside parentheses in place of its node.',
      )
    },
  )

  it.each([
    [7, 7, 0],
    [8, 0, 8],
  ])(
    'removes %i elements of a parent with a text, white space and empty braces as %i mutants and %i skips',
    async (count, kept, skips) => {
      let items = Array.from(
        { length: count },
        (_, index) => `<li>${index}</li>`,
      )
      let code = `<ul>\n  ${items.join('\n  ')}\n  {/* end */}{}\n  text\n</ul>`
      let { mutants, skipped } = await list(
        code,
        {
          JSXElement: node =>
            (
              node.openingElement.name.type === 'JSXIdentifier' &&
              node.openingElement.name.name === 'li'
            ) ?
              [{ text: '', node }]
            : [],
        },
        'example.jsx',
      )

      expect(mutants).toHaveLength(kept)
      expect(skipped).toHaveLength(skips)
      expect(skipped![0]).toStrictEqual(
        skips === 0 ? undefined : (
          {
            reason:
              'removing it takes a copy of the element or fragment it is a child of, which Mootant does not make for one with more than 8 children apart from white space and empty braces',
            focus: {
              original: '<li>0</li>',
              replacement: '',
              column: 3,
              line: 2,
            },
            original: '<li>0</li>',
            rule: 'literal-copies',
            category: 'invalid',
            mutator: 'test/jsx',
            heuristic: false,
            replacement: '',
            column: 3,
            by: null,
            line: 2,
          }
        ),
      )
    },
  )

  it.each([
    [4, 8, 0],
    [5, 0, 10],
  ])(
    'changes the texts and braces of a parent with %i of each as %i mutants and %i skips',
    async (count, kept, skips) => {
      let pairs = Array.from(
        { length: count },
        (_, index) => `{v${index}}t${index}`,
      )
      let code = `<p>${pairs.join('')}</p>`
      let { mutants, skipped } = await list(
        code,
        {
          JSXExpressionContainer: (node, parent) =>
            parent?.type === 'JSXElement' ? [{ text: '', node }] : [],
          JSXText: node => [{ text: 'New', node }],
        },
        'example.jsx',
      )

      expect(mutants).toHaveLength(kept)
      expect(skipped).toHaveLength(skips)
      expect(skipped!.slice(0, 2)).toStrictEqual(
        skips === 0 ?
          []
        : [
            {
              reason:
                'removing it takes a copy of the element or fragment it is a child of, which Mootant does not make for one with more than 8 children apart from white space and empty braces',
              focus: {
                original: '{v0}',
                replacement: '',
                column: 4,
                line: 1,
              },
              rule: 'literal-copies',
              category: 'invalid',
              mutator: 'test/jsx',
              original: '{v0}',
              heuristic: false,
              replacement: '',
              column: 4,
              by: null,
              line: 1,
            },
            {
              reason:
                'changing it takes a copy of the element or fragment it is a child of, which Mootant does not make for one with more than 8 children apart from white space and empty braces',
              focus: {
                replacement: 'New',
                original: 't0',
                column: 8,
                line: 1,
              },
              rule: 'literal-copies',
              category: 'invalid',
              mutator: 'test/jsx',
              replacement: 'New',
              heuristic: false,
              original: 't0',
              column: 8,
              by: null,
              line: 1,
            },
          ],
      )
    },
  )

  it.each([
    [8, 1, 0],
    [9, 0, 1],
  ])(
    'writes an element in place of a child of a parent with %i children as %i mutants and %i skips',
    async (count, kept, skips) => {
      let code = `<p>${'<b />'.repeat(count)}</p>`
      let { mutants, skipped } = await list(
        code,
        {
          JSXElement: node =>
            node.start === 3 ? [{ text: '<a /> <a />', node }] : [],
        },
        'example.jsx',
      )

      expect(mutants).toHaveLength(kept)
      expect(skipped).toMatchObject(
        Array.from({ length: skips }, () => ({
          reason:
            'changing it takes a copy of the element or fragment it is a child of, which Mootant does not make for one with more than 8 children apart from white space and empty braces',
          focus: { replacement: '<a /> <a />', original: '<b />' },
          replacement: '<a /> <a />',
          rule: 'literal-copies',
          original: '<b />',
        })),
      )
    },
  )

  it.each<[string, string, MutatorVisitors]>([
    [
      'delete <a b={c} />',
      'b={c}',
      { JSXAttribute: node => [{ text: 'b={d}', node }] },
    ],
    [
      'delete <a {...b} />',
      '{...b}',
      { JSXSpreadAttribute: node => [{ text: '', node }] },
    ],
    [
      'delete <a b />',
      '<a b />',
      { JSXOpeningElement: node => [{ text: '<a c />', node }] },
    ],
    ['delete <a>x</a>', 'x', { JSXText: node => [{ text: 'y', node }] }],
    [
      'delete <a>{b}</a>',
      '{b}',
      { JSXExpressionContainer: node => [{ text: '', node }] },
    ],
    [
      'delete <a><b /></a>',
      '<b />',
      {
        JSXElement: (node, parent) =>
          parent?.type === 'JSXElement' ? [{ text: 'y', node }] : [],
      },
    ],
    [
      'delete <a><b /></a>',
      '<b />',
      {
        JSXElement: (node, parent) =>
          parent?.type === 'JSXElement' ? [{ text: '', node }] : [],
      },
    ],
    [
      'delete <a><>x</></a>',
      '<>x</>',
      { JSXFragment: node => [{ text: 'y', node }] },
    ],
    [
      'delete <a b=<c /> />',
      '<c />',
      {
        JSXElement: (node, parent) =>
          parent?.type === 'JSXAttribute' ? [{ text: '<d />', node }] : [],
      },
    ],
    [
      'delete <a b=<>x</> />',
      '<>x</>',
      { JSXFragment: node => [{ text: '<>y</>', node }] },
    ],
  ])(
    'skips a change of %s at %s, which no element or fragment can host',
    async (code, original, visitors) => {
      let { diagnostics, mutants, skipped } = await list(
        code,
        visitors,
        'example.jsx',
      )

      expect(mutants).toStrictEqual([])
      expect(diagnostics).toStrictEqual([])
      expect(skipped).toMatchObject([
        {
          reason:
            'Mootant cannot switch a mutant on in JSX that is neither a value nor a child of other JSX, such as the operand of delete',
          rule: 'invalid-target',
          category: 'invalid',
          heuristic: false,
          original,
        },
      ])
    },
  )

  it.each<[string, MutatorVisitors, string]>([
    [
      '<a b={c} />',
      { JSXExpressionContainer: node => [{ text: '{d}', node }] },
      'Mutator "test/jsx" cannot replace a JSXExpressionContainer node; replace an expression, a statement, or a JSX attribute, opening tag, child or element.',
    ],
    [
      'f(<a b />)',
      { JSXAttribute: node => [{ node: { ...node }, text: '' }] },
      'Mutator "test/jsx" returned a replacement for a node outside the runtime code of the file.',
    ],
    [
      '<a><b /></a>',
      {
        JSXElement: (node, parent) =>
          parent ? [{ node: { ...node }, text: '' }] : [],
      },
      'Mutator "test/jsx" returned a replacement for a node outside the runtime code of the file.',
    ],
  ])(
    'rejects a change of %s at a node that no element carries',
    async (code, visitors, message) => {
      await expect(list(code, visitors, 'example.jsx')).rejects.toThrow(message)
    },
  )

  it('removes attributes in place, keeping adjacent attribute names apart', async () => {
    let { mutants } = await list('<Box a{...props}b />', {
      JSXSpreadAttribute: node => [{ text: '', node }],
      JSXAttribute: node => [{ text: '', node }],
    })

    expect(mutants).toMatchObject([
      { code: '<Box {...props}b />', focus: { original: 'a' } },
      { focus: { original: '{...props}' }, code: '<Box a b />' },
      { code: '<Box a{...props} />', focus: { original: 'b' } },
    ])
  })

  it.each([
    ['<p>a{x}b</p>', '<p>ab</p>', '{x}'],
    ['<p>a <b/> b</p>', '<p>a  b</p>', '<b/>'],
    ['<p>play<>bar</>ground</p>', '<p>playground</p>', '<>bar</>'],
    ['<p>Save</p>', '<p></p>', 'Save'],
  ])(
    'removes one child from %s as written',
    async (code, expected, original) => {
      let { mutants } = await list(code, {
        JSXElement: node =>
          node.start === 0 ?
            [{ node: node.children[1] ?? node.children[0]!, text: '' }]
          : [],
      })

      expect(mutants).toMatchObject([
        {
          focus: { replacement: '', original },
          code: expected,
        },
      ])
    },
  )

  it('respects a next-line directive above the attribute', async () => {
    let { mutants, ignored } = await list(
      '<form><input\n// mootant-ignore-next-line test/jsx: checked elsewhere\nvalue={x} /></form>',
      { JSXAttribute: node => [{ text: 'defaultValue={x}', node }] },
    )

    expect(mutants).toStrictEqual([])
    expect(ignored).toMatchObject([
      { focus: { original: 'value={x}', line: 3 } },
    ])
  })

  it('focuses a text on its own line, where a directive above it applies', async () => {
    let code = [
      'let view = (',
      '  <form>',
      '    {/* mootant-ignore-next-line test/jsx: decorative */}',
      '    Last line',
      '    <b>',
      '      Bold text',
      '    </b>',
      '    <i>Some   </i>',
      '  </form>',
      ')',
    ].join('\n')
    let { mutants, ignored } = await list(code, {
      JSXText: node =>
        hasLetters(node) ?
          [{ text: node.value.replace(/\w+/u, 'New'), node }]
        : [],
    })

    expect(ignored).toMatchObject([
      {
        focus: {
          replacement: 'New line',
          original: 'Last line',
          column: 5,
          line: 4,
        },
      },
    ])
    expect(mutants).toMatchObject([
      {
        focus: {
          replacement: 'New text',
          original: 'Bold text',
          column: 7,
          line: 6,
        },
        original: '<b>\n      Bold text\n    </b>',
      },
      {
        focus: {
          replacement: 'New   ',
          original: 'Some   ',
          column: 8,
          line: 8,
        },
      },
    ])
  })

  it.each<[string, string, { original: string; column: number; line: number }]>(
    [
      [
        '<p>\n  Save\n</p>',
        '<p>\n  \n</p>',
        { original: 'Save', column: 3, line: 2 },
      ],
      ['<p> Save </p>', '<p></p>', { original: ' Save ', column: 4, line: 1 }],
      [
        '<p>\n  Save <b />\n</p>',
        '<p>\n  <b />\n</p>',
        { original: 'Save ', column: 3, line: 2 },
      ],
      [
        '<p><b /> Save\n</p>',
        '<p><b />\n</p>',
        { original: ' Save', column: 9, line: 1 },
      ],
    ],
  )(
    'removes the text of %j between the white space with a line break at its ends',
    async (code, expected, focus) => {
      let { mutants } = await list(
        code,
        {
          JSXText: node => (hasLetters(node) ? [{ text: '', node }] : []),
        },
        'example.jsx',
      )

      expect(mutants).toMatchObject([
        {
          focus: { ...focus, replacement: '' },
          replacement: expected,
          code: expected,
        },
      ])
    },
  )

  it.each(['example.jsx', 'example.tsx'])(
    'runs each text removal in %s as the removal of the whole text',
    async file => {
      let source = [
        'function h(tag, props, ...children) { return [tag, props, children] }',
        'function f(value) {',
        '  return (',
        '    <p>',
        '      Hello',
        '      <b>{value}</b> and\tmore ',
        '      <i>  tail  </i>{value}',
        '      end',
        '    </p>',
        '  )',
        '}',
      ].join('\n')
      let texts: Node[] = []
      let { switched, mutants } = switchProgram(source, file, {
        JSXText(node) {
          if (!hasLetters(node)) {
            return []
          }
          texts.push(node)
          return [{ text: '', node }]
        },
      })
      let inputs = [['x']]

      expect(mutants).toHaveLength(4)
      await Promise.all(
        mutants.map(async mutant => {
          let { start, end } = texts.find(
            node =>
              node.start <= mutant.focus!.start &&
              mutant.focus!.end <= node.end,
          )!
          let expected = await runProgram(
            source.slice(0, start) + source.slice(end),
            file,
            inputs,
          )
          let applied =
            source.slice(0, mutant.start) +
            mutant.replacement +
            source.slice(mutant.end)

          await expect(
            runProgram(applied, file, inputs),
          ).resolves.toStrictEqual(expected)
          await expect(
            runSwitchedProgram({ active: mutant.id, switched, file }, inputs),
          ).resolves.toStrictEqual(expected)
        }),
      )
    },
  )

  it('keeps the whole range as the focus of a text of white space alone', async () => {
    let { mutants } = await list('<p>\n  </p>', {
      JSXText: node => [{ text: 'x', node }],
    })

    expect(mutants).toMatchObject([
      { focus: { original: '\n  ', replacement: 'x', column: 4, line: 1 } },
    ])
  })

  it('rejects invalid JSX and rejects a focus outside the proposed node', async () => {
    await expect(
      list('<Box a />', {
        JSXAttribute: node => [{ text: 'a={', node }],
      }),
    ).rejects.toThrow('does not parse')
    await expect(
      list('<Box a />', {
        JSXAttribute: node => [
          { focus: { start: 0, text: '', end: 1 }, text: 'b', node },
        ],
      }),
    ).rejects.toThrow('focus outside')
  })

  it.each([
    ['example.jsx', 'classic'],
    ['example.tsx', 'classic'],
    ['example.jsx', 'automatic'],
    ['example.tsx', 'automatic'],
  ] as const)(
    'runs %s with the %s runtime as written with and without a mutant',
    async (file, runtime) => {
      let source = [
        ...(runtime === 'automatic' ? ['/** @jsxRuntime automatic */'] : []),
        'function h(tag, props, ...children) { return [tag, props, children] }',
        "let React = { Fragment: 'fragment' }",
        'function jsx(type, props, key) { return [type, props, key] }',
        // spell-checker: disable-next-line
        "function jsxs(type, props, key) { return ['static', type, props, key] }",
        'function Fragment() {}',
        "function createElement(type, props, ...children) { return ['element', type, props, children] }",
        'function f(props, value) {',
        '  return (',
        '    <form>',
        '      before <label><input {...props} value={value} key={1} /></label> after',
        '      <b>bold</b>{value}<>frag <i>x</i></>',
        '      <section>',
        '        Text <em>{value}</em>',
        '      </section>',
        '    </form>',
        '  )',
        '}',
      ].join('\n')
      let { switched, mutants } = switchProgram(source, file, {
        JSXElement: node =>
          node.openingElement.name.type === 'JSXIdentifier' ?
            ({
              b: [{ text: '<strong>bold</strong>', node }],
              label: [{ text: '', node }],
              i: [{ text: '', node }],
            }[node.openingElement.name.name] ?? [])
          : [],
        JSXAttribute: node =>
          node.name.name === 'value' ?
            [{ text: 'defaultValue={value}', node }]
          : [],
        JSXExpressionContainer: (node, parent) =>
          parent?.type === 'JSXElement' ? [{ text: '', node }] : [],
        JSXText: node => (hasLetters(node) ? [{ text: '', node }] : []),
        JSXSpreadAttribute: node => [{ text: '', node }],
      })
      let inputs = [[{ value: 'first', other: 'extra' }, 'next']]
      let original = await runProgram(source, file, inputs)

      expect(mutants).toHaveLength(14)
      expect(original[0]).toContain(
        runtime === 'automatic' ? 'static' : 'fragment',
      )
      await expect(
        runSwitchedProgram({ active: null, switched, file }, inputs),
      ).resolves.toStrictEqual(original)
      await Promise.all(
        mutants.map(async mutant => {
          let changed =
            source.slice(0, mutant.start) +
            mutant.replacement +
            source.slice(mutant.end)
          let expected = await runProgram(changed, file, inputs)
          expect(expected).not.toStrictEqual(original)
          await expect(
            runSwitchedProgram({ active: mutant.id, switched, file }, inputs),
          ).resolves.toStrictEqual(expected)
        }),
      )
    },
  )

  it('switches many attributes without repeating the form or spreading key', () => {
    let source = `<form>${'<input key={id} value={x} />'.repeat(20)}</form>`
    let { switched, mutants } = switchProgram(source, 'example.tsx', {
      JSXAttribute: node =>
        node.name.name === 'value' ? [{ text: 'defaultValue={x}', node }] : [],
    })

    expect(mutants).toHaveLength(20)
    expect(switched.match(/<form>/gu)).toHaveLength(1)
    expect(switched.match(/<input key=/gu)).toHaveLength(40)
    expect(switched).toContain('<form>{(globalThis.__mootant?.hit(')
    expect(switched).not.toContain('{...')
  })

  it('switches many child elements and texts without repeating their parent', () => {
    let source = `<form>${'<label>Name</label><button>Go</button>'.repeat(20)}</form>`
    let { switched, mutants } = switchProgram(source, 'example.tsx', {
      JSXElement: node =>
        (
          node.openingElement.name.type === 'JSXIdentifier' &&
          node.openingElement.name.name === 'button'
        ) ?
          [{ text: '<a>Go</a>', node }]
        : [],
      JSXText: node => [{ text: '', node }],
    })

    expect(mutants).toHaveLength(60)
    expect(switched.match(/<form>/gu)).toHaveLength(1)
    expect(switched.match(/<label>/gu)).toHaveLength(40)
    expect(switched.match(/<button>/gu)).toHaveLength(40)
  })
})
