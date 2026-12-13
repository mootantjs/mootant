import path from 'node:path'

/**
 * Loads a source file of the fixture by name.
 *
 * @param name - File name in `src`.
 * @returns Exports of the module.
 */
export function load(
  name: string,
): Promise<Record<string, (left: number, right: number) => number>> {
  return import(path.join(import.meta.dirname, '../src', name))
}
