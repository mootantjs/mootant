import type {
  LanguageServiceHost,
  CompilerOptions,
  Diagnostic,
} from 'typescript'

import { realpathSync } from 'node:fs'
import path from 'node:path'

import type { TypescriptApi } from '../../types/source/typescript-api'

/**
 * Compiler options the type check overrides. It turns off the checks of names
 * and labels a mutant leaves unused, of cases it lets fall through and of
 * returns it leaves implicit: they find untidy code, not wrong types, as tidied
 * the code does what the mutant does and passes, so the tests still have to
 * catch it. It turns on the check of unreachable code, which is untidy too,
 * only to tell the errors in such code apart (`UNREACHABLE_CODE`). Stryker's
 * checker turns off the checks of unused parameters, unreachable code and
 * fallthrough.
 */
const OVERRIDES: CompilerOptions = {
  noFallthroughCasesInSwitch: false,
  allowUnreachableCode: false,
  noUnusedParameters: false,
  noImplicitReturns: false,
  allowUnusedLabels: true,
  noUnusedLocals: false,
}

/**
 * Code of the error of a `@ts-expect-error` comment over a line without an
 * error, as a mutant that fixes or drops the line leaves it. No option turns it
 * off, so the type check leaves it out, as it does the checks of `OVERRIDES`.
 */
const UNUSED_DIRECTIVE = 2578

/**
 * Code of the error over code that is never reached, such as the branch a
 * mutant that forces a test to `true` or `false` cuts off. TypeScript still
 * checks such code, with types the forced test no longer narrows, so the type
 * check tells the errors inside this one apart (`CheckedText`).
 */
const UNREACHABLE_CODE = 7027

/**
 * Language service of the program of a `tsconfig.json` that checks other texts
 * of its files.
 */
export interface TypeChecker {
  /**
   * Checks a text in place of a file of the program; later checks of other
   * files see it, so the original text goes back before them.
   *
   * @param name - Name of the file in the program (`find`).
   * @param text - Text to check.
   * @returns Its errors.
   */
  check(name: string, text: string): CheckedText

  /**
   * Finds a file of the program, one `tsconfig.json` lists or one they import,
   * by its real path: the path the program gives it, else the path with its
   * links resolved.
   *
   * @param absolute - Real absolute path of the file.
   * @returns Name of the file in the program, or null when the program leaves
   *   it out or it is a declaration file.
   */
  find(absolute: string): string | null

  /**
   * Puts the text of a file on disk back in place of the text the last check of
   * it gave.
   *
   * @param name - Name of the file in the program (`find`).
   */
  restore(name: string): void

  /**
   * Releases the language service.
   */
  dispose(): void
}

/**
 * Errors of one text of a file, as the type check reads them.
 */
export interface CheckedText {
  /**
   * Errors of `errors` outside code that is never reached, the only ones that
   * count for a mutant, as the code it cuts off never runs.
   */
  reached: string[]

  /**
   * Semantic errors as `TS<code>: <first line of the message>`, in the order
   * TypeScript gives them, but for that of an unused `@ts-expect-error` comment
   * and that over code that is never reached: a text with errors in such code
   * fails the build all the same.
   */
  errors: string[]

  /**
   * Whether the text has no syntax errors, so its semantic errors tell
   * something.
   */
  parsed: boolean
}

/**
 * Creates a language service over the program of a `tsconfig.json`: its files
 * and the files they import, with its compiler options and those of
 * `OVERRIDES`. As in `tsc`, a project it references takes part through the
 * declaration files that project builds, so its own files are not in the
 * program. Each file is read from disk once, as only the texts given to `check`
 * change, and those take the place of the files' own.
 *
 * @param typescript - API of the project's `typescript`.
 * @param config - Absolute path of the `tsconfig.json`.
 * @returns A checker of other texts of the files of the program, which
 *   `dispose` releases.
 * @throws Error - When the configuration cannot be read or has an error, such
 *   as a base it extends that is missing, which leaves its options unknown.
 */
export function createTypeChecker(
  typescript: TypescriptApi,
  config: string,
): TypeChecker {
  let { sys } = typescript
  let failure = `${config} cannot be read.`
  let parsed = typescript.getParsedCommandLineOfConfigFile(config, OVERRIDES, {
    ...sys,
    onUnRecoverableConfigFileDiagnostic: diagnostic => {
      failure = typescript.flattenDiagnosticMessageText(
        diagnostic.messageText,
        '\n',
      )
    },
  })
  if (parsed === undefined) {
    throw new Error(failure)
  }
  let [problem] = renderErrors(
    typescript,
    typescript.getConfigFileParsingDiagnostics(parsed),
  ).errors
  if (problem !== undefined) {
    throw new Error(`${config}: ${problem}`)
  }
  let { projectReferences, fileNames, options } = parsed
  let disk = new Map<string, undefined | string>()
  let texts = new Map<string, string>()
  let versions = new Map<string, number>()

  /**
   * Reads a file from disk, once for the life of the checker.
   *
   * @param name - Path of the file, as the program names it.
   * @returns Its text, or undefined when it cannot be read.
   */
  function readFile(name: string): undefined | string {
    if (!disk.has(name)) {
      disk.set(name, sys.readFile(name))
    }
    return disk.get(name)
  }

  let host: LanguageServiceHost = {
    getScriptSnapshot: name => {
      let text = texts.get(name) ?? readFile(name)
      return text === undefined ? undefined : (
          typescript.ScriptSnapshot.fromString(text)
        )
    },
    getDefaultLibFileName: settings =>
      typescript.getDefaultLibFilePath(settings),
    useCaseSensitiveFileNames: () => sys.useCaseSensitiveFileNames,
    getScriptVersion: name => String(versions.get(name) ?? 0),
    getCurrentDirectory: () => path.dirname(config),
    getProjectReferences: () => projectReferences,
    getCompilationSettings: () => options,
    directoryExists: sys.directoryExists,
    getScriptFileNames: () => fileNames,
    getDirectories: sys.getDirectories,
    readDirectory: sys.readDirectory,
    fileExists: sys.fileExists,
    realpath: sys.realpath,
    readFile,
  }
  let service = typescript.createLanguageService(
    host,
    typescript.createDocumentRegistry(sys.useCaseSensitiveFileNames),
  )
  let sources: string[] = []
  let names: Map<string, string> | null = null
  let reals: Map<string, string> | null = null

  return {
    find(absolute) {
      if (names === null) {
        sources = service
          .getProgram()!
          .getSourceFiles()
          .filter(file => !file.isDeclarationFile)
          .map(file => file.fileName)
        names = new Map(sources.map(name => [path.resolve(name), name]))
      }
      let found = names.get(absolute)
      if (found === undefined) {
        reals ??= new Map(
          sources.map(name => [realpathSync.native(path.resolve(name)), name]),
        )
        found = reals.get(absolute)
      }
      return found ?? null
    },
    check(name, text) {
      texts.set(name, text)
      versions.set(name, (versions.get(name) ?? 0) + 1)
      let syntax = renderErrors(
        typescript,
        service.getSyntacticDiagnostics(name),
      )
      if (syntax.errors.length > 0) {
        return { ...syntax, parsed: false }
      }
      return {
        ...renderErrors(typescript, service.getSemanticDiagnostics(name)),
        parsed: true,
      }
    },
    restore(name) {
      texts.delete(name)
      versions.set(name, (versions.get(name) ?? 0) + 1)
    },
    dispose() {
      service.dispose()
    },
  }
}

/**
 * Turns diagnostics into errors as `CheckedText` lists them, without that of an
 * unused `@ts-expect-error` comment (`UNUSED_DIRECTIVE`) and that over code
 * that is never reached (`UNREACHABLE_CODE`), and tells those in such code
 * apart.
 *
 * @param typescript - API of the project's `typescript`.
 * @param diagnostics - Diagnostics of a file or of the configuration.
 * @returns Its errors, and those of them in code that is reached.
 */
function renderErrors(
  typescript: TypescriptApi,
  diagnostics: readonly Diagnostic[],
): Pick<CheckedText, 'reached' | 'errors'> {
  let unreachable = diagnostics.filter(
    diagnostic => diagnostic.code === UNREACHABLE_CODE,
  )
  let errors = diagnostics.filter(
    diagnostic =>
      diagnostic.category === typescript.DiagnosticCategory.Error &&
      diagnostic.code !== UNUSED_DIRECTIVE &&
      diagnostic.code !== UNREACHABLE_CODE,
  )

  /**
   * Renders a diagnostic as `TS<code>: <first line of the message>`.
   *
   * @param diagnostic - Diagnostic to render.
   * @returns The error.
   */
  function render(diagnostic: Diagnostic): string {
    let [line] = typescript
      .flattenDiagnosticMessageText(diagnostic.messageText, '\n')
      .split('\n', 1)
    return `TS${diagnostic.code}: ${line}`
  }

  return {
    reached: errors
      .filter(diagnostic =>
        unreachable.every(
          code =>
            diagnostic.start! < code.start! ||
            diagnostic.start! >= code.start! + code.length!,
        ),
      )
      .map(render),
    errors: errors.map(render),
  }
}
