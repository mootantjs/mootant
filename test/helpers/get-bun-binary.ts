import { readFileSync, existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

/**
 * Finds the Bun that the tests run: the one that `MOOTANT_TEST_BUN` names, else
 * the binary of the development dependency `bun`. The install script of that
 * package, which would put the binary in its place, never runs here, so the
 * binary is still in the package for this system, one of the optional
 * dependencies of `bun`.
 *
 * @returns Absolute path of the binary.
 * @throws {Error} When no package for this system is installed.
 */
export function getBunBinary(): string {
  let given = process.env['MOOTANT_TEST_BUN']
  if (given !== undefined) {
    return given
  }
  let manifest = fileURLToPath(import.meta.resolve('bun/package.json'))
  let { optionalDependencies } = JSON.parse(readFileSync(manifest, 'utf8')) as {
    optionalDependencies: Record<string, string>
  }
  let { resolve } = createRequire(manifest)
  let name = process.platform === 'win32' ? 'bun.exe' : 'bun'
  let binary = Object.keys(optionalDependencies)
    .flatMap(dependency => {
      try {
        return [path.dirname(resolve(`${dependency}/package.json`))]
      } catch {
        return []
      }
    })
    .map(directory => path.join(directory, 'bin', name))
    .find(file => existsSync(file))
  if (binary === undefined) {
    throw new Error('The package bun has no binary for this system.')
  }
  return binary
}
