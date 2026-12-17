import path from 'node:path'

/**
 * Builds the path GitHub knows a file of the report by: relative to the root of
 * its git repository, as annotations and SARIF results need it, or absolute
 * when the root of the repository is unknown, for GitHub to make it relative to
 * the workspace.
 *
 * @param file - Path as the report prints it: relative to the project root,
 *   with `/` separators, or absolute for a file on another drive.
 * @param base - Project root as `getRepositoryPath` gives it: its path in its
 *   repository, empty at the top, or its absolute path.
 * @returns The path, or null for a file outside the repository.
 */
export function getGithubPath(file: string, base: string): string | null {
  if (path.win32.isAbsolute(file)) {
    return path.win32.isAbsolute(base) ? file : null
  }
  let joined = path.posix.join(base, file)
  return joined.startsWith('../') ? null : joined
}
