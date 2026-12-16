import path from 'node:path'

import type { FileMutants } from '../../types/mutant/file-mutants'
import type { RunScope } from '../../types/cli/run-scope'

import { isProjectPath } from '../html/client/is-project-path'
import { isInside } from './is-inside'

/**
 * Fields a request to run may have.
 */
const FIELDS = new Set(['mutantIds', 'paths'])

/**
 * Reads what the page asks to run, against the files of the report it shows: no
 * field for the scope of the command line; `paths` with files or folders that
 * the tree of the report shows; or `mutantIds` with mutants of the report,
 * which run over the paths of the command line without `--since`, as the
 * re-check command does. Only exact paths and ids of the report pass, and no
 * path that leaves the project root, so nothing of the request reaches the file
 * system: a path becomes the real path of its file or folder, relative to the
 * working directory. A folder wider than the paths of the command line, such as
 * `src` of `mootant run src/a.ts`, runs the paths of the command line inside
 * it, so a run covers only what the tree shows there and the session never
 * holds a mutant that the re-check command cannot reach.
 *
 * @param body - Parsed JSON of the request.
 * @param session - What the session knows.
 * @param session.files - Files of the report the page shows.
 * @param session.commands - Absolute paths the command line covers.
 * @param session.cwd - Working directory of the runs.
 * @returns The scope, or why the request is refused.
 */
export function resolveRunScope(
  body: unknown,
  session: {
    files: readonly FileMutants[]
    commands: readonly string[]
    cwd: string
  },
): { message: string } | { scope: RunScope } {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return { message: 'The request must be a JSON object.' }
  }
  let unknown = Object.keys(body).find(field => !FIELDS.has(field))
  if (unknown !== undefined) {
    return { message: `The request has an unknown field "${unknown}".` }
  }
  let request = body as { mutantIds?: unknown; paths?: unknown }
  let field: keyof typeof request =
    request.paths === undefined ? 'mutantIds' : 'paths'
  let values = request[field]
  if (values === undefined) {
    return { scope: {} }
  }
  if (Object.keys(body).length > 1) {
    return { message: 'The request names paths or mutants, not both.' }
  }
  if (!isTextList(values)) {
    return { message: `The field "${field}" must be a list of texts.` }
  }
  let targets = new Map<string, string>()
  let ids = new Set<string>()
  let { commands, files, cwd } = session
  for (let file of files) {
    for (let mutant of file.mutants) {
      ids.add(mutant.id)
    }
    if (isProjectPath(file.file)) {
      targets.set(file.file, file.absolute)
      let slash = file.file.lastIndexOf('/')
      if (slash !== -1) {
        targets.set(file.file.slice(0, slash), path.dirname(file.absolute))
      }
    }
  }
  let known = field === 'paths' ? targets : ids
  let missing = values.find(value => !known.has(value))
  if (missing !== undefined) {
    return {
      message:
        field === 'paths' ?
          `"${missing}" is not a file or folder of the report.`
        : `"${missing}" is not a mutant of the report.`,
    }
  }
  if (field === 'mutantIds') {
    return { scope: { mutantIds: values, since: undefined } }
  }
  let paths = new Set<string>()
  for (let value of values) {
    let target = targets.get(value)!
    let inside = commands.filter(command => isInside(command, target))
    let covered = commands.some(command => isInside(target, command))
    let entries = covered || inside.length === 0 ? [target] : inside
    for (let entry of entries) {
      paths.add(path.relative(cwd, entry) || '.')
    }
  }
  return { scope: { paths: [...paths], mutantIds: [] } }
}

/**
 * Tells whether a field of a request lists one text or more.
 *
 * @param value - Value of the field.
 * @returns True for a list of texts that is not empty.
 */
function isTextList(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every(entry => typeof entry === 'string')
  )
}
