import { describe, expect, it } from 'vitest'
import * as svelte from 'svelte/compiler'
import * as vue from '@vue/compiler-dom'

import { parseSource } from '../../../core/parser/parse-source'

describe('parseSource', () => {
  it('parses a file without a template', () => {
    let parsed = parseSource('example.ts', 'run()', { svelte, vue })

    expect(parsed.file).toBe('example.ts')
    expect(parsed.scripts.map(script => script.text)).toStrictEqual(['run()'])
    expect(parsed.template).toBeNull()
  })

  it('parses every script block of a component and its template with the compilers', () => {
    let source = [
      '<script>run()</script>',
      '<script setup lang="ts">go()</script>',
      '<template>{{ a }}</template>',
    ].join('\n')
    let parsed = parseSource('Example.vue', source, { svelte: null, vue })

    expect(parsed.scripts.map(script => script.text.trim())).toStrictEqual([
      'run()',
      'go()',
    ])
    expect(parsed.template?.parsed).toMatchObject({
      language: 'typescript',
      file: 'Example.vue',
    })
    expect(parseSource('Example.vue', source).template).toBeNull()
  })

  it('leaves out a template that does not parse', () => {
    expect(
      parseSource('Example.svelte', '{#if a}', { vue: null, svelte }).template,
    ).toBeNull()
  })

  it('throws when a script does not parse', () => {
    expect(() => parseSource('example.ts', 'let =')).toThrow(
      'The original text of example.ts does not parse.',
    )
    expect(() => parseSource('Example.vue', '<script>let =</script>')).toThrow(
      'The original text of Example.vue does not parse.',
    )
  })
})
