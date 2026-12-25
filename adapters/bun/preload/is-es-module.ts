import type { ModuleText, BunApi } from 'bun'

/**
 * Tells whether a text is surely an ES module for Bun: it exports or imports
 * something. An import of TypeScript that only types use is none, as Bun drops
 * it when it loads the module. Whether another text is CommonJS depends on its
 * extension, on what else it uses and on the `package.json` above it.
 *
 * @param bun - The object `Bun`, or its parser alone.
 * @param module - The text with its language.
 * @returns Whether it is one; false for a text with a syntax error.
 */
export function isEsModule(
  bun: Pick<BunApi, 'Transpiler'>,
  module: ModuleText,
): boolean {
  let { contents, loader } = module
  try {
    let parser = new bun.Transpiler({
      trimUnusedImports: loader.startsWith('ts'),
      loader,
    })
    let { exports, imports } = parser.scan(contents)
    return (
      exports.length > 0 ||
      imports.some(({ kind }) => kind === 'import-statement')
    )
  } catch {
    return false
  }
}
