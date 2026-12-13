import type { TestSpecification } from 'vitest/node'

import { readImportSpecifiers } from '../../core/run/read-import-specifiers'

/**
 * Finds the test files that call `import()` with a specifier that is not a
 * plain string, such as a variable or a template literal with a substitution
 * (`readImportSpecifiers`). Vitest relates test files to source files through
 * its module graph, which holds such an import only when Vite resolves it, as
 * it does a template literal with a file extension; what the others load is
 * known only once the file runs. Type tests are left out, as they never run in
 * the workers. Each file is read once, whatever the number of projects that
 * include it.
 *
 * @param specifications - Test files of every project.
 * @returns The specifications of the test files that call one, in the given
 *   order.
 */
export async function findComputedImports(
  specifications: readonly TestSpecification[],
): Promise<TestSpecification[]> {
  let runnable = specifications.filter(({ pool }) => pool !== 'typescript')
  let computed = new Set<string>()
  await Promise.all(
    [...new Set(runnable.map(({ moduleId }) => moduleId))].map(async file => {
      if ((await readImportSpecifiers(file)).includes(null)) {
        computed.add(file)
      }
    }),
  )
  return runnable.filter(({ moduleId }) => computed.has(moduleId))
}
