import path from 'node:path'

import type {
  NativeTypescriptApi,
  NativeDiagnostic,
} from '../../types/source/native-typescript-api'
import type { CheckedText, TypeChecker } from './create-type-checker'

import { isDeclarationFile } from '../parser/is-declaration-file'
import { COMPILER_OVERRIDES } from './compiler-overrides'
import { createFileFinder } from './create-file-finder'
import { listTypeErrors } from './list-type-errors'
import { openCompiler } from './open-compiler'

/**
 * Creates the checker of `createTypeChecker` with the API of TypeScript 7.1 and
 * later: a compiler in a process of its own, which `dispose` ends. The program
 * of the `tsconfig.json` is one snapshot of that compiler, and each text is
 * checked in a snapshot made from it with the text in place of the file, in
 * memory only. The compiler keeps what it read from disk, so each file is read
 * once here too, but the configuration twice, as only `readConfigFile` finds
 * the syntax errors of the file itself. Two rules of the language service have
 * to be asked for: a project the program references takes part through the
 * declaration files it builds, not through its sources, and a program that
 * builds declaration files also counts the errors that keep it from that. A
 * compiler that a signal ends may still answer with a part of the errors, but
 * answers nothing after that, so a check counts only once the compiler has also
 * released the snapshot. One difference from the language service is known: in
 * `let found = ([])`, `found` is a `never[]` here, and there an array whose
 * type the code after it decides. So a mutant that leaves a variable an empty
 * array may be an error there (TS7034) and none here, as only an error in both
 * forms of its text counts (`writeCheckedTexts`).
 *
 * @param typescript - API of the project's `typescript`.
 * @param config - Absolute path of the `tsconfig.json`.
 * @returns A checker of other texts of the files of the program.
 * @throws Error - When the compiler does not start, or when the configuration
 *   cannot be read or has an error, such as a base it extends that is missing.
 */
export function createNativeChecker(
  typescript: NativeTypescriptApi,
  config: string,
): TypeChecker {
  let { ensureOpen, close, api } = openCompiler(
    typescript,
    path.dirname(config),
  )
  let texts = new Map<string, string>()
  try {
    let { error } = api.readConfigFile(config)
    let { projectReferences, fileNames, options, errors } =
      api.parseConfigFile(config)
    let [problem] = renderErrors(
      typescript,
      error === undefined ? errors : [error],
    ).errors
    if (problem !== undefined) {
      throw new Error(`${config}: ${problem}`)
    }
    let snapshot = api.createSnapshot({
      createPrograms: [
        {
          compilerOptions: {
            ...options,
            ...COMPILER_OVERRIDES,
            disableSourceOfProjectReferenceRedirect: true,
          },
          options: { projectReferences },
          rootFiles: fileNames,
        },
      ],
    })
    let [program] = snapshot.operation.createdPrograms
    let buildsDeclarations =
      options['declaration'] === true || options['composite'] === true
    return {
      check(name, text) {
        texts.set(name, text)
        ensureOpen()
        let changed = snapshot.update({
          fileSystem: typescript.createFileSystemLayer([...texts]),
          ensurePrograms: [program.id],
        })
        let current = changed.getProgram(program.id)!
        let found = current.getSyntacticDiagnostics(name)
        let parsed = found.length === 0
        if (parsed) {
          found = [
            ...current.getSemanticDiagnostics(name),
            ...(buildsDeclarations ?
              current.getDeclarationDiagnostics(name)
            : []),
          ]
        }
        changed.dispose()
        return { ...renderErrors(typescript, found), parsed }
      },
      find: createFileFinder(() => {
        ensureOpen()
        return program
          .getSourceFileNames()
          .filter(name => !isDeclarationFile(name))
      }),
      restore(name) {
        texts.delete(name)
      },
      dispose: close,
    }
  } catch (error) {
    close()
    throw error
  }
}

/**
 * Turns diagnostics into errors as `CheckedText` lists them (`listTypeErrors`).
 *
 * @param typescript - API of the project's `typescript`.
 * @param diagnostics - Diagnostics of a file or of the configuration.
 * @returns Its errors, and those of them in code that is reached.
 */
function renderErrors(
  typescript: NativeTypescriptApi,
  diagnostics: readonly NativeDiagnostic[],
): Pick<CheckedText, 'reached' | 'errors'> {
  return listTypeErrors(
    diagnostics
      .filter(
        ({ category }) => category === typescript.DiagnosticCategory.Error,
      )
      .map(({ text, code, pos, end }) => ({
        message: text,
        start: pos,
        code,
        end,
      })),
  )
}
