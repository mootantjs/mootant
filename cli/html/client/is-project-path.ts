/**
 * Tells whether a path of the report names a file or folder inside the project
 * root, which a run of the page of `mootant run --ui` may take: not one that
 * leaves the root with `..`, nor an absolute one, such as a file on another
 * drive.
 *
 * @param file - Path relative to the project root with `/` separators, as the
 *   report prints it.
 * @returns True for a path inside the root.
 */
export function isProjectPath(file: string): boolean {
  return !/^(?:\.\.(?:\/|$)|\/|[a-z]:)/iu.test(file)
}
