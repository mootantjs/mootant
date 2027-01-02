import { locatePackage } from '../../core/files/locate-package'

/**
 * Locates the `typescript` the tests of the type check run on: the package
 * whose directory `MOOTANT_TEST_TYPESCRIPT` names, such as a TypeScript 7.1,
 * whose API is another, else the one of the repository.
 *
 * @returns Directory of the package.
 */
export function locateTypescript(): string {
  return (
    process.env['MOOTANT_TEST_TYPESCRIPT'] ??
    locatePackage('typescript', process.cwd())!
  )
}
