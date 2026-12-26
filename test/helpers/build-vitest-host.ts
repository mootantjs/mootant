import { realpath, mkdtemp, symlink, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { build } from 'vite'
import path from 'node:path'

/**
 * Root of the repository.
 */
let root = path.resolve(import.meta.dirname, '../..')

/**
 * Builds the module that the process of a Vitest session runs, with the runner
 * of its workers, from the sources into a new temporary directory, since
 * Node.js cannot load the sources with their imports without extensions. The
 * dependencies of the repository are linked beside it.
 *
 * @returns Absolute path of the built module, and a function that removes the
 *   directory.
 */
export async function buildVitestHost(): Promise<{
  remove(): Promise<void>
  path: string
}> {
  let output = await realpath(
    await mkdtemp(path.join(tmpdir(), 'mootant-host-')),
  )
  await build({
    build: {
      rolldownOptions: {
        output: { entryFileNames: '[name].js', preserveModules: true },
        external: id => !id.startsWith('.') && !path.isAbsolute(id),
      },
      lib: {
        entry: ['adapters/vitest/runner.ts', 'adapters/vitest/host.ts'],
        formats: ['es'],
      },
      emptyOutDir: false,
      outDir: output,
      minify: false,
    },
    logLevel: 'silent',
    configFile: false,
    root,
  })
  await symlink(
    path.join(root, 'node_modules'),
    path.join(output, 'node_modules'),
  )
  return {
    remove: () => rm(output, { recursive: true, force: true }),
    path: path.join(output, 'adapters/vitest/host.js'),
  }
}
