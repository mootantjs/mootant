import type { TemplateCompilers } from '../../types/source/template-compilers'
import type { PresetSettings } from '../../types/config/preset-settings'
import type { Diagnostic } from '../../types/mutant/diagnostic'

import { getComponentFramework } from './get-component-framework'
import { loadSvelteCompiler } from './load-svelte-compiler'
import { loadVueCompiler } from './load-vue-compiler'

/**
 * Compilers of the templates of the listed components and the warnings about
 * those that cannot be loaded.
 */
export interface LoadedCompilers {
  /**
   * Compiler of each framework that has a listed component; null for any other
   * framework, for one whose compiler cannot be loaded, and for every framework
   * with `templates` off.
   */
  compilers: TemplateCompilers

  /**
   * One `template-skipped` warning per framework whose compiler cannot be
   * loaded.
   */
  diagnostics: Diagnostic[]
}

/**
 * Loads the compilers that read the templates of the listed components: with
 * the `templates` setting on, the Svelte compiler when a Svelte component is
 * listed, and the Vue template compiler when a Vue component is; when one
 * cannot be, one warning says that the templates of its framework are not
 * mutated.
 *
 * @param files - Paths of the listed files, whose extensions tell the
 *   framework.
 * @param settings - Settings whose `templates` tells whether to load the
 *   compilers and warn about those that cannot be loaded: those of the run, or
 *   `{ templates: true }` to host the mutants as `mootant run` does.
 * @param root - Project root the compilers are resolved from.
 * @returns Compilers of the listed frameworks and the warnings about those that
 *   cannot be loaded.
 */
export async function loadTemplateCompilers(
  files: readonly string[],
  settings: Pick<PresetSettings, 'templates'>,
  root: string,
): Promise<LoadedCompilers> {
  let diagnostics: Diagnostic[] = []
  let frameworks = new Set(
    settings.templates ? files.map(file => getComponentFramework(file)) : [],
  )
  let compilers: TemplateCompilers = {
    svelte: frameworks.has('svelte') ? await loadSvelteCompiler(root) : null,
    vue: frameworks.has('vue') ? await loadVueCompiler(root) : null,
  }
  for (let [framework, name, pack] of [
    ['svelte', 'Svelte', 'the svelte package, version 5 or later,'],
    ['vue', 'Vue', 'the @vue/compiler-dom package, version 3.5 or later,'],
  ] as const) {
    if (frameworks.has(framework) && compilers[framework] === null) {
      diagnostics.push({
        message: `${name} templates are not mutated, because ${pack} cannot be loaded. Install it, or set "templates" to false to hide this warning.`,
        code: 'template-skipped',
        severity: 'warning',
        column: null,
        line: null,
        file: null,
      })
    }
  }
  return { diagnostics, compilers }
}
