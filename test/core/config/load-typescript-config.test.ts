import {
  writeFile,
  realpath,
  mkdtemp,
  readdir,
  symlink,
  mkdir,
  rm,
} from 'node:fs/promises'
import {
  afterEach,
  beforeAll,
  afterAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { loadTypescriptConfig } from '../../../core/config/load-typescript-config'

let directory = ''

/**
 * Stand-in for `createJiti` of `jiti` version 2: its `import` gives a module
 * with the imported path as its default export.
 */
let createJiti = vi.fn(() => ({
  import: vi.fn((id: string) =>
    Promise.resolve({ __esModule: true, default: id }),
  ),
}))

/**
 * Imports `loadTypescriptConfig` again with a stand-in for `jiti`: version 2,
 * with the `createJiti` above, version 1, which has no `createJiti`, or a
 * package that cannot be imported.
 *
 * @param jiti - The stand-in to use.
 * @returns The function that uses the stand-in.
 */
async function importWithJiti(
  jiti: 'version 1' | 'version 2' | 'missing',
): Promise<typeof loadTypescriptConfig> {
  vi.resetModules()
  vi.doMock(import('../../../core/config/import-jiti'), () => ({
    importJiti: vi.fn(() => {
      if (jiti === 'missing') {
        return Promise.reject(new Error('Cannot find package'))
      }
      if (jiti === 'version 1') {
        return Promise.resolve({})
      }
      return Promise.resolve({ createJiti: createJiti as never })
    }),
  }))
  let { loadTypescriptConfig: load } =
    await import('../../../core/config/load-typescript-config')
  return load
}

/**
 * Writes a configuration file into a package of its own inside the test
 * directory.
 *
 * @param name - Path of the configuration file inside the package.
 * @param text - Contents of the file.
 * @param type - The `type` field of the package, or null to leave it out.
 * @returns Absolute path of the file.
 */
async function writePackageFile(
  name: string,
  text: string,
  type: string | null,
): Promise<string> {
  let root = await mkdtemp(path.join(directory, 'package-'))
  await writeFile(
    path.join(root, 'package.json'),
    JSON.stringify(type === null ? {} : { type }),
  )
  let file = path.join(root, name)
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, text)
  return file
}

describe('loadTypescriptConfig', () => {
  beforeAll(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'mootant-ts-config-'))
    await writeFile(path.join(directory, 'package.json'), '{"type":"module"}')
  })

  afterEach(() => {
    vi.restoreAllMocks()
    createJiti.mockClear()
    /* Cspell:disable-next-line */
    vi.unstubAllEnvs()
    vi.doUnmock('../../../core/config/import-jiti')
    vi.doUnmock('../../../core/config/import-config')
    vi.resetModules()
  })

  afterAll(async () => {
    await rm(directory, { recursive: true, force: true })
  })

  it('imports the file when Node.js strips types', async () => {
    let file = path.join(directory, 'native.ts')
    await writeFile(
      file,
      "let preset: string = 'strict'\nexport default { extends: [preset] }\n",
    )
    vi.spyOn(process.features, 'typescript', 'get').mockReturnValue('strip')

    await expect(loadTypescriptConfig(file)).resolves.toStrictEqual({
      extends: ['strict'],
    })
  })

  it.each([
    ['config.ts', 'module', "export default { extends: ['strict'] }\n"],
    ['config.mts', 'commonjs', "export default { extends: ['strict'] }\n"],
    ['config.cts', 'commonjs', "module.exports = { extends: ['strict'] }\n"],
  ])(
    'imports %s of a "type": "%s" package directly when jiti is installed',
    async (name, type, text) => {
      let file = await writePackageFile(name, text, type)
      vi.spyOn(process.features, 'typescript', 'get').mockReturnValue('strip')
      let load = await importWithJiti('version 2')

      await expect(load(file)).resolves.toStrictEqual({ extends: ['strict'] })
    },
  )

  it.each([
    {
      code: 'ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX',
      name: 'config.ts',
      type: 'module',
    },
    {
      code: 'ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX',
      name: 'config.cts',
      type: 'module',
    },
    {
      code: 'ERR_MODULE_NOT_FOUND',
      url: 'file:///helper',
      name: 'config.mts',
      type: 'commonjs',
    },
  ])(
    'loads $name of a "type": "$type" package with jiti when Node.js rejects it with $code',
    async ({ name, type, code, url }) => {
      let file = await writePackageFile(name, 'export default {}\n', type)
      vi.doMock('../../../core/config/import-config', () => ({
        importConfig: vi
          .fn()
          .mockRejectedValue(
            Object.assign(new Error('Rejected'), { code, url }),
          ),
      }))
      vi.spyOn(process.features, 'typescript', 'get').mockReturnValue('strip')
      let load = await importWithJiti('version 2')

      await expect(load(file)).resolves.toBe(await realpath(file))
    },
  )

  it.each([
    ['syntax it cannot strip', 'missing', 'ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX'],
    ['a file it does not find', 'version 1', 'ERR_MODULE_NOT_FOUND'],
    ['a package it does not find', 'version 2', 'ERR_MODULE_NOT_FOUND'],
    ['a module require does not find', 'version 2', 'MODULE_NOT_FOUND'],
    ['invalid syntax', 'version 2', 'ERR_INVALID_TYPESCRIPT_SYNTAX'],
  ] as const)(
    'keeps the error of Node.js for %s when jiti is %s',
    async (problem, jiti, code) => {
      let file = await writePackageFile(
        'mootant.config.mts',
        'export default {}\n',
        'module',
      )
      let error = Object.assign(new SyntaxError('Rejected'), {
        url:
          problem === 'a file it does not find' ? 'file:///helper' : undefined,
        code,
      })
      vi.doMock('../../../core/config/import-config', () => ({
        importConfig: vi.fn().mockRejectedValue(error),
      }))
      vi.spyOn(process.features, 'typescript', 'get').mockReturnValue('strip')
      let load = await importWithJiti(jiti)

      await expect(load(file)).rejects.toBe(error)
    },
  )

  it('gives the error of jiti when it cannot load the file either', async () => {
    let file = await writePackageFile(
      'mootant.config.mts',
      'export default {}\n',
      'module',
    )
    let error = new Error('Missing variable')
    vi.doMock('../../../core/config/import-config', () => ({
      importConfig: vi.fn().mockRejectedValue(
        Object.assign(new SyntaxError('Rejected'), {
          code: 'ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX',
        }),
      ),
    }))
    vi.spyOn(process.features, 'typescript', 'get').mockReturnValue('strip')
    createJiti.mockReturnValueOnce({
      import: vi.fn().mockRejectedValue(error),
    })
    let load = await importWithJiti('version 2')

    await expect(load(file)).rejects.toBe(error)
  })

  it.each([
    { expected: 'anew', action: 'drops', loaded: false },
    { expected: 'cached', action: 'keeps', loaded: true },
  ])(
    '$action the entry of a .cts file in the module cache with loaded: $loaded',
    async ({ expected, loaded }) => {
      let file = await writePackageFile(
        'mootant.config.cts',
        'module.exports = {}\n',
        'commonjs',
      )
      let real = await realpath(file)
      let { cache } = createRequire(import.meta.url)
      cache[real] = { exports: { extends: ['cached'] }, loaded } as never
      vi.doMock('../../../core/config/import-config', () => ({
        importConfig: vi.fn().mockRejectedValue(
          Object.assign(new SyntaxError('Rejected'), {
            code: 'ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX',
          }),
        ),
      }))
      vi.spyOn(process.features, 'typescript', 'get').mockReturnValue('strip')
      createJiti.mockReturnValueOnce({
        import: vi.fn((id: string) =>
          Promise.resolve(cache[id]?.exports ?? { extends: ['anew'] }),
        ),
      })
      let load = await importWithJiti('version 2')

      await expect(load(file)).resolves.toStrictEqual({ extends: [expected] })
      Reflect.deleteProperty(cache, real)
    },
  )

  it.each([
    { name: 'config.mts', typescript: false, type: 'commonjs', esModule: true },
    { name: 'config.ts', typescript: false, type: 'module', esModule: true },
    { name: 'config.ts', typescript: false, type: 'commonjs', esModule: false },
    { typescript: 'strip', name: 'config.mts', type: 'module', esModule: true },
    {
      typescript: 'strip',
      name: 'config.cts',
      esModule: false,
      type: 'module',
    },
  ] as const)(
    'reads $name of a "type": "$type" package as an ES module: $esModule, when types are $typescript and jiti gives no __esModule',
    async ({ typescript, esModule, name, type }) => {
      let file = await writePackageFile(name, 'export {}\n', type)
      vi.doMock('../../../core/config/import-config', () => ({
        importConfig: vi.fn().mockRejectedValue(
          Object.assign(new SyntaxError('Rejected'), {
            code: 'ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX',
          }),
        ),
      }))
      vi.spyOn(process.features, 'typescript', 'get').mockReturnValue(
        typescript,
      )
      createJiti.mockReturnValueOnce({
        import: vi.fn().mockResolvedValue({ extends: ['strict'] }),
      })
      let load = await importWithJiti('version 2')

      await expect(load(file)).resolves.toStrictEqual(
        esModule ? undefined : { extends: ['strict'] },
      )
    },
  )

  it('takes the package of a link from the file it points to', async () => {
    let target = await writePackageFile(
      'config.ts',
      "export default { extends: ['strict'] }\n",
      'module',
    )
    let link = await writePackageFile('mootant.config.ts', '', 'commonjs')
    await rm(link)
    await symlink(target, link)
    vi.spyOn(process.features, 'typescript', 'get').mockReturnValue('strip')
    let load = await importWithJiti('version 2')

    await expect(load(link)).resolves.toStrictEqual({ extends: ['strict'] })
  })

  it.each(['strip', false] as const)(
    'gives jiti the file a link points to (%s)',
    async typescript => {
      let target = await writePackageFile(
        'config.ts',
        'export default {}\n',
        null,
      )
      let link = await writePackageFile('mootant.config.ts', '', 'module')
      await rm(link)
      await symlink(target, link)
      vi.spyOn(process.features, 'typescript', 'get').mockReturnValue(
        typescript,
      )
      let load = await importWithJiti('version 2')
      let { importJiti } = await import('../../../core/config/import-jiti')

      await expect(load(link)).resolves.toBe(await realpath(target))
      expect(importJiti).toHaveBeenCalledExactlyOnceWith(
        path.dirname(await realpath(target)),
      )
    },
  )

  it('takes the type of the nearest package.json above the file', async () => {
    let file = await writePackageFile(
      'configs/mootant.config.ts',
      "export default { extends: ['strict'] }\n",
      'module',
    )
    vi.spyOn(process.features, 'typescript', 'get').mockReturnValue('strip')
    let load = await importWithJiti('version 2')

    await expect(load(file)).resolves.toStrictEqual({ extends: ['strict'] })
  })

  it.each(['commonjs', null])(
    'loads a .ts file with jiti when the type of its package is %s',
    async type => {
      let file = await writePackageFile(
        'mootant.config.ts',
        'export default {}\n',
        type,
      )
      vi.spyOn(process.features, 'typescript', 'get').mockReturnValue('strip')
      let load = await importWithJiti('version 2')

      await expect(load(file)).resolves.toBe(await realpath(file))
    },
  )

  it.each(['missing', 'version 1'] as const)(
    'imports a .ts file of a CommonJS package when jiti is %s',
    async jiti => {
      let file = await writePackageFile(
        'mootant.config.ts',
        "module.exports = { extends: ['strict'] }\n",
        'commonjs',
      )
      vi.spyOn(process.features, 'typescript', 'get').mockReturnValue('strip')
      let load = await importWithJiti(jiti)

      await expect(load(file)).resolves.toStrictEqual({ extends: ['strict'] })
    },
  )

  it.each([
    [
      'Cannot use import statement outside a module',
      "import { defineConfig } from 'mootant'\n\nexport default defineConfig({})\n",
    ],
    ["Unexpected token 'export'", 'export default {}\n'],
  ])(
    'tells how to load a .ts file of a CommonJS package that fails with "%s"',
    async (message, text) => {
      let file = await writePackageFile('mootant.config.ts', text, 'commonjs')
      let error = new SyntaxError(message)
      vi.doMock('../../../core/config/import-config', () => ({
        importConfig: vi.fn().mockRejectedValue(error),
      }))
      vi.spyOn(process.features, 'typescript', 'get').mockReturnValue('strip')
      let load = await importWithJiti('missing')
      let loading = load(file)

      await expect(loading).rejects.toThrow(
        `${message}. Node.js reads the file as CommonJS because its package.json has "type": "commonjs"; to use import and export, install jiti or rename it to mootant.config.mts.`,
      )
      await expect(loading).rejects.toHaveProperty('cause', error)
    },
  )

  it.each([
    [
      'commonjs',
      Object.assign(
        new SyntaxError('TypeScript enum is not supported in strip-only mode'),
        { code: 'ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX' },
      ),
    ],
    ['commonjs', new Error('Cannot find module')],
    [null, new SyntaxError("Identifier 'a' has already been declared")],
  ])(
    'keeps the error of a .ts file in a package of type %s: %s',
    async (type, error) => {
      let file = await writePackageFile(
        'mootant.config.ts',
        'export default {}\n',
        type,
      )
      vi.doMock('../../../core/config/import-config', () => ({
        importConfig: vi.fn().mockRejectedValue(error),
      }))
      vi.spyOn(process.features, 'typescript', 'get').mockReturnValue('strip')
      let load = await importWithJiti('missing')

      await expect(load(file)).rejects.toBe(error)
    },
  )

  it('loads the file with jiti when Node.js cannot strip types', async () => {
    let file = path.join(directory, 'jiti.ts')
    await writeFile(
      file,
      "let preset: string = 'strict'\nexport default { extends: [preset] }\n",
    )
    vi.spyOn(process.features, 'typescript', 'get').mockReturnValue(false)

    await expect(loadTypescriptConfig(file)).resolves.toStrictEqual({
      extends: ['strict'],
    })
  })

  it('gives jiti a cache in the project root', async () => {
    let file = await writePackageFile(
      'mootant.config.ts',
      'export default {}\n',
      'commonjs',
    )
    vi.spyOn(process.features, 'typescript', 'get').mockReturnValue(false)
    let load = await importWithJiti('version 2')

    await expect(load(file)).resolves.toBe(await realpath(file))
    expect(createJiti).toHaveBeenCalledExactlyOnceWith(expect.any(String), {
      fsCache: path.join(
        path.dirname(file),
        'node_modules/.cache/mootant/jiti',
      ),
      interopDefault: false,
    })
  })

  it('keeps what jiti compiles in the cache of the project root', async () => {
    let temporary = await mkdtemp(path.join(directory, 'tmp-'))
    vi.stubEnv('TMPDIR', temporary)
    let file = await writePackageFile(
      'mootant.config.ts',
      "let preset: string = 'strict'\nexport default { extends: [preset] }\n",
      'commonjs',
    )
    vi.spyOn(process.features, 'typescript', 'get').mockReturnValue(false)

    await expect(loadTypescriptConfig(file)).resolves.toStrictEqual({
      extends: ['strict'],
    })
    await expect(
      readdir(
        path.join(path.dirname(file), 'node_modules/.cache/mootant/jiti'),
      ),
    ).resolves.toHaveLength(1)
    await expect(readdir(temporary)).resolves.toStrictEqual([])
  })

  it.each([
    ['strip', 'native'],
    [false, 'jiti'],
  ] as const)(
    'reads no configuration from a file without a default export (%s)',
    async (typescript, name) => {
      let file = path.join(directory, `${name}-named.ts`)
      await writeFile(
        file,
        "export let mutators = { 'string-literal': 'off' }\n",
      )
      vi.spyOn(process.features, 'typescript', 'get').mockReturnValue(
        typescript,
      )

      await expect(loadTypescriptConfig(file)).resolves.toBeUndefined()
    },
  )

  it.each([
    ['strip', 'native'],
    [false, 'jiti'],
  ] as const)(
    'reads module.exports of a CommonJS file (%s)',
    async (typescript, name) => {
      let file = path.join(directory, `${name}-common.cts`)
      await writeFile(file, "module.exports = { extends: ['strict'] }\n")
      vi.spyOn(process.features, 'typescript', 'get').mockReturnValue(
        typescript,
      )

      await expect(loadTypescriptConfig(file)).resolves.toStrictEqual({
        extends: ['strict'],
      })
    },
  )

  it.each([
    ['mootant.config.ts', 'missing', 'module'],
    ['mootant.config.ts', 'missing', 'commonjs'],
    ['mootant.config.ts', 'version 1', 'commonjs'],
    ['mootant.config.cts', 'missing', 'commonjs'],
  ] as const)(
    'explains what is missing for %s when jiti is %s in a "type": "%s" package',
    async (name, jiti, type) => {
      let file = await writePackageFile(name, 'export default {}\n', type)
      vi.spyOn(process.features, 'typescript', 'get').mockReturnValue(false)
      let load = await importWithJiti(jiti)

      await expect(load(file)).rejects.toThrow(
        'TypeScript configuration files need Node.js 22.18 or later, or the jiti package.',
      )
    },
  )
})
