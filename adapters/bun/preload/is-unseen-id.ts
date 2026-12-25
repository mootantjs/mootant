/**
 * Query in which Bun finds no extension, as the one of `./a.ts?fresh=0.5`.
 */
const UNSEEN_EXTENSION = /\?[^:]*\.(?![\P{ASCII}a-z])[^.:]*$/iu

/**
 * Characters of the drive at the start of a path of Windows, whose colon ends
 * no namespace.
 */
const DRIVE_LENGTH = 2

/**
 * Tells whether Bun asks no hook what a module holds: with a colon in its id,
 * which Bun takes for the end of a namespace, or with a query in which it finds
 * no extension.
 *
 * @param id - Path of the module or of its folder, or the name that an import
 *   gives, with the query if it has one.
 * @returns Whether no hook sees it.
 */
export function isUnseenId(id: string): boolean {
  return id.includes(':', DRIVE_LENGTH) || UNSEEN_EXTENSION.test(id)
}
