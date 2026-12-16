import { describe, expect, it } from 'vitest'

import type { FileMutants } from '../../../types/mutant/file-mutants'

import { resolveRunScope } from '../../../cli/ui/resolve-run-scope'
import { createRunResult } from '../../helpers/create-run-result'
import { createMutant } from '../../helpers/create-mutant'

/**
 * Builds the files of the last report of a project in `/repo`: `src/cart.ts` of
 * `createRunResult`, a file at the project root, and files outside the root,
 * which the report shows with `../`, an absolute path and a drive letter.
 *
 * @returns Files with their real paths and mutants.
 */
function createFiles(): FileMutants[] {
  return [
    ...createRunResult().files,
    createFile('index.ts', '/repo/index.ts', ['main00000001']),
    createFile('../shared/util.ts', '/shared/util.ts', ['shared000001']),
    createFile('/opt/lib/a.ts', '/opt/lib/a.ts', ['absolute0001']),
    createFile('D:/lib/b.ts', 'D:/lib/b.ts', ['drive0000001']),
  ]
}

/**
 * Builds the result of a file of the report.
 *
 * @param file - Path of the file as the report prints it.
 * @param absolute - Real path of the file.
 * @param ids - Ids of its mutants.
 * @returns Parsed file with a mutant for each id.
 */
function createFile(
  file: string,
  absolute: string,
  ids: string[],
): FileMutants {
  return {
    mutants: ids.map(id => createMutant({ start: 0, end: 1, file, id })),
    diagnostics: [],
    parsed: true,
    source: 'x',
    skipped: [],
    absolute,
    file,
  }
}

/**
 * Resolves a request against a session in `/repo` whose command line covers the
 * whole project, with the files of `createFiles`, unless the test says
 * otherwise.
 *
 * @param body - Parsed JSON of the request.
 * @param session - What differs from that session.
 * @returns The scope, or why the request is refused.
 */
function resolve(
  body: unknown,
  session: Partial<Parameters<typeof resolveRunScope>[1]> = {},
): ReturnType<typeof resolveRunScope> {
  return resolveRunScope(body, {
    files: createFiles(),
    commands: ['/repo'],
    cwd: '/repo',
    ...session,
  })
}

describe('resolveRunScope', () => {
  it('keeps the scope of the command line for a request without a field', () => {
    expect(resolve({})).toStrictEqual({
      scope: {},
    })
    expect(resolve({}, { files: [] })).toStrictEqual({ scope: {} })
  })

  it('turns files and folders of the report into their paths from the working directory', () => {
    let body = { paths: ['src/cart.ts', 'src', 'index.ts'] }

    expect(resolve(body)).toStrictEqual({
      scope: { paths: ['src/cart.ts', 'src', 'index.ts'], mutantIds: [] },
    })
    expect(resolve(body, { cwd: '/repo/src' })).toStrictEqual({
      scope: { paths: ['cart.ts', '.', '../index.ts'], mutantIds: [] },
    })
  })

  it('runs the paths of the command line inside a folder wider than them, so only what the tree shows there', () => {
    expect(
      resolve({ paths: ['src'] }, { commands: ['/repo/src/cart.ts'] }),
    ).toStrictEqual({ scope: { paths: ['src/cart.ts'], mutantIds: [] } })
    expect(
      resolve(
        { paths: ['src', 'src/cart.ts'] },
        { commands: ['/repo/src/cart.ts', '/repo/src/lib', '/repo/index.ts'] },
      ),
    ).toStrictEqual({
      scope: { paths: ['src/cart.ts', 'src/lib'], mutantIds: [] },
    })
    expect(
      resolve(
        { paths: ['src'] },
        { commands: ['/repo/src'], cwd: '/repo/src' },
      ),
    ).toStrictEqual({ scope: { mutantIds: [], paths: ['.'] } })
    expect(resolve({ paths: ['src'] }, { commands: [] })).toStrictEqual({
      scope: { paths: ['src'], mutantIds: [] },
    })
  })

  it('checks mutants of the report again without --since', () => {
    expect(
      resolve({ mutantIds: ['survived0001', 'shared000001'] }),
    ).toStrictEqual({
      scope: { mutantIds: ['survived0001', 'shared000001'], since: undefined },
    })
  })

  it.each([
    { message: 'The request must be a JSON object.', body: null },
    { message: 'The request must be a JSON object.', body: ['src'] },
    { message: 'The request must be a JSON object.', body: 'src' },
    {
      message: 'The request has an unknown field "files".',
      body: { files: ['src'] },
    },
    {
      message: 'The request has an unknown field "since".',
      body: { paths: ['src'], since: 'main' },
    },
    {
      message: 'The request names paths or mutants, not both.',
      body: { mutantIds: ['survived0001'], paths: ['src'] },
    },
    {
      message: 'The field "paths" must be a list of texts.',
      body: { paths: 'src' },
    },
    {
      message: 'The field "paths" must be a list of texts.',
      body: { paths: [] },
    },
    {
      message: 'The field "mutantIds" must be a list of texts.',
      body: { mutantIds: ['survived0001', 7] },
    },
    {
      message: 'The field "mutantIds" must be a list of texts.',
      body: { mutantIds: null },
    },
    {
      message: '"src/missing.ts" is not a file or folder of the report.',
      body: { paths: ['src', 'src/missing.ts'] },
    },
    {
      message: '"src/" is not a file or folder of the report.',
      body: { paths: ['src/'] },
    },
    {
      message: '"surv" is not a mutant of the report.',
      body: { mutantIds: ['surv'] },
    },
  ])('refuses $body: $message', ({ message, body }) => {
    expect(resolve(body)).toStrictEqual({
      message,
    })
  })

  it.each([
    '../shared/util.ts',
    '../shared',
    '/opt/lib/a.ts',
    '/opt/lib',
    'D:/lib/b.ts',
    'D:/lib',
  ])('runs no file or folder outside the project root, such as %s', file => {
    expect(resolve({ paths: [file] })).toStrictEqual({
      message: `"${file}" is not a file or folder of the report.`,
    })
  })

  it('refuses every path and mutant of a report without files', () => {
    expect(resolve({ paths: ['src'] }, { files: [] })).toStrictEqual({
      message: '"src" is not a file or folder of the report.',
    })
    expect(
      resolve({ mutantIds: ['survived0001'] }, { files: [] }),
    ).toStrictEqual({
      message: '"survived0001" is not a mutant of the report.',
    })
  })
})
