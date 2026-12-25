import path from 'node:path'

import type { DryFile } from '../../types/adapter/dry-file'
import type { BunRecord } from './types/bun-record'
import type { BunHandle } from './types/bun-handle'

import { listTsconfigFiles } from '../shared/list-tsconfig-files'
import { listModuleInputs } from '../shared/list-module-inputs'
import { checkSourceText } from './check-source-text'
import { listBunModules } from './list-bun-modules'

/**
 * Lists what a test file depended on in a test process. Files: the test file,
 * the modules that the process loaded (`listBunModules`), those its code read,
 * what decides how the modules load (`listModuleInputs`), with a
 * `jsconfig.json` where there is no `tsconfig.json`, and the snapshots of the
 * test file, which may be missing. Variables: those that the code read through
 * `process.env`, and all of them (`*`) when they may read some through `Bun`,
 * where nothing sees it (`checkSourceText`). Bun writes the snapshots again in
 * each run, so they count among the files that the code changed.
 *
 * @param handle - Live session.
 * @param records - Records of the process, with the late ones folded in.
 * @param file - Absolute path of the test file.
 * @returns The inputs, or null when they cannot be known: the process did not
 *   reach its end, called what reads files that mootant cannot name, or loaded
 *   a module for which Bun read such files as it compiled it, which any may be
 *   when the project's config names macros.
 */
export function collectBunInputs(
  handle: Pick<BunHandle, 'runtime' | 'state'>,
  records: readonly BunRecord[],
  file: string,
):
  | (Required<Pick<DryFile, 'environment' | 'modified'>> & {
      dependencies: string[]
    })
  | null {
  let { runtime, state } = handle
  let { tsconfigs, sources } = state.inputs
  let end = records.find(record => record.kind === 'end')
  if (
    end === undefined ||
    runtime.macros ||
    records.some(({ kind }) => kind === 'unknown')
  ) {
    return null
  }
  let { environment, modified, files } = end
  let modules = listBunModules(records, path.dirname(runtime.unitConfig))
  modules.add(file)
  let marks = [...modules].map(module => checkSourceText(module, sources))
  if (marks.some(mark => mark.files)) {
    return null
  }
  let snapshots = path.join(
    path.dirname(file),
    '__snapshots__',
    `${path.basename(file)}.snap`,
  )
  return {
    dependencies: listModuleInputs(
      { files: [...files, snapshots], modules },
      state.inputs,
      directory => listTsconfigFiles(directory, tsconfigs, { jsconfig: true }),
    ),
    environment:
      marks.some(mark => mark.bun) && marks.some(mark => mark.variables) ?
        [...new Set([...environment, '*'])]
      : environment,
    modified: [...new Set([...modified, snapshots])],
  }
}
