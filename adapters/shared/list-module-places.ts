import path from 'node:path'

/**
 * Functions of `node:path` as this module loads, since code it watches may
 * replace them.
 */
let {
  dirname: getDirectory,
  resolve: resolvePath,
  join: joinPaths,
  isAbsolute,
  sep,
} = path

/**
 * What code looks for.
 */
interface ModuleSearch {
  /**
   * Absolute paths of the folders that a relative name starts from.
   */
  directories: readonly string[]

  /**
   * Endings that the loader tries after the name, such as `.js`.
   */
  extensions: readonly string[]

  /**
   * Tells whether the code wrote a file itself.
   */
  owns(file: string): boolean

  /**
   * Whether the module then loads, which counts its file and the `package.json`
   * files above it; false when omitted.
   */
  loads?: boolean

  /**
   * Name of the module, as the code gives it.
   */
  name: string
}

/**
 * Lists the paths that decide what code gets which looks for a module, as
 * `require.resolve` does. The file found counts, with the `package.json` files
 * of its folders for the name of a package, as one of them chose it. For a
 * relative or absolute name that gave a file in the folder of that name, the
 * `package.json` of the folder counts, which may name another one. For a name
 * that gave no file, or one elsewhere, as through a link, whose path the loader
 * does not tell, the path that it gives counts, alone and with each extension
 * that the loader tries, and a folder there by its names, so an entry file that
 * comes shows too. A module of the runtime has no file, and whether a package
 * is there shows in the files that tell what is installed. Nothing counts for a
 * file that the code wrote itself, often into a folder with a name of its own
 * in every run, where the paths beside the file would be other ones each time.
 *
 * @param search - What the code looks for.
 * @param file - What was found for it, or null.
 * @returns Absolute paths; for a module that loads only those that this does
 *   not count, none when it is missing.
 */
export function listModulePlaces(
  search: ModuleSearch,
  file: string | null,
): string[] {
  let { directories, extensions, name, owns } = search
  let loads = search.loads === true
  let found = file === null || loads ? [] : [file]
  if (file === null ? loads : !isAbsolute(file) || owns(file)) {
    return []
  }
  if (!name.startsWith('.') && !isAbsolute(name)) {
    return found.flatMap(own => [own, ...listManifests(own)])
  }
  let places = directories.flatMap(directory => {
    let target = resolvePath(directory, name)
    let paths = ['', ...extensions].map(extension => `${target}${extension}`)
    if (paths.some(candidate => candidate === file)) {
      return []
    }
    return [
      ...(file?.startsWith(joinPaths(target, sep)) === true ? [] : paths),
      joinPaths(target, 'package.json'),
    ]
  })
  return [...found, ...places]
}

/**
 * Lists the `package.json` files of every folder above a path, there or not.
 *
 * @param file - Absolute path.
 * @returns Absolute paths, the closest first.
 */
function listManifests(file: string): string[] {
  let directory = getDirectory(file)
  return directory === file ?
      []
    : [joinPaths(directory, 'package.json'), ...listManifests(directory)]
}
