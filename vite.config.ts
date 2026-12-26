import type { ResolvedConfig, PluginOption, BuildOptions } from 'vite'
import type { StringLiteral } from 'oxc-parser'
import type { Plugin } from 'vitest/config'

import { parseSync, Visitor } from 'oxc-parser'
import { readFile, rm } from 'node:fs/promises'
import { defineConfig, build } from 'vite'
import { createHash } from 'node:crypto'
import dts from 'vite-plugin-dts'
import path from 'node:path'

import { BUILD_HASH } from './core/cache/build-hash.ts'

/**
 * Triple-slash directive that makes TypeScript load another file of the
 * package: a `path` reference, or a `types` reference to a relative or rooted
 * name. TypeScript reads the tag in any letter case and attribute order.
 */
const FILE_REFERENCE =
  /^\/\s*<reference(?=\s).*?\s(?:path\s*=|types\s*=\s*["'][./])/iu

/**
 * Find the relative module specifiers of a declaration file: of imports,
 * exports, `import()` types, `import = require()` and module augmentations.
 * Parsing finds them, so text in comments does not count.
 *
 * @param filePath - Path of the declaration file.
 * @param content - Content of the declaration file.
 * @returns String literals of the relative specifiers.
 * @throws {Error} When the declaration file does not parse, or loads a file
 *   through a `/// <reference>` directive or a `#` subpath import, which the
 *   pruning of declaration files would not follow.
 */
function findRelativeSpecifiers(
  filePath: string,
  content: string,
): StringLiteral[] {
  let { comments, program, errors } = parseSync(filePath, content, {
    lang: 'dts',
  })
  if (errors.length > 0) {
    throw new Error(`Cannot parse ${filePath}: ${errors[0]!.message}`)
  }
  if (comments.some(comment => FILE_REFERENCE.test(comment.value))) {
    throw new Error(`Cannot follow the /// <reference> in ${filePath}.`)
  }
  let sources: StringLiteral[] = []

  /**
   * Collect a module specifier if it is relative.
   *
   * @param source - Module specifier, or null.
   * @throws {Error} When the specifier is a `#` subpath import.
   */
  function collect(source: StringLiteral | null): void {
    if (source?.value.startsWith('#')) {
      throw new Error(`Cannot follow ${source.value} in ${filePath}.`)
    }
    if (source?.value.startsWith('.')) {
      sources.push(source)
    }
  }

  let visitor = new Visitor({
    TSModuleDeclaration: node =>
      collect(node.id.type === 'Literal' ? node.id : null),
    TSExternalModuleReference: node => collect(node.expression),
    ExportNamedDeclaration: node => collect(node.source),
    ExportAllDeclaration: node => collect(node.source),
    ImportDeclaration: node => collect(node.source),
    TSImportType: node => collect(node.source),
  })
  visitor.visit(program)
  return sources
}

/**
 * Add `.js` to the relative module specifiers of an emitted declaration file,
 * so that consumers with `"moduleResolution": "NodeNext"` can resolve them;
 * TypeScript maps `.js` to the sibling `.d.ts` file.
 *
 * @param filePath - Output path of the declaration file.
 * @param content - Content of the declaration file.
 * @returns Declaration file with explicit extensions on relative specifiers.
 * @throws {Error} When the declaration file does not parse, or loads a file in
 *   a way that the pruning of declaration files would not follow.
 */
function beforeWriteFile(
  filePath: string,
  content: string,
): { content: string } {
  let output = content
  let lastFirst = findRelativeSpecifiers(filePath, content).toSorted(
    (a, b) => b.start - a.start,
  )
  for (let source of lastFirst) {
    if (!source.value.endsWith('.js')) {
      output = `${output.slice(0, source.end - 1)}.js${output.slice(source.end - 1)}`
    }
  }
  return { content: output }
}

/**
 * Check if a module is external. The HTML report embeds the styles, fonts and
 * icons of `@mootant/design`, so they are bundled and the package needs no
 * dependency on it.
 *
 * @param id - The module ID.
 * @returns True if the module is external, false otherwise.
 */
function external(id: string): boolean {
  return (
    !id.startsWith('.') &&
    !path.isAbsolute(id) &&
    !id.startsWith('@mootant/design/')
  )
}

/**
 * Path of a file of `@mootant/design` among the modules of the build. The
 * styles and fonts that the HTML report embeds land where the report keeps its
 * own files, not under the `node_modules` path of the package manager.
 */
const DESIGN_FILES = /^node_modules\/(?:.+\/)?@mootant\/design\//u

/**
 * Build options of each query that turns an import of a module into its bundled
 * code; the imported module becomes the entry of `lib`. `?inline-cjs` keeps
 * `node:` modules external, because the build otherwise stubs them silently. It
 * also drops JSDoc comments, which are about half of its code.
 */
const INLINE_BUNDLES: Record<string, BuildOptions> = {
  '?inline-cjs': {
    rolldownOptions: {
      output: { comments: { jsdoc: false } },
      external: /^node:/u,
    },
    lib: { formats: ['cjs'] },
    minify: false,
  },
  '?inline-script': {
    lib: { name: 'mootantReport', formats: ['iife'] },
    minify: true,
  },
}

/**
 * Bundles a module and its imports into one file and exports the code as a
 * string, for an import that ends with a query of the table. The HTML report
 * embeds its browser client with `?inline-script`, so the package needs no
 * separate asset. The Jest adapter gets the CommonJS code of its child modules
 * with `?inline-cjs`, to write them to disk for Jest and its workers to load.
 *
 * @returns Vite plugin.
 */
function inlineBundle(): Plugin {
  return {
    async load(id) {
      let bundle = Object.entries(INLINE_BUNDLES).find(([query]) =>
        id.endsWith(query),
      )
      if (!bundle) {
        return null
      }
      let [query, options] = bundle
      let entry = id.slice(0, -query.length)
      let result = await build({
        build: { ...options, lib: { ...options.lib, entry }, write: false },
        logLevel: 'silent',
        configFile: false,
      })
      if (!Array.isArray(result) && !('output' in result)) {
        throw new Error(`Cannot bundle ${entry}.`)
      }
      let [chunk] = (Array.isArray(result) ? result[0]! : result).output
      for (let module of chunk.moduleIds) {
        this.addWatchFile(module)
      }
      return `export default ${JSON.stringify(chunk.code)}`
    },
    configureVitest({ defineCacheKeyGenerator }) {
      /**
       * The key of the on-disk module cache holds the text of the entry alone,
       * so it would go on serving a bundle after a change in what the entry
       * imports.
       */
      defineCacheKeyGenerator(({ id }) =>
        Object.keys(INLINE_BUNDLES).some(query => id.endsWith(query)) ?
          false
        : undefined,
      )
    },
    name: 'mootant:inline-bundle',
  }
}

/**
 * Hashes the name and code of every file of the bundle, as the other plugins
 * leave them, and writes the hash in place of `BUILD_HASH`.
 *
 * @returns Vite plugin.
 */
function buildHash(): Plugin {
  return {
    generateBundle: {
      handler(_options, bundle) {
        let hash = createHash('sha256')
        for (let name of Object.keys(bundle).toSorted()) {
          let file = bundle[name]!
          hash
            .update(`${name}\0`)
            .update(file.type === 'chunk' ? file.code : file.source)
            .update('\0')
        }
        let value = hash.digest('hex')
        let found = false
        for (let file of Object.values(bundle)) {
          if (file.type === 'chunk' && file.code.includes(BUILD_HASH)) {
            file.code = file.code.replaceAll(BUILD_HASH, value)
            found = true
          }
        }
        if (!found) {
          throw new Error(`Cannot find ${BUILD_HASH} in the build.`)
        }
      },
      order: 'post',
    },
    name: 'mootant:build-hash',
    apply: 'build',
  }
}

/**
 * Path of a script or declaration file of the build in `exports` of
 * package.json; `name` is its path in the build without the extension. A
 * pattern does not match.
 */
const BUILT_MODULE = /^\.\/dist\/(?<name>[^*]+)\.(?:d\.ts|js)$/u

/**
 * Extension of a relative specifier in a written declaration file. TypeScript
 * takes the types of the script from the declaration file beside it.
 */
const SCRIPT_EXTENSION = /\.js$/u

/**
 * Delete the declaration files that no typed export of the package reaches. The
 * walk starts from the files that `exports` of package.json leads to and
 * follows relative specifiers, so a consumer that imports the package through
 * `exports` never needs a deleted file.
 *
 * @param files - Content of each written declaration file, by its path.
 * @param config - Resolved configuration of the build.
 * @throws {Error} When `exports` names no declaration file, or `exports` or a
 *   reached file leads to a file that the build did not write or that the walk
 *   cannot follow.
 */
async function pruneDeclarations(
  files: Map<string, string>,
  config: ResolvedConfig,
): Promise<void> {
  let manifest = JSON.parse(
    await readFile(path.join(config.root, 'package.json'), 'utf8'),
  ) as { exports: unknown }
  let written = new Map(
    [...files].map(([file, content]) => [path.resolve(file), content]),
  )
  let queue = findExportedTypes(
    manifest.exports,
    path.resolve(config.root, config.build.outDir),
  )
  if (queue.length === 0) {
    throw new Error('Cannot find typed exports in package.json.')
  }
  let reached = new Set<string>()
  while (queue.length > 0) {
    let file = queue.pop()!
    let content = written.get(file)
    if (content === undefined) {
      throw new Error(`Cannot find ${file} from exports in the build.`)
    }
    if (!reached.has(file)) {
      reached.add(file)
      for (let source of findRelativeSpecifiers(file, content)) {
        let target = path.resolve(
          path.dirname(file),
          source.value.replace(SCRIPT_EXTENSION, '.d.ts'),
        )
        if (!written.has(target)) {
          throw new Error(
            `Cannot find ${target}, which ${file} imports, in the build.`,
          )
        }
        queue.push(target)
      }
    }
  }
  await Promise.all(
    [...written.keys()]
      .filter(file => !reached.has(file))
      .map(file => rm(file)),
  )
}

/**
 * Find the declaration files that `exports` of package.json leads TypeScript
 * to, through all conditions and fallbacks. The types of a script come from the
 * declaration file beside it.
 *
 * @param target - Value of `exports`, or a part of it.
 * @param outDirectory - Output directory of the build.
 * @returns Paths of the declaration files.
 * @throws {Error} When a target other than package.json is not a script or
 *   declaration file of the build.
 */
function findExportedTypes(target: unknown, outDirectory: string): string[] {
  if (typeof target === 'object' && target !== null) {
    return Object.values(target).flatMap(value =>
      findExportedTypes(value, outDirectory),
    )
  }
  if (typeof target !== 'string' || target === './package.json') {
    return []
  }
  let name = BUILT_MODULE.exec(target)?.groups?.['name']
  if (name === undefined) {
    throw new Error(`Cannot find the declaration file of ${target} in exports.`)
  }
  return [path.join(outDirectory, `${name}.d.ts`)]
}

/**
 * Writes the declaration files of the build, then deletes those that no typed
 * export of the package reaches, since they would only add to its size.
 *
 * @returns Vite plugins.
 */
function declarations(): PluginOption[] {
  let resolved: ResolvedConfig | undefined
  return [
    {
      configResolved(config) {
        resolved = config
      },
      name: 'mootant:declarations',
      apply: 'build',
    },
    dts({
      afterBuild: files => pruneDeclarations(files, resolved!),
      include: ['adapters', 'cli', 'core', 'types'],
      copyDtsFiles: true,
      strictOutput: true,
      beforeWriteFile,
    }),
  ]
}

/**
 * Vite configuration.
 */
export default defineConfig({
  build: {
    lib: {
      entry: [
        'adapters/node-test/preload/reporter.ts',
        'adapters/node-test/preload/preload.ts',
        'adapters/mocha/preload/preload.ts',
        'adapters/shared/preload/hooks.ts',
        'adapters/bun/preload/record-child.ts',
        'adapters/bun/preload/preload.ts',
        'adapters/bun/preload/helper.ts',
        'adapters/bun/preload/list.ts',
        'adapters/node-test/index.ts',
        'adapters/mocha/index.ts',
        'adapters/vitest/index.ts',
        'adapters/vitest/runner.ts',
        'adapters/vitest/host.ts',
        'adapters/jest/index.ts',
        'adapters/bun/index.ts',
        'core/runtime/index.ts',
        'core/testing/index.ts',
        'cli/index.ts',
        'core/index.ts',
      ],
      formats: ['es'],
    },
    rolldownOptions: {
      output: {
        entryFileNames: ({ name }) =>
          `${name.replace(DESIGN_FILES, 'cli/html/')}.js`,
        chunkFileNames: '[name]-[hash].js',
        preserveModules: true,
        topLevelVar: false,
        exports: 'auto',
      },
      experimental: {
        attachDebugInfo: 'none',
      },
      external,
    },
    minify: true,
  },
  plugins: [inlineBundle(), buildHash(), declarations()],
})
