import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as svelte from 'svelte/compiler'
import * as vue from '@vue/compiler-dom'

import { loadTemplateCompilers } from '../../../core/parser/load-template-compilers'
import { loadSvelteCompiler } from '../../../core/parser/load-svelte-compiler'
import { loadVueCompiler } from '../../../core/parser/load-vue-compiler'

vi.mock(import('../../../core/parser/load-svelte-compiler'), () => ({
  loadSvelteCompiler: vi.fn(),
}))

vi.mock(import('../../../core/parser/load-vue-compiler'), () => ({
  loadVueCompiler: vi.fn(),
}))

describe('loadTemplateCompilers', () => {
  beforeEach(() => {
    vi.mocked(loadSvelteCompiler).mockReset().mockResolvedValue(svelte)
    vi.mocked(loadVueCompiler).mockReset().mockResolvedValue(vue)
  })

  it('loads the compiler of each listed framework from the root', async () => {
    let files = ['src/a.svelte', 'src/b.svelte', 'src/c.vue', 'src/d.ts']

    await expect(
      loadTemplateCompilers(files, { templates: true }, '/repo'),
    ).resolves.toStrictEqual({
      compilers: { svelte, vue },
      diagnostics: [],
    })
    expect(loadSvelteCompiler).toHaveBeenCalledExactlyOnceWith('/repo')
    expect(loadVueCompiler).toHaveBeenCalledExactlyOnceWith('/repo')
  })

  it.each([
    { files: ['a.ts', 'b.astro'], name: 'without components', templates: true },
    {
      files: ['a.svelte', 'b.vue'],
      name: 'with templates off',
      templates: false,
    },
  ])('loads no compiler $name', async ({ templates, files }) => {
    await expect(
      loadTemplateCompilers(files, { templates }, '/repo'),
    ).resolves.toStrictEqual({
      compilers: { svelte: null, vue: null },
      diagnostics: [],
    })
    expect(loadSvelteCompiler).not.toHaveBeenCalled()
    expect(loadVueCompiler).not.toHaveBeenCalled()
  })

  it('warns once for each framework whose compiler cannot be loaded', async () => {
    vi.mocked(loadSvelteCompiler).mockResolvedValue(null)
    vi.mocked(loadVueCompiler).mockResolvedValue(null)
    let files = ['a.svelte', 'b.svelte', 'c.vue']

    await expect(
      loadTemplateCompilers(files, { templates: true }, '/repo'),
    ).resolves.toStrictEqual({
      diagnostics: [
        {
          message:
            'Svelte templates are not mutated, because the svelte package, version 5 or later, cannot be loaded. Install it, or set "templates" to false to hide this warning.',
          code: 'template-skipped',
          severity: 'warning',
          column: null,
          line: null,
          file: null,
        },
        {
          message:
            'Vue templates are not mutated, because the @vue/compiler-dom package, version 3.5 or later, cannot be loaded. Install it, or set "templates" to false to hide this warning.',
          code: 'template-skipped',
          severity: 'warning',
          column: null,
          line: null,
          file: null,
        },
      ],
      compilers: { svelte: null, vue: null },
    })
  })
})
