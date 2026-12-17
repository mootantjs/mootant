import type { createJiti } from 'jiti'

import { createRequire } from 'node:module'
import { realpathSync } from 'node:fs'
import path from 'node:path'

import { listPackageFiles } from '../files/list-package-files'
import { readPackageType } from '../files/read-package-type'
import { importConfig } from './import-config'
import { importJiti } from './import-jiti'

/**
 * Loads a TypeScript configuration file and returns its default export: the
 * `export default` of an ES module, or the `module.exports` of a CommonJS
 * module. Node.js imports it directly when it can strip types (22.18 and
 * later); older versions need the optional `jiti` package, where version 1,
 * without `createJiti`, counts as missing. A `.ts` file of a package whose
 * `type` is not `module` loads with `jiti` too when it is installed: Node.js
 * reads it as CommonJS, where `import` and `export` fail or, without a `type`
 * field, draw a warning. A file that Node.js rejects for an `enum` or for an
 * import of a file without its extension loads with `jiti` when it is
 * installed. A link counts as the file it points to, as in Node.js.
 *
 * @param file - Absolute path of the configuration file.
 * @returns The default export of the file, or undefined when it has none.
 * @throws Error - When Node.js cannot strip types and `jiti` is not installed.
 */
export async function loadTypescriptConfig(file: string): Promise<unknown> {
  let strips = Boolean(process.features.typescript)
  if (strips && !file.endsWith('.ts')) {
    return importStripped(file)
  }
  let real = realpathSync(file)
  let type =
    file.endsWith('.ts') ?
      readPackageType(
        listPackageFiles(path.dirname(real), new Map()).at(-1)!,
        new Map(),
      )
    : null
  if (strips && type === 'module') {
    return importStripped(file)
  }
  let create = await findJiti(real)
  if (create) {
    return importWithJiti(create, file, {
      esModule: file.endsWith('.mts') || type === 'module',
      real,
    })
  }
  if (!strips) {
    throw new Error(
      'TypeScript configuration files need Node.js 22.18 or later, or the jiti package.',
    )
  }
  return type === 'commonjs' ? importCommonJsConfig(file) : importConfig(file)
}

/**
 * Imports a configuration file that Node.js loads as it is, stripping its
 * types. When Node.js rejects TypeScript syntax that type stripping does not
 * support, such as `enum`, or an import of a file that does not exist as named,
 * such as one without its extension, the file loads with `jiti` when it is
 * installed, and code that ran before the error runs again. A package or a
 * `require` that is not found keeps the error of Node.js. A `.cts` file that
 * failed partway can stay half loaded in the module cache of Node.js, which
 * `jiti` before 2.4.2 would return, so that entry goes first.
 *
 * @param file - Absolute path of the file.
 * @returns The default export of the file, or undefined when it has none.
 * @throws Error - When Node.js cannot import the file and `jiti` is missing or
 *   cannot load it either.
 */
async function importStripped(file: string): Promise<unknown> {
  try {
    return await importConfig(file)
  } catch (error) {
    let { code, url } = error as { code?: unknown; url?: unknown }
    if (
      code !== 'ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX' &&
      (code !== 'ERR_MODULE_NOT_FOUND' || url === undefined)
    ) {
      throw error
    }
    let real = realpathSync(file)
    let create = await findJiti(real)
    if (!create) {
      throw error
    }
    let { cache } = createRequire(real)
    if (cache[real]?.loaded === false) {
      Reflect.deleteProperty(cache, real)
    }
    return importWithJiti(create, file, {
      esModule: !file.endsWith('.cts'),
      real,
    })
  }
}

/**
 * Loads a configuration file with `jiti`. The files it compiles go to
 * `node_modules/.cache/mootant/jiti` of the project root rather than to the
 * shared temporary directory, where another user could plant code. A file that
 * Node.js reads as an ES module gives its default export, as in Node.js, even
 * when it exports nothing and `jiti` gives an empty object; another file gives
 * its `module.exports` unless `jiti` marks it with `__esModule`.
 *
 * @param create - `createJiti` of the package.
 * @param file - Absolute path of the file, whose directory is the project root.
 * @param options - How to read the file.
 * @param options.esModule - Whether Node.js reads the file as an ES module.
 * @param options.real - Real path of the file, which `jiti` loads, as it does
 *   not follow links.
 * @returns The default export of the file, or undefined when it has none.
 */
async function importWithJiti(
  create: typeof createJiti,
  file: string,
  options: { esModule: boolean; real: string },
): Promise<unknown> {
  let module = await create(import.meta.url, {
    fsCache: path.join(
      path.dirname(file),
      'node_modules',
      '.cache',
      'mootant',
      'jiti',
    ),
    interopDefault: false,
  }).import<Record<string, unknown>>(options.real)
  return options.esModule || module['__esModule'] === true ?
      module['default']
    : module
}

/**
 * Imports a `.ts` configuration file of a `"type": "commonjs"` package when
 * `jiti` is not installed. Node.js reads it as CommonJS and rejects `import`
 * and `export` with a `SyntaxError` that has no code, unlike the errors of type
 * stripping, so such an error gets advice on loading the file as an ES module.
 *
 * @param file - Absolute path of the file.
 * @returns The default export of the file, or undefined when it has none.
 * @throws Error - When Node.js cannot import the file.
 */
async function importCommonJsConfig(file: string): Promise<unknown> {
  try {
    return await importConfig(file)
  } catch (error) {
    if (error instanceof SyntaxError && !('code' in error)) {
      throw new Error(
        `${error.message}. Node.js reads the file as CommonJS because its package.json has "type": "commonjs"; to use import and export, install jiti or rename it to ${path.basename(file, '.ts')}.mts.`,
        { cause: error },
      )
    }
    throw error
  }
}

/**
 * Finds `createJiti` of the `jiti` package for a configuration file. Version 1,
 * which has no `createJiti`, and a package that cannot be imported count as
 * missing.
 *
 * @param real - Real path of the file.
 * @returns The function, or undefined when `jiti` is missing.
 */
async function findJiti(real: string): Promise<typeof createJiti | undefined> {
  try {
    return (await importJiti(path.dirname(real))).createJiti
  } catch {
    return undefined
  }
}
