import { describe, expect, it } from 'vitest'

import type { ImportedName } from '../../../types/syntax/imported-name'

import { getSharedImports } from '../../../core/syntax/get-shared-imports'
import { analyzePrograms } from '../../helpers/analyze-programs'

/**
 * Lists the names that the other script blocks of a file share with each of its
 * script blocks.
 *
 * @param file - Path of the file, whose extension tells the framework.
 * @param lines - Lines of the file.
 * @returns The shared names of every script block in block order, as entries,
 *   or null for a block that gets no entry.
 */
function listSharedImports(
  file: string,
  lines: string[],
): ([string, ImportedName | null][] | null)[] {
  let scripts = analyzePrograms(file, lines.join('\n')).filter(
    analyzed => analyzed.expressions === null,
  )
  let shared = getSharedImports(file, scripts)
  return scripts.map(({ program }) => {
    let names = shared.get(program)
    return names ? [...names] : null
  })
}

describe('getSharedImports', () => {
  it('shares the top-level imports of the script blocks of a Vue component both ways', () => {
    expect(
      listSharedImports('App.vue', [
        '<script>',
        "import { ref } from 'vue'",
        "import Card from './Card.vue'",
        'export default { components: { Card } }',
        '</script>',
        '<script setup>',
        "import * as api from './api'",
        "import { 'a-b' as ab } from 'm'",
        'ref(api, ab)',
        '</script>',
      ]),
    ).toStrictEqual([
      [
        ['api', { kind: 'namespace', source: './api', name: null }],
        ['ab', { kind: 'named', name: 'a-b', source: 'm' }],
      ],
      [
        ['ref', { source: 'vue', kind: 'named', name: 'ref' }],
        ['Card', { source: './Card.vue', name: 'default', kind: 'named' }],
      ],
    ])
  })

  it('shares the top-level imports of the module and instance scripts of a Svelte component', () => {
    expect(
      listSharedImports('Card.svelte', [
        '<script module>',
        "import { tick } from 'svelte'",
        '</script>',
        '<script>',
        "import { onMount } from 'svelte'",
        'onMount(tick)',
        '</script>',
      ]),
    ).toStrictEqual([
      [['onMount', { source: 'svelte', name: 'onMount', kind: 'named' }]],
      [['tick', { source: 'svelte', kind: 'named', name: 'tick' }]],
    ])
  })

  it('shares other top-level names as null and no type-only imports or nested names', () => {
    expect(
      listSharedImports('App.vue', [
        '<script lang="ts">',
        "import type { Props } from './props'",
        "import { type Emits, ref } from 'vue'",
        'const count = ref(0)',
        'function f() { let inner = 1 }',
        'class Store {}',
        '{ var hoisted = 1 }',
        "import legacy = require('legacy')",
        '</script>',
        '<script setup lang="ts">',
        'count.value++',
        '</script>',
      ]),
    ).toStrictEqual([
      [],
      [
        ['ref', { source: 'vue', kind: 'named', name: 'ref' }],
        ['count', null],
        ['f', null],
        ['Store', null],
        ['hoisted', null],
        ['legacy', null],
      ],
    ])
  })

  it('shares a name that two other blocks declare only when both import the same export', () => {
    expect(
      listSharedImports('App.vue', [
        '<script>',
        "import { ref, watch, computed as c } from 'vue'",
        "import * as ns from 'vue'",
        'const raw = 1',
        '</script>',
        '<script setup>',
        "import { ref } from 'vue'",
        "import { watch } from '@vue/runtime-core'",
        "import { reactive as c, '*' as ns } from 'vue'",
        'const raw = 2',
        '</script>',
        '<script>',
        'ref(watch, c, ns, raw)',
        '</script>',
      ])[2],
    ).toStrictEqual([
      ['ref', { source: 'vue', kind: 'named', name: 'ref' }],
      ['watch', null],
      ['c', null],
      ['ns', null],
      ['raw', null],
    ])
  })

  it.each([
    ['a.ts', ["import { ref } from 'vue'", 'ref()'], [null]],
    ['store.svelte.ts', ["import { tick } from 'svelte'", 'tick()'], [null]],
    [
      'Page.astro',
      ['---', "import { a } from 'm'", '---', '<script>a()</script>'],
      [null, null],
    ],
  ])('shares no names in %s', (file, lines, expected) => {
    expect(listSharedImports(file, lines)).toStrictEqual(expected)
  })
})
