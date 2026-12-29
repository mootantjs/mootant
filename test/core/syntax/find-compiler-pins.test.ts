import { describe, expect, it } from 'vitest'

import { createDeclarationCheck } from '../../../core/syntax/create-declaration-check'
import { findCompilerPins } from '../../../core/syntax/find-compiler-pins'
import { createTestFile } from '../../helpers/create-test-file'

/**
 * Scope of the packages of a translation library whose macro modules end in
 * `/macro`.
 */
// spell-checker: disable-next-line
const TRANSLATION_SCOPE = '@lingui'

/**
 * Finds the pins of the build-time macros in a JSX snippet.
 *
 * @param lines - Lines of the program, joined with line feeds.
 * @returns Pinned text of every pin and whether it skips the changes inside.
 */
function macros(lines: string[]): (undefined | boolean | string)[][] {
  let source = lines.join('\n')
  let { sourceCode, tree } = createTestFile(source, 'example.tsx')
  return findCompilerPins(tree, 'example.tsx', {
    isDeclared: createDeclarationCheck(tree, sourceCode, null),
    sourceCode,
  }).map(entry => [source.slice(entry.start, entry.end), entry.inside])
}

/**
 * Finds the pins of a snippet and shows them as text.
 *
 * @param source - Text of the program.
 * @param file - Path that tells the framework.
 * @returns Pinned text and region text of every pin.
 */
function pin(source: string, file: string): string[][] {
  let { sourceCode, tree } = createTestFile(source)
  return findCompilerPins(tree, file, {
    isDeclared: createDeclarationCheck(tree, sourceCode, null),
    sourceCode,
  }).map(entry => [
    source.slice(entry.start, entry.end),
    source.slice(entry.region.start, entry.region.end),
  ])
}

/**
 * Finds the changes that the pins of a snippet of a Svelte component skip.
 *
 * @param source - Text of the program.
 * @returns Pinned text and the changes it skips, when not every change.
 */
function changes(source: string): (undefined | string)[][] {
  let { sourceCode, tree } = createTestFile(source)
  return findCompilerPins(tree, 'App.svelte', {
    isDeclared: createDeclarationCheck(tree, sourceCode, null),
    sourceCode,
  }).map(entry => [source.slice(entry.start, entry.end), entry.only])
}

/**
 * Finds the reasons of the pins of a snippet.
 *
 * @param source - Text of the program.
 * @param file - Path that tells the framework.
 * @returns Reason of every pin.
 */
function reasons(source: string, file: string): string[] {
  let { sourceCode, tree } = createTestFile(source)
  return findCompilerPins(tree, file, {
    isDeclared: createDeclarationCheck(tree, sourceCode, null),
    sourceCode,
  }).map(entry => entry.reason)
}

describe('findCompilerPins', () => {
  it('pins nothing outside Svelte and Vue files', () => {
    expect(pin('let count = $state(0); defineProps()', 'a.ts')).toStrictEqual(
      [],
    )
  })

  it.each([
    'App.svelte',
    'store.svelte.ts',
    'store.svelte.js',
    'tally.svelte.store.js',
    'store.svelte.test.ts',
  ])('pins a rune call within its initializer in %s', file => {
    expect(pin('let count = ($state(0))', file)).toStrictEqual([
      ['$state(0)', '($state(0))'],
      ['$state', '$state'],
    ])
    expect(reasons('let count = $state(0)', file)).toStrictEqual([
      'it would move a Svelte rune call out of the place the compiler accepts it in',
      'it would part the name of a Svelte rune from the call the compiler requires it in',
    ])
  })

  it('pins a rune field of a constructor within the constructor body', () => {
    let source = 'class A { constructor() { this.n = $state(0) } }'

    expect(pin(source, 'App.svelte')).toStrictEqual([
      ['$state(0)', '{ this.n = $state(0) }'],
      ['$state', '$state'],
    ])
  })

  it('pins only the name of a rune call that is not in place', () => {
    expect(pin('use($state(0)); defineProps()', 'App.svelte')).toStrictEqual([
      ['$state', '$state'],
    ])
  })

  it.each(['svelte.ts.bak', 'a.svelte.json', 'a.svelte.d'])(
    'pins nothing in %s',
    file => {
      expect(pin('let count = $state(0)', file)).toStrictEqual([])
    },
  )

  it('pins a $inspect.trace call within the body of its function', () => {
    let source = 'let a = $derived.by(() => { $inspect.trace(); return 1 })'

    expect(pin(source, 'App.svelte')).toStrictEqual([
      [
        '$derived.by(() => { $inspect.trace(); return 1 })',
        '$derived.by(() => { $inspect.trace(); return 1 })',
      ],
      ['$derived', '$derived'],
      ['$inspect.trace()', '{ $inspect.trace(); return 1 }'],
      ['$inspect', '$inspect'],
    ])
    expect(
      reasons("function f() { $inspect.trace('f') }", 'a.svelte.js'),
    ).toStrictEqual([
      'it would move a Svelte $inspect.trace call from the start of its function body, where the compiler accepts it',
      'it would part the name of a Svelte rune from the call the compiler requires it in',
    ])
    expect(pin('$inspect.trace()', 'App.svelte')).toStrictEqual([
      ['$inspect', '$inspect'],
    ])
    expect(pin('function f() { $inspect.trace() }', 'a.ts')).toStrictEqual([])
  })

  it('pins a call of a rune that the compiler checks as written within the call', () => {
    let source = [
      '$effect(() => a)',
      '$effect.pre(() => a)',
      '$inspect(a, b)',
      '$inspect(a).with(log)',
      'let snapshot = $state.snapshot(a)',
      'let stop = $effect.root(() => {})',
      'let eager = $state.eager(a)',
      'let tracking = $effect.tracking()',
      'log(a).with(b)',
    ].join('\n')

    expect(pin(source, 'App.svelte')).toStrictEqual([
      ['$effect(() => a)', '$effect(() => a)'],
      ['$effect', '$effect'],
      ['$effect.pre(() => a)', '$effect.pre(() => a)'],
      ['$effect', '$effect'],
      ['$inspect(a, b)', '$inspect(a, b)'],
      ['$inspect', '$inspect'],
      ['$inspect(a).with(log)', '$inspect(a).with(log)'],
      ['$inspect(a)', '$inspect(a)'],
      ['$inspect', '$inspect'],
      ['$state.snapshot(a)', '$state.snapshot(a)'],
      ['$state', '$state'],
      ['$effect.root(() => {})', '$effect.root(() => {})'],
      ['$effect', '$effect'],
      ['$state.eager(a)', '$state.eager(a)'],
      ['$state', '$state'],
      ['$effect', '$effect'],
    ])
    expect(changes(source)).toStrictEqual([
      ['$effect(() => a)', 'expression'],
      ['$effect', undefined],
      ['$effect.pre(() => a)', 'expression'],
      ['$effect', undefined],
      ['$inspect(a, b)', 'expression'],
      ['$inspect', undefined],
      ['$inspect(a).with(log)', 'expression'],
      ['$inspect(a)', 'expression'],
      ['$inspect', undefined],
      ['$state.snapshot(a)', 'argument'],
      ['$state', undefined],
      ['$effect.root(() => {})', 'argument'],
      ['$effect', undefined],
      ['$state.eager(a)', 'argument'],
      ['$state', undefined],
      ['$effect', undefined],
    ])
    expect(reasons('$effect(() => a)', 'store.svelte.ts')).toStrictEqual([
      'it would move a Svelte rune call out of the statement the compiler accepts it as',
      'it would part the name of a Svelte rune from the call the compiler requires it in',
    ])
    expect(reasons('$state.snapshot(a)', 'store.svelte.ts')).toStrictEqual([
      'it would change how many arguments a Svelte rune call has, which the compiler checks',
      'it would part the name of a Svelte rune from the call the compiler requires it in',
    ])
    expect(pin('$effect(() => a)', 'a.ts')).toStrictEqual([])
    expect(changes('let count = $state(0)')).toStrictEqual([
      ['$state(0)', undefined],
      ['$state', undefined],
    ])
  })

  it('pins a rune call that must stand as a statement within the parentheses and types around it', () => {
    let source = '(($effect(sync)));\n(($inspect(a)).with(log) as any);'

    expect(pin(source, 'App.svelte')).toStrictEqual([
      ['$effect(sync)', '(($effect(sync)))'],
      ['$effect', '$effect'],
      ['($inspect(a)).with(log)', '(($inspect(a)).with(log) as any)'],
      ['$inspect(a)', '($inspect(a))'],
      ['$inspect', '$inspect'],
    ])
  })

  it('pins the with call of $inspect that it reads through parentheses or a type', () => {
    let source = [
      '($inspect(a)).with(log);',
      '$inspect(b)!.with(log);',
      '($inspect(c) as Inspect).with(log)',
    ].join('\n')

    expect(changes(source)).toStrictEqual([
      ['($inspect(a)).with(log)', 'expression'],
      ['$inspect(a)', 'expression'],
      ['$inspect', undefined],
      ['$inspect(b)!.with(log)', 'expression'],
      ['$inspect(b)', 'expression'],
      ['$inspect', undefined],
      ['($inspect(c) as Inspect).with(log)', 'expression'],
      ['$inspect(c)', 'expression'],
      ['$inspect', undefined],
    ])
  })

  it('pins the name of a rune within the parentheses around it', () => {
    let source = [
      '$effect(sync);',
      '($effect.pre)(sync);',
      '(($state) as Rune).snapshot(a);',
      'let tracking = $effect.tracking()',
    ].join('\n')

    expect(pin(source, 'App.svelte')).toStrictEqual([
      ['$effect(sync)', '$effect(sync)'],
      ['$effect', '$effect'],
      ['($effect.pre)(sync)', '($effect.pre)(sync)'],
      ['$effect', '$effect'],
      ['(($state) as Rune).snapshot(a)', '(($state) as Rune).snapshot(a)'],
      ['$state', '(($state) as Rune)'],
      ['$effect', '$effect'],
    ])
    expect(reasons('$effect.tracking()', 'App.svelte')).toStrictEqual([
      'it would part the name of a Svelte rune from the call the compiler requires it in',
    ])
    expect(pin('let props = custom.$props()', 'App.svelte')).toStrictEqual([])
    expect(
      pin('class A { m() { this.$state() } }', 'App.svelte'),
    ).toStrictEqual([])
    expect(pin('($state?.snapshot)(a)', 'App.svelte')).toStrictEqual([
      ['($state?.snapshot)(a)', '($state?.snapshot)(a)'],
      ['$state', '$state'],
    ])
  })

  it('pins a call of a name that only a declaration the compiler strips declares', () => {
    let source = [
      'declare function $state<T>(value: T): T',
      'declare let $effect: (run: () => void) => void',
      'let count = $state(0)',
      '$effect(() => count)',
    ].join('\n')

    expect(changes(source)).toStrictEqual([
      ['$state(0)', undefined],
      ['$state', undefined],
      ['$effect(() => count)', 'expression'],
      ['$effect', undefined],
    ])
    expect(
      pin(
        [
          'function $state<T>(value: T): T',
          'function $state(value) { return value }',
          'let count = $state(0)',
        ].join('\n'),
        'App.svelte',
      ),
    ).toStrictEqual([])
  })

  it('pins no call of a name that a block of a Svelte template declares around it', () => {
    let source = '$effect(1, 2); ($inspect(a)).with(log); $inspect(b)'
    let { sourceCode, tree } = createTestFile(source)
    let isDeclared = createDeclarationCheck(tree, sourceCode, [
      { declared: ['$effect'], wrap: 'value', start: 0, end: 13 },
      { declared: ['$inspect'], wrap: 'value', start: 15, end: 38 },
      { wrap: 'value', start: 40, end: 51 },
    ])

    expect(
      findCompilerPins(tree, 'App.svelte', { isDeclared, sourceCode }).map(
        entry => source.slice(entry.start, entry.end),
      ),
    ).toStrictEqual(['$inspect(b)', '$inspect'])
  })

  it('pins no call of a name that the code declares, which the compiler reads as a plain call', () => {
    let source = [
      'function watch($effect, $state, $inspect) {',
      '  $effect(() => a)',
      '  $effect.pre(() => a)',
      '  $inspect(a).with(log)',
      '  let count = $state(0)',
      '  let snapshot = $state.snapshot(a)',
      '  $inspect.trace()',
      '}',
    ].join('\n')

    expect(pin(source, 'App.svelte')).toStrictEqual([])
  })

  it('pins a Vue compiler macro within its top-level statement', () => {
    let source = 'let props = withDefaults(defineProps(), { a: 1 })'

    expect(pin(source, 'Card.vue')).toStrictEqual([
      [
        'withDefaults(defineProps(), { a: 1 })',
        'let props = withDefaults(defineProps(), { a: 1 })',
      ],
      ['defineProps()', 'let props = withDefaults(defineProps(), { a: 1 })'],
    ])
    expect(pin('if (a) { defineExpose() }', 'Card.vue')).toStrictEqual([
      ['defineExpose()', 'if (a) { defineExpose() }'],
    ])
    expect(reasons('defineSlots()', 'Card.vue')).toStrictEqual([
      'it would move a Vue compiler macro out of the top level of the script, where the compiler reads it',
    ])
  })

  it('pins the model name of defineModel', () => {
    expect(
      pin("defineModel(('open'), { default: 1 })", 'Card.vue'),
    ).toStrictEqual([
      [
        "defineModel(('open'), { default: 1 })",
        "defineModel(('open'), { default: 1 })",
      ],
      ["'open'", "('open')"],
    ])
    expect(reasons("defineModel('open')", 'Card.vue')[1]).toBe(
      'the Vue compiler reads the model name of defineModel as written, so the code that switches mutants on would rename the model',
    )
    expect(pin('defineModel(`open`)', 'Card.vue')).toStrictEqual([
      ['defineModel(`open`)', 'defineModel(`open`)'],
      ['`open`', '`open`'],
    ])
    expect(pin(`defineModel(\`a\${b}\`)`, 'Card.vue')).toHaveLength(1)
    expect(pin('defineModel({ default: 1 })', 'Card.vue')).toHaveLength(1)
    expect(pin('defineModel(1)', 'Card.vue')).toHaveLength(1)
  })

  it('pins the props that defineProps declares', () => {
    expect(pin("defineProps(['a', ...b])", 'Card.vue')).toStrictEqual([
      ["defineProps(['a', ...b])", "defineProps(['a', ...b])"],
      ["['a', ...b]", "['a', ...b]"],
      ["'a'", "'a'"],
      ['...b', '...b'],
    ])
    expect(pin("defineProps(['a', , 'b'])", 'Card.vue')).toHaveLength(4)
    expect(pin('defineProps({ a: Number })', 'Card.vue')).toStrictEqual([
      ['defineProps({ a: Number })', 'defineProps({ a: Number })'],
      ['{ a: Number }', '{ a: Number }'],
    ])
    expect(
      pin("defineProps((['a', ('b')] as const))", 'Card.vue').slice(1),
    ).toStrictEqual([
      ["['a', ('b')]", "(['a', ('b')] as const)"],
      ["'a'", "'a'"],
      ["'b'", "('b')"],
    ])
    expect(reasons('defineProps([])', 'Card.vue')[1]).toBe(
      'the Vue compiler reads the props that defineProps declares as written, so the code that switches mutants on would hide them from it',
    )
  })

  it('pins nothing else in the arguments of a macro', () => {
    expect(pin('defineProps(...a); defineEmits()', 'Card.vue')).toStrictEqual([
      ['defineProps(...a)', 'defineProps(...a);'],
      ['defineEmits()', 'defineEmits()'],
    ])
    expect(pin('defineProps(props)', 'Card.vue')).toHaveLength(1)
    expect(pin("defineEmits(['a'])", 'Card.vue')).toHaveLength(1)
  })

  it('pins the JSX elements, calls and tagged templates of a build-time macro', () => {
    expect(
      macros([
        `import { Trans, Plural } from '${TRANSLATION_SCOPE}/react/macro'`,
        `import { t, plural } from '${TRANSLATION_SCOPE}/core/macro'`,
        "import fbt from 'fbt'",
        "import styled from 'twin.macro'",
        'let a = <Trans>Read the <a href={href}>docs</a></Trans>',
        "let b = <Plural value={count} one='# book' other='# books' />",
        "let c = plural(count, { one: '#', other: '#' })",
        'let d = t`Hello`',
        "let e = <fbt desc='greeting'>Hi <fbt:param name='name'>{name}</fbt:param></fbt>",
        "let f = fbt('Hi', 'greeting')",
        'let g = styled.button`color: red`',
        'let h = <Other>{t`Bye`}</Other>',
      ]),
    ).toStrictEqual([
      ['<Trans>Read the <a href={href}>docs</a></Trans>', true],
      ["<Plural value={count} one='# book' other='# books' />", true],
      ["plural(count, { one: '#', other: '#' })", true],
      ['t`Hello`', true],
      [
        "<fbt desc='greeting'>Hi <fbt:param name='name'>{name}</fbt:param></fbt>",
        true,
      ],
      ["fbt('Hi', 'greeting')", true],
      ['styled.button`color: red`', true],
      ['t`Bye`', true],
    ])
  })

  it('pins a macro by the root of a member tag or callee', () => {
    expect(
      macros([
        `import * as macros from '${TRANSLATION_SCOPE}/macro'`,
        'let a = <macros.Trans.Inner>Hi</macros.Trans.Inner>',
        'let b = macros.t`Hi`',
        'let c = macros.plural?.(count)',
      ]),
    ).toStrictEqual([
      ['<macros.Trans.Inner>Hi</macros.Trans.Inner>', true],
      ['macros.t`Hi`', true],
      ['macros.plural?.(count)', true],
    ])
  })

  it.each(['./tw.macro.js', './tw.macro.cjs', 'tw/macro.js'])(
    'pins the macro of %s',
    source => {
      expect(
        macros([`import tw from '${source}'`, 'let a = tw`p-2`']),
      ).toStrictEqual([['tw`p-2`', true]])
    },
  )

  it('pins no name that another declaration shadows', () => {
    expect(
      macros([
        `import { t, Trans } from '${TRANSLATION_SCOPE}/macro'`,
        'let a = timers.map(t => t.delay(a + b))',
        'function b(t) { return t`Hi` }',
        'function c({ Trans }) { return <Trans>Hi</Trans> }',
        'let d = t`Bye`',
      ]),
    ).toStrictEqual([['t`Bye`', true]])
  })

  it.each(['./tw.macro.mjs', './tw.macros.js', './macro.json'])(
    'pins no import of %s',
    source => {
      expect(
        macros([`import tw from '${source}'`, 'let a = tw`p-2`']),
      ).toStrictEqual([])
    },
  )

  it('pins no runtime import, type-only import, other name or other root', () => {
    expect(
      macros([
        `import { Trans } from '${TRANSLATION_SCOPE}/react'`,
        `import type { Plural } from '${TRANSLATION_SCOPE}/react/macro'`,
        `import { type Select, t } from '${TRANSLATION_SCOPE}/core/macro'`,
        "import { msg } from './messages.macros'",
        'let a = <Trans>Hi</Trans>',
        'let b = <Plural value={count} />',
        'let c = <Select value={count} />',
        "let d = <fbt:param name='name'>{name}</fbt:param>",
        'let e = msg`Hi`',
        'let f = this.t`Hi`',
        'let g = other(t)',
      ]),
    ).toStrictEqual([])
  })

  it('tells why it pins a macro', () => {
    let source = `import { Trans } from '${TRANSLATION_SCOPE}/react/macro'\nlet a = <Trans>Hi</Trans>`
    let { sourceCode, tree } = createTestFile(source, 'example.tsx')

    expect(
      findCompilerPins(tree, 'example.tsx', {
        isDeclared: createDeclarationCheck(tree, sourceCode, null),
        sourceCode,
      }),
    ).toStrictEqual([
      {
        reason: `the Trans macro of ${TRANSLATION_SCOPE}/react/macro reads the code inside it as written, so the code that switches mutants on would change what the macro builds`,
        region: { start: 52, end: 69 },
        inside: true,
        start: 52,
        end: 69,
      },
    ])
  })

  it('pins a macro in a Svelte or Vue program as well', () => {
    expect(
      pin(
        `import { t } from '${TRANSLATION_SCOPE}/core/macro'\nlet a = $state(t\`Hi\`)`,
        'App.svelte',
      ),
    ).toStrictEqual([
      ['$state(t`Hi`)', '$state(t`Hi`)'],
      ['$state', '$state'],
      ['t`Hi`', 't`Hi`'],
    ])
  })
})
