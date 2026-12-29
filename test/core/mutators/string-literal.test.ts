import { describe, expect, it } from 'vitest'

import type { MutatorSetup } from '../../helpers/generate-candidates'

import { generateCandidates } from '../../helpers/generate-candidates'
import { formatMutant } from '../../helpers/format-mutant'
import { listSkipped } from '../../helpers/list-skipped'
import { runMutator } from '../../helpers/run-mutator'

/**
 * Login form whose quoted attribute values change what it does, next to those
 * that only change how it looks or how a test finds it.
 */
const LOGIN_FORM = [
  'export function Login() {',
  '  return (',
  '    <form className="login" data-testid="login">',
  '      <input type="password" aria-label="Password" title="Secret" />',
  '      <a href="/reset">Reset</a>',
  '    </form>',
  '  )',
  '}',
].join('\n')

/**
 * Lists the mutants of string-literal for a snippet.
 *
 * @param source - Text of the snippet.
 * @param setup - Preset, mutator settings, preset settings and file name of the
 *   run.
 * @returns Mutants as `original -> replacement`.
 */
function mutate(source: string, setup: MutatorSetup = {}): string[] {
  return runMutator('string-literal', source, setup).map(formatMutant)
}

describe('stringLiteral', () => {
  it.each<{ expected: string[]; source: string; file?: string }>([
    { expected: ["'Hello' -> ''"], source: "x = 'Hello'" },
    { expected: ["'' -> 'mootant'"], source: "x = ''" },
    {
      expected: [`\`/api/\${id}/items\` -> ''`],
      source: `x = \`/api/\${id}/items\``,
    },
    {
      expected: [`\`/api/\${load(id)}\` -> \`\${load(id)}\``],
      source: `x = \`/api/\${load(id)}\``,
    },
    { expected: ["'key' -> ''"], source: "x = obj['key']" },
    { source: "x = parts.join(', ')", expected: ["', ' -> ''"] },
    { source: "const fs = require('fs')", expected: [] },
    { source: "x = Symbol('id')", expected: [] },
    { source: "x = mode === 'dark'", expected: [] },
    { source: "if (map.has('key')) run()", expected: [] },
    { source: "console.log('debug', id)", expected: [] },
    { source: `throw new Error(\`bad \${id}\`)`, expected: [] },
    { source: "invariant(ok, 'msg')", expected: [] },
    { source: "x = { 'a-b': 1 }", expected: [] },
    { source: "switch (x) { case 'x': run() }", expected: [] },
    {
      source: 'x = <a href="/home" />',
      expected: ['"/home" -> ""'],
      file: 'example.tsx',
    },
    { source: 'x = gql`query { a }`', expected: [] },
    {
      source: "function f(name: string | undefined) { x = name || 'anon' }",
      expected: [],
    },
    {
      source: "function f(title: string) { x = title || 'untitled' }",
      expected: [],
    },
    {
      source: "function f(s: string): boolean { return s.startsWith('#') }",
      expected: [],
    },
    {
      source: [
        'function f(s) {',
        "  const found = s.includes('foo')",
        '  return found',
        '}',
      ].join('\n'),
      file: 'example.js',
      expected: [],
    },
    {
      source: "x = <a title={'t'} />",
      expected: ["'t' -> ''"],
      file: 'example.tsx',
    },
  ])('mutates $source as in the catalog', ({ expected, source, file }) => {
    expect(mutate(source, { file })).toStrictEqual(expected)
  })

  it.each<{ expected: string[]; source: string }>([
    { expected: ['"a" -> ""'], source: 'x = "a"' },
    { expected: ['`` -> `mootant`'], source: 'x = ``' },
    { expected: ['`abc` -> ``'], source: 'x = `abc`' },
    { expected: [`\`a\${x}b\${y}\` -> ''`], source: `x = \`a\${x}b\${y}\`` },
    { expected: [`\`a\${(x)}\` -> ''`], source: `x = \`a\${(x)}\`` },
    {
      expected: [
        `\`<svg \${this.size}>\${icon?.path}\${list[0]}\${map[key].d}\${(a as T)!.b}</svg>\` -> ''`,
      ],
      source: `x = \`<svg \${this.size}>\${icon?.path}\${list[0]}\${map[key].d}\${(a as T)!.b}</svg>\``,
    },
    {
      expected: [`\`a\${x}b\${f(y)}\` -> \`\${x}\${f(y)}\``],
      source: `x = \`a\${x}b\${f(y)}\``,
    },
    {
      expected: [`\`a\${x.y()}\` -> \`\${x.y()}\``],
      source: `x = \`a\${x.y()}\``,
    },
    {
      expected: [`\`a\${tag\`b\`}\` -> \`\${tag\`b\`}\``],
      source: `x = \`a\${tag\`b\`}\``,
    },
    {
      expected: [`\`a\${x[i + 1]}\` -> \`\${x[i + 1]}\``],
      source: `x = \`a\${x[i + 1]}\``,
    },
    {
      expected: [`\`a\${x[f()]}\` -> \`\${x[f()]}\``],
      source: `x = \`a\${x[f()]}\``,
    },
    {
      expected: [`\`a\${x[1n]}\` -> \`\${x[1n]}\``],
      source: `x = \`a\${x[1n]}\``,
    },
    {
      source: `class A extends B { c() { return \`a\${super.b}\` } }`,
      expected: [`\`a\${super.b}\` -> \`\${super.b}\``],
    },
    {
      expected: [`\`a\${x['k'].y}\` -> ''`, "'k' -> ''"],
      source: `x = \`a\${x['k'].y}\``,
    },
    { source: `x = \`\${a}\${b}\``, expected: [] },
    { source: ['x = `\\', `\${a}\``].join('\n'), expected: [] },
    { source: `x = String.raw\`a\${b}\``, expected: [] },
    { source: "export default 'text'", expected: ["'text' -> ''"] },
    { source: "x = 'a' as const", expected: ["'a' -> ''"] },
    { source: "x = Symbol.for('id')", expected: ["'id' -> ''"] },
    { source: ["'use strict'", 'x = 1'].join('\n'), expected: [] },
    { source: ['run()', "'note'"].join('\n'), expected: [] },
    {
      source: ["import a from 'a'", "export * from 'b'"].join('\n'),
      expected: [],
    },
    { source: "x = import('c')", expected: [] },
    { source: "x = { ['a']: 1 }", expected: [] },
    { source: "class A { ['a']() {} }", expected: [] },
    { source: "if (ok && 'x') run()", expected: [] },
    { source: "throw 'bad ' + id", expected: [] },
    { source: "throw new TypeError('bad')", expected: [] },
    { source: "f(void 'x')", expected: [] },
    { source: `f(void \`a\${x}\`)`, expected: [] },
  ])('handles $source', ({ expected, source }) => {
    expect(mutate(source)).toStrictEqual(expected)
  })

  it.each<{ expected: string[]; source: string }>([
    { source: "if (a && s.includes('x')) run()", expected: [] },
    { source: "x = s.indexOf('x') > 0", expected: [] },
    { source: "if (Object.hasOwn(o, 'k')) run()", expected: [] },
    { source: "if (s?.includes('x')) run()", expected: [] },
    { source: "if (m?.get('k').ready) run()", expected: ["'k' -> ''"] },
    { source: 'if (s.includes(`x`)) run()', expected: [] },
    { source: "if (s.includes('x')) run()", expected: [] },
    {
      source: "function f(s: string): boolean { return s.startsWith('#') }",
      expected: [],
    },
    { source: "if (storage.getItem('k')) run()", expected: [] },
    {
      source: [
        'function f(s: string): boolean {',
        '  let found',
        "  found = s.includes('foo')",
        '  return found',
        '}',
      ].join('\n'),
      expected: [],
    },
    {
      source: ["const found = s.includes('foo')", 'use(found)'].join('\n'),
      expected: ["'foo' -> ''"],
    },
    { source: "x = map.get('key')", expected: ["'key' -> ''"] },
    { source: "x = Object.hasOwn(o, 'k')", expected: ["'k' -> ''"] },
    { source: "if (s.includes('')) run()", expected: ["'' -> 'mootant'"] },
    { source: "if (s[method]('x')) run()", expected: ["'x' -> ''"] },
    { source: "if (includes('x')) run()", expected: ["'x' -> ''"] },
    { source: "if (s.includes(a, 'x')) run()", expected: ["'x' -> ''"] },
    { source: "if (Object.keys(o, 'k')) run()", expected: ["'k' -> ''"] },
  ])('treats the lookup key of $source', ({ expected, source }) => {
    expect(mutate(source)).toStrictEqual(expected)
  })

  it.each<{ expected: string[]; source: string }>([
    {
      source: "x = active ? 'on' : ''",
      expected: ["'' -> 'mootant'"],
    },
    {
      source: [
        'function f(ok) {',
        '  if (ok) {',
        "    return 'yes'",
        '  } else {',
        "    return ''",
        '  }',
        '}',
      ].join('\n'),
      expected: ["'' -> 'mootant'"],
    },
    {
      source: [
        '// mootant-ignore-next-line condition',
        "x = active ? 'on' : ''",
      ].join('\n'),
      expected: ["'' -> 'mootant'"],
    },
    {
      source: "function f(x: number) { return x >= 5 ? '' : 'small' }",
      expected: ["'' -> 'mootant'"],
    },
    {
      source: `x = ok ? \`\${f(a)}\` : \`x\${f(a)}\``,
      expected: [],
    },
    {
      source: `x = ok ? \`\${f(b)}\` : \`x\${f(a)}\``,
      expected: [`\`x\${f(a)}\` -> \`\${f(a)}\``],
    },
    {
      source: `x = ok ? '' : \`x\${a}\``,
      expected: ["'' -> 'mootant'"],
    },
    {
      expected: ['"" -> "mootant"', `\`x\${a}\` -> ''`],
      source: `x = ok ? "" : \`x\${a}\``,
    },
    {
      source: "x = rows.filter(row => { if (row.ok) return 'a'; return '' })",
      expected: ["'' -> 'mootant'"],
    },
    {
      source: "x = rows.sort(row => { if (row.ok) return 'a'; return '' })",
      expected: [],
    },
    {
      source: "x = rows.map(row => { if (row.ok) return 'a'; return '' })",
      expected: ["'' -> 'mootant'"],
    },
  ])(
    'leaves a forced decision to its owner in $source',
    ({ expected, source }) => {
      expect(mutate(source)).toStrictEqual(expected)
    },
  )

  it.each<{ setup: MutatorSetup; source: string }>([
    {
      source: [
        'function f(x: number) {',
        '  // mootant-ignore-next-line comparison-operator, condition',
        "  return x >= 5 ? '' : 'small'",
        '}',
      ].join('\n'),
      setup: {},
    },
    {
      setup: { mutators: { 'comparison-operator': 'off', condition: 'off' } },
      source: "function f(x: number) { return x >= 5 ? '' : 'small' }",
    },
  ])(
    'copies a branch when no mutant of the test will run in $source',
    ({ source, setup }) => {
      expect(mutate(source, setup)).toStrictEqual([
        "'' -> 'mootant'",
        "'small' -> ''",
      ])
    },
  )

  it.each<{ setup: MutatorSetup; source: string }>([
    {
      source: [
        '// mootant-ignore-next-line comparison-operator',
        "x = mode === 'dark'",
      ].join('\n'),
      setup: {},
    },
    {
      setup: { mutators: { 'comparison-operator': 'off' } },
      source: "x = mode === 'dark'",
    },
  ])(
    'changes a compared string when the comparison will not run in $source',
    ({ source, setup }) => {
      expect(mutate(source, setup)).toStrictEqual(["'dark' -> ''"])
    },
  )

  it.each<{ setup: MutatorSetup; source: string }>([
    {
      source: [
        'function f(name: string | undefined) {',
        '  // mootant-ignore-next-line logical-operator',
        "  x = name || 'anon'",
        '}',
      ].join('\n'),
      setup: {},
    },
    {
      source: "function f(name: string | undefined) { x = name || 'anon' }",
      setup: { mutators: { 'logical-operator': 'off' } },
    },
  ])(
    'empties an || default when the swap will not run in $source',
    ({ source, setup }) => {
      expect(mutate(source, setup)).toStrictEqual(["'anon' -> ''"])
    },
  )

  it.each<[string, string[]]>([
    ["x = cursor.ready ? 'on' : ''", ["'on' -> ''"]],
    ["x = cache.has(key) ? 'on' : ''", ["'on' -> ''"]],
    ["x = active ? 'on' : ''", []],
  ])(
    'empties a branch into a copy of the other one in %s only in strict: %j',
    (source, copies) => {
      let others = ["'' -> 'mootant'"]

      expect(mutate(source)).toStrictEqual(others)
      expect(mutate(source, { preset: 'strict' })).toStrictEqual([
        ...copies,
        ...others,
      ])
    },
  )

  it.each<{ setup: MutatorSetup }>([
    { setup: { mutators: { 'string-literal': ['on', { caseTests: true }] } } },
    { setup: { preset: 'strict' } },
  ])('mutates case labels with $setup', ({ setup }) => {
    expect(mutate("switch (x) { case 'x': run() }", setup)).toStrictEqual([
      "'x' -> ''",
    ])
  })

  it.each(['recommended', 'strict'])(
    'mutates only the quoted JSX attribute values that change what a form does in %s',
    preset => {
      let setup = { file: 'example.jsx', preset }

      expect(mutate(LOGIN_FORM, setup)).toStrictEqual([
        '"password" -> ""',
        '"Password" -> ""',
        '"/reset" -> ""',
      ])
      expect(listSkipped('string-literal', LOGIN_FORM, setup)).toStrictEqual([
        '"login" -> "" (noise jsx-attribute)',
        '"login" -> "" (noise jsx-attribute)',
        '"Secret" -> "" (noise jsx-attribute)',
      ])
    },
  )

  it.each<[string, string[]]>([
    [
      '<p id="intro" aria-describedby="hint" />',
      ['"intro" -> ""', '"hint" -> ""'],
    ],
    ['<img alt="Logo" src="/logo.svg" />', ['"Logo" -> ""']],
    [
      '<input placeholder="Email" name="email" />',
      ['"Email" -> ""', '"email" -> ""'],
    ],
    [
      '<form action="/login" name="login" />',
      ['"/login" -> ""', '"login" -> ""'],
    ],
    ['<a href="/search?q=a&page=2" />', ['"/search?q=a&page=2" -> ""']],
    ['<label for="id" />', ['"id" -> ""']],
    ['<label htmlFor="id"><input /></label>', ['"id" -> ""']],
    ['<p aria-flowto="next" />', ['"next" -> ""']],
    ['<Link to="/help" />', ['"/help" -> ""']],
    ['<Link href="/help" />', ['"/help" -> ""']],
    ['<svg aria-label="Logo"><title id="t" /></svg>', ['"Logo" -> ""']],
    [
      '<svg><foreignObject><input name="q" /></foreignObject></svg>',
      ['"q" -> ""'],
    ],
    ['delete (<span role="alert" />)', ['"alert" -> ""']],
  ])('mutates the quoted JSX attribute value of %s', (element, expected) => {
    expect(mutate(`x = ${element}`, { file: 'example.tsx' })).toStrictEqual(
      expected,
    )
  })

  it.each<[string, string[]]>([
    ['<button type="submit" />', ['"submit" -> "button"']],
    ['<button type="button" />', ['"button" -> "submit"']],
    ['<button type="RESET" />', ['"RESET" -> "submit"']],
    ['<button type="menu" />', ['"menu" -> "button"']],
    ["<button type={'submit'} />", ["'submit' -> 'button'"]],
    ['<button type={`reset`} />', ['`reset` -> `submit`']],
    ["<button type={'submit' as const} />", ["'submit' -> 'button'"]],
    ["<button type={busy ? 'submit' : undefined} />", ["'submit' -> 'button'"]],
    ["<button type={kind || 'reset'} />", ["'reset' -> 'submit'"]],
    ['<input type="submit" />', ['"submit" -> ""']],
    ['<input type="Email" />', ['"Email" -> ""']],
    ["<input type={'checkbox'} />", ["'checkbox' -> ''"]],
    ['<input type="text" />', []],
    ['<input type="Text" />', []],
    ['<input type="datetime" />', []],
    ["<input type={''} />", []],
    ['<ol type="1" />', []],
  ])('changes the type of %s', (element, expected) => {
    expect(mutate(`x = ${element}`, { file: 'example.tsx' })).toStrictEqual(
      expected,
    )
  })

  it.each<[string, string[]]>([
    ["<a aria-current={x ? 'page' : undefined} />", ["'page' -> ''"]],
    [
      "<p aria-expanded={x ? 'true' : 'false'} />",
      ["'true' -> ''", "'false' -> ''"],
    ],
    ["<p aria-pressed={x && 'mixed'} />", ["'mixed' -> ''"]],
    ['<p aria-busy={x ?? `true`} />', ['`true` -> ``']],
    [
      "<p aria-invalid={x ? (y ? 'grammar' : 'spelling') : undefined} />",
      ["'grammar' -> ''", "'spelling' -> ''"],
    ],
    [
      "<p aria-checked={(x ? 'mixed' : 'false') as Checked} />",
      ["'mixed' -> ''", "'false' -> ''"],
    ],
    ["<input defaultChecked={'on'} />", ["'on' -> ''"]],
    ["<input disabled={x || 'disabled'} />", ["'disabled' -> ''"]],
    [
      "<th aria-sort={sorted ? 'ascending' : 'none'} />",
      ["'ascending' -> ''", "'none' -> ''"],
    ],
    [
      "<div aria-live={busy ? 'assertive' : 'polite'} />",
      ["'assertive' -> ''", "'polite' -> ''"],
    ],
    ["<button aria-haspopup={'menu'} />", ["'menu' -> ''"]],
    ['<div aria-modal={`true`} />', ['`true` -> ``']],
    ["<h2 aria-level={'3'} />", ["'3' -> ''"]],
    ["<svg aria-hidden={'true'} />", ["'true' -> ''"]],
    [
      "<svg><path aria-hidden={x ? 'true' : 'false'} /></svg>",
      ["'true' -> ''", "'false' -> ''"],
    ],
    ["<svg><g aria-expanded={'true'} /></svg>", ["'true' -> ''"]],
    ["<i aria-hidden={'true'} />", ["'true' -> ''"]],
    ["<Tab aria-selected={'true'} />", ["'true' -> ''"]],
    ["<my-menu aria-orientation={'vertical'} />", ["'vertical' -> ''"]],
  ])(
    'skips the strings in the braces of the attribute of %s that takes a state',
    (element, expected) => {
      let source = `x = ${element}`
      let setup = { file: 'example.tsx' }

      expect(mutate(source, setup)).toStrictEqual([])
      expect(listSkipped('string-literal', source, setup)).toStrictEqual(
        expected.map(change => `${change} (noise jsx-attribute)`),
      )
    },
  )

  it.each<[string, string[]]>([
    [
      "<a aria-label={x ? 'Open' : 'Close'} />",
      ["'Open' -> ''", "'Close' -> ''"],
    ],
    [
      "<input aria-describedby={error ? 'error' : 'hint'} />",
      ["'error' -> ''", "'hint' -> ''"],
    ],
    ["<Tab aria-label={'Close'} />", ["'Close' -> ''"]],
    ["<svg><path aria-label={'Logo'} /></svg>", ["'Logo' -> ''"]],
    ["<p aria-flowto={'next'} />", ["'next' -> ''"]],
    ["<a href={x ? '/a' : '/b'} />", ["'/a' -> ''", "'/b' -> ''"]],
    ["<p role={x ? 'alert' : undefined} />", ["'alert' -> ''"]],
    ["<div role={'navigation'} />", ["'navigation' -> ''"]],
    ["<Nav role={'navigation'} />", ["'navigation' -> ''"]],
    ["<nav role={x ? 'navigation' : 'region'} />", ["'region' -> ''"]],
    [
      '<body><div role="main"><header role={\'banner\'} /></div></body>',
      ["'banner' -> ''"],
    ],
    ["<p aria-expanded={['true'][0]} />", ["'true' -> ''"]],
    ["<p>{x ? 'true' : 'false'}</p>", ["'true' -> ''", "'false' -> ''"]],
  ])('empties the strings in the braces of %s', (element, expected) => {
    expect(mutate(`x = ${element}`, { file: 'example.tsx' })).toStrictEqual(
      expected,
    )
  })

  it.each<[string, string[]]>([
    ["<nav role={'navigation'} />", ["'navigation' -> ''"]],
    ['<nav role={`Navigation`} />', ['`Navigation` -> ``']],
    ["<nav role={x ? 'navigation' : 'region'} />", ["'navigation' -> ''"]],
    ["<nav role={kind || 'navigation'} />", ["'navigation' -> ''"]],
    ["<li role={'listitem'} />", ["'listitem' -> ''"]],
    ["<img role={'img'} />", ["'img' -> ''"]],
  ])(
    'skips a role in the braces of %s that the element has anyway',
    (element, expected) => {
      expect(
        listSkipped('string-literal', `x = ${element}`, {
          file: 'example.tsx',
        }),
      ).toStrictEqual(
        expected.map(change => `${change} (equivalent default-option)`),
      )
    },
  )

  it.each<{ setup: MutatorSetup; source: string }>([
    { source: 'x = <span role="alert" />', setup: {} },
    {
      setup: { mutators: { 'jsx-element': 'off' } },
      source: 'x = <span role="alert" />',
    },
    {
      source: [
        'x = (',
        '  <span',
        '    // mootant-ignore-next-line jsx-element',
        '    role="alert"',
        '  />',
        ')',
      ].join('\n'),
      setup: {},
    },
  ])(
    'leaves the quoted role of $source to jsx-element with $setup',
    ({ source, setup }) => {
      let { skipped } = generateCandidates(source, {
        ...setup,
        file: 'example.tsx',
      })

      expect(
        skipped
          .filter(candidate => candidate.mutator === 'string-literal')
          .map(({ reason, rule, by }) => ({ reason, rule, by })),
      ).toStrictEqual([
        {
          by: {
            start: source.indexOf('role'),
            mutator: 'jsx-element',
            id: null,
          },
          reason:
            "it gives the element its implicit role, as jsx-element's removal of the attribute does",
          rule: 'implicit-role',
        },
      ])
    },
  )

  it('ignores a quoted JSX attribute value under an ignore comment', () => {
    let source = [
      'x = (',
      '  <a',
      '    // mootant-ignore-next-line string-literal',
      '    href="/reset"',
      '  />',
      ')',
    ].join('\n')

    expect(
      runMutator('string-literal', source, { file: 'example.tsx' }).map(
        mutant => mutant.status,
      ),
    ).toStrictEqual(['Ignored'])
  })

  it('drops the coarse return of a component for its quoted JSX attribute values', () => {
    expect(
      listSkipped(
        'return-value',
        'function Field() { return <input type="password" /> }',
        { file: 'example.tsx' },
      ),
    ).toStrictEqual([
      '<input type="password" /> -> undefined (subsumed solitary)',
    ])
  })

  it.each<{ setup: MutatorSetup; expected: string[]; source: string }>([
    {
      setup: { mutators: { condition: 'off' } },
      source: "x = active ? 'on' : ''",
      expected: ["'' -> 'mootant'"],
    },
    {
      source: "function f(title: string) { x = title || 'untitled' }",
      setup: { mutators: { 'logical-operator': 'off' } },
      expected: [],
    },
    {
      setup: { mutators: { 'logical-operator': 'off' } },
      source: "if (ok && map.has('key')) run()",
      expected: [],
    },
  ])(
    'keeps the static owner of $source with $setup',
    ({ expected, source, setup }) => {
      expect(mutate(source, setup)).toStrictEqual(expected)
    },
  )

  it.each<{ expected: string[]; source: string }>([
    { expected: ["'' -> 'mootant'"], source: "if (!'') run()" },
    { source: "x = 'k' in map", expected: [] },
    {
      source: [
        'declare let answer: string',
        "x = answer.toLowerCase() === 'yes'",
      ].join('\n'),
      expected: [],
    },
  ])(
    'decides the literal of $source with its owner',
    ({ expected, source }) => {
      expect(mutate(source)).toStrictEqual(expected)
    },
  )

  it.each<[string, string[]]>([
    [
      `declare let s: string; a = s === 'x'; if (s.includes('a')) run(); f = run\`tag \${s}\`; g = Symbol('desc'); x = { ['k']: 1 }; switch (s) { case 'c': break }`,
      [
        "'x' -> '' (subsumed O4)",
        "'a' -> '' (owned O8)",
        `\`tag \${s}\` -> \`\${s}\` (noise tagged-template)`,
        "'desc' -> '' (noise symbol-description)",
        "'k' -> '' (noise property-key)",
        "'c' -> '' (noise case-label)",
      ],
    ],
    [
      `declare let t: string | undefined; declare let u: string; x = u || 'a'; y = t || 'a'; z = ok ? \`a\${s}\` : ''; function f() { throw new TypeError(\`bad \${u}\`) } run(); 'bare'`,
      [
        "'a' -> '' (owned O16)",
        "'a' -> '' (subsumed R7)",
        `\`a\${s}\` -> '' (owned O19)`,
        `\`bad \${u}\` -> '' (noise error-message)`,
        "'bare' -> '' (noise bare-string)",
      ],
    ],
  ])('lists the skipped mutants of %s', (source, expected) => {
    expect(listSkipped('string-literal', source)).toStrictEqual(expected)
  })

  it.each<[string, string[]]>([
    [
      'x = <b className="badge" class="tag" style="color: red" data-testid="badge" title="Bold" />',
      [
        '"badge" -> "" (noise jsx-attribute)',
        '"tag" -> "" (noise jsx-attribute)',
        '"color: red" -> "" (noise jsx-attribute)',
        '"badge" -> "" (noise jsx-attribute)',
        '"Bold" -> "" (noise jsx-attribute)',
      ],
    ],
    [
      'x = <Button variant="primary" name="save" />',
      [
        '"primary" -> "" (noise jsx-attribute)',
        '"save" -> "" (noise jsx-attribute)',
      ],
    ],
    [
      'x = <a href="" aria-label="" />',
      [
        '"" -> "mootant" (noise jsx-attribute)',
        '"" -> "mootant" (noise jsx-attribute)',
      ],
    ],
    [
      'x = <div aria-hidden="false" aria-expanded="true" />',
      [
        '"false" -> "" (noise jsx-attribute)',
        '"true" -> "" (noise jsx-attribute)',
      ],
    ],
    [
      'x = <th aria-sort="ascending" aria-live="polite" />',
      [
        '"ascending" -> "" (noise jsx-attribute)',
        '"polite" -> "" (noise jsx-attribute)',
      ],
    ],
    ['x = <svg aria-hidden="true" />', ['"true" -> "" (noise jsx-attribute)']],
    [
      'x = <input disabled="disabled" value="x" />',
      [
        '"disabled" -> "" (noise jsx-attribute)',
        '"x" -> "" (noise jsx-attribute)',
      ],
    ],
    ['x = <ol type="1" />', ['"1" -> "" (noise jsx-attribute)']],
    [
      'x = <svg><linearGradient id="fill" /><use href="#icon" /></svg>',
      [
        '"fill" -> "" (noise jsx-attribute)',
        '"#icon" -> "" (noise jsx-attribute)',
      ],
    ],
    ['x = <a xlink:href="#icon" />', ['"#icon" -> "" (noise jsx-attribute)']],
    [
      'x = <nav role="navigation" />',
      ['"navigation" -> "" (equivalent default-option)'],
    ],
    [
      'x = <img alt="" role="none" />',
      [
        '"" -> "mootant" (noise jsx-attribute)',
        '"none" -> "" (equivalent default-option)',
      ],
    ],
    ['x = <input type="text" />', ['"text" -> "" (equivalent default-option)']],
    ['x = <span role="alert" />', ['"alert" -> "" (owned implicit-role)']],
    [
      'x = <a href={url} role="link" />',
      ['"link" -> "" (owned implicit-role)'],
    ],
    [
      'x = <my-status role="status" />',
      ['"status" -> "" (invalid invalid-target)'],
    ],
    [
      'x = <span role="sta&#116;us" />',
      ['"sta&#116;us" -> "" (invalid invalid-target)'],
    ],
    ['x = <my-input aria-label="x" />', ['"x" -> "" (invalid invalid-target)']],
    [
      'x = <button is="fancy-button" name="x" />',
      [
        '"fancy-button" -> "" (noise jsx-attribute)',
        '"x" -> "" (invalid invalid-target)',
      ],
    ],
    [
      String.raw`x = <input placeholder="\d+" />`,
      [String.raw`"\d+" -> "" (invalid invalid-target)`],
    ],
    [
      'x = <a aria-label="a &amp; b" />',
      ['"a &amp; b" -> "" (invalid invalid-target)'],
    ],
    [
      'x = <a aria-label="a\n  b" />',
      ['"a\n  b" -> "" (invalid invalid-target)'],
    ],
    ['x = <a aria-label="a\tb" />', ['"a\tb" -> "" (invalid invalid-target)']],
  ])(
    'lists the skipped quoted JSX attribute values of %s',
    (source, expected) => {
      expect(
        listSkipped('string-literal', source, { file: 'example.tsx' }),
      ).toStrictEqual(expected)
    },
  )

  it.each<{ heuristic: boolean; source: string; reason: string; rule: string }>(
    [
      {
        reason: 'it only changes the quoted value of a JSX attribute',
        source: 'x = <a className="badge" />',
        rule: 'jsx-attribute',
        heuristic: false,
      },
      {
        reason:
          "Mootant cannot switch a mutant on for a quoted JSX attribute value that a compiler such as Solid's reads another way once it is in braces",
        source: 'x = <my-input aria-label="x" />',
        rule: 'invalid-target',
        heuristic: true,
      },
      {
        reason:
          'Mootant cannot switch a mutant on for a quoted JSX attribute value with a backslash, a control character such as a line break, or a character reference',
        source: 'x = <a aria-label="a &amp; b" />',
        rule: 'invalid-target',
        heuristic: false,
      },
      {
        reason:
          'an input with an empty or unknown type is a text input, which this input already is',
        source: "x = <input type={'search box'} />",
        rule: 'default-option',
        heuristic: false,
      },
      {
        reason:
          'it only changes the state a JSX attribute takes from a string in braces',
        source: "x = <a aria-current={'page'} />",
        rule: 'jsx-attribute',
        heuristic: false,
      },
      {
        reason:
          "it gives the element its implicit role, as jsx-element's removal of the attribute does",
        source: 'x = <span role="alert" />',
        rule: 'implicit-role',
        heuristic: false,
      },
      {
        reason:
          'it gives the element its implicit role, which the element already has',
        source: 'x = <nav role="navigation" />',
        rule: 'default-option',
        heuristic: false,
      },
      {
        reason:
          'it gives the element its implicit role, which the element already has',
        source: "x = <nav role={'navigation'} />",
        rule: 'default-option',
        heuristic: false,
      },
      {
        reason:
          'it gives the element its implicit role, which the element already has',
        source: 'x = <header role="banner" />',
        rule: 'default-option',
        heuristic: true,
      },
      {
        reason:
          'it gives the element its implicit role, which the element already has',
        source: "x = <div><footer role={'contentinfo'} /></div>",
        rule: 'default-option',
        heuristic: true,
      },
      {
        reason:
          'it gives the element its implicit role, which the element already has',
        source: 'x = <body><aside role="complementary" /></body>',
        rule: 'default-option',
        heuristic: false,
      },
      {
        reason:
          'it gives the element its implicit role, which the element already has',
        source: 'x = <body><Theme><header role="banner" /></Theme></body>',
        rule: 'default-option',
        heuristic: true,
      },
    ],
  )(
    'explains the skipped string of $source',
    ({ heuristic, source, reason, rule }) => {
      let { skipped } = generateCandidates(source, { file: 'example.tsx' })

      expect(
        skipped
          .filter(candidate => candidate.mutator === 'string-literal')
          .map(candidate => [
            candidate.rule,
            candidate.reason,
            candidate.heuristic,
          ]),
      ).toStrictEqual([[rule, reason, heuristic]])
    },
  )

  it.each<[string, string[]]>([
    [
      "x = new RegExp('^a', 'g')",
      ["'^a' -> '' (noise regex-argument)", "'g' -> '' (noise regex-argument)"],
    ],
    [`x = RegExp(\`^\${a}$\`)`, [`\`^\${a}$\` -> '' (noise regex-argument)`]],
    [`x = RegExp(\`\${a}a$\`)`, [`\`\${a}a$\` -> '' (noise regex-argument)`]],
    [`x = RegExp(\`^\${a()}$\`)`, []],
    ["x = RegExp(('a' as string))", ["'a' -> '' (noise regex-argument)"]],
    [
      `x = RegExp(\`^\${a()}\`, 'g')`,
      [`\`^\${a()}\` -> \`\${a()}\` (duplicate duplicate)`],
    ],
    ["x = RegExp('(', 'g')", ["'(' -> '' (noise regex-argument)"]],
    ["x = RegExp('a', flags)", []],
    ["let RegExp = f\nx = RegExp('a')", []],
  ])('skips the RegExp arguments of %s', (source, expected) => {
    expect(listSkipped('string-literal', source)).toStrictEqual(expected)
  })

  it.each<[string, string[]]>([
    [`x = RegExp(\`^\${a}\`, 'g')`, ["'g' -> ''"]],
    [`x = RegExp(\`\${a()}a$\`)`, [`\`\${a()}a$\` -> \`\${a()}\``]],
    ["x = RegExp('(', 'g')", ["'g' -> ''"]],
    ["x = RegExp('a', flags)", ["'a' -> ''"]],
    ["x = f('a', 'g')", ["'a' -> ''", "'g' -> ''"]],
  ])('keeps the strings of %s', (source, expected) => {
    expect(mutate(source)).toStrictEqual(expected)
  })

  it('keeps the flags of a RegExp call when regex-flag is off', () => {
    expect(
      mutate("x = new RegExp('^a$', 'mi')", {
        mutators: { 'regex-flag': 'off' },
      }),
    ).toStrictEqual(["'mi' -> ''"])
  })

  it('keeps the flags of a RegExp call whose regex-flag mutants are ignored', () => {
    expect(
      mutate(
        "// mootant-ignore-next-line regex-flag\nx = new RegExp('^a$', 'mi')",
      ),
    ).toStrictEqual(["'mi' -> ''"])
  })
})
