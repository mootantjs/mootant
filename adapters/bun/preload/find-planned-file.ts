/**
 * Queries that ask for something else than the code of a file: its text, its
 * address, or a worker that runs it. With a value, as in `?worker=1`, the words
 * mean nothing to Bun.
 */
const OTHER_USES = /[&?](?:raw|sharedworker|url|worker)(?:&|$)/u

/**
 * Finds the switched file whose code the id of a module loads. An import with a
 * query, such as `./a.ts?fresh=1`, which tests write to run a file once more,
 * loads the code of the file as a module of its own.
 *
 * @param id - Id of the module: a path, with the query of the import if it has
 *   one.
 * @param planned - Tells whether the unit switches a file.
 * @returns Path of the file, or null when the id loads no switched file or not
 *   its code.
 */
export function findPlannedFile(
  id: string,
  planned: (file: string) => boolean,
): string | null {
  if (planned(id)) {
    return id
  }
  let start = id.indexOf('?')
  let file = id.slice(0, Math.max(0, start))
  return planned(file) && !OTHER_USES.test(id.slice(start)) ? file : null
}
