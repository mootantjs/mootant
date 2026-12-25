import type { ResolveRequest, BunApi } from 'bun'

/**
 * Finder of the files that names stand for (`createModuleFinder`).
 */
interface ModuleFinder {
  /**
   * Finds the file of a name as Bun does, which asks the hooks once more.
   *
   * @param name - The name, without a query.
   * @param directory - Absolute path of the folder it starts from.
   * @param kind - What asks for it, since a package may give `require` and
   *   `import` two files.
   * @returns Absolute path, or null when there is none.
   */
  find(
    name: string,
    directory: string,
    kind: ResolveRequest['kind'],
  ): string | null

  /**
   * Whether it looks for a file right now, so a hook is asked by it.
   */
  busy: boolean
}

/**
 * Creates a finder of the files that names stand for, for hooks of plugins,
 * which hear only of the names.
 *
 * @param bun - Where the function that finds modules comes from.
 * @returns The way to look for a file, and whether it does so right now.
 */
export function createModuleFinder(
  bun: Pick<BunApi, 'resolveSync'>,
): ModuleFinder {
  let { resolveSync } = bun
  let finder: ModuleFinder = {
    find: (name, directory, kind) => {
      finder.busy = true
      try {
        return resolveSync(name, directory, !kind.startsWith('require'))
      } catch {
        return null
      } finally {
        finder.busy = false
      }
    },
    busy: false,
  }
  return finder
}
