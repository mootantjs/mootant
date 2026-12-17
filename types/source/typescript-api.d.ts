import type * as TypeScript from 'typescript'

/**
 * Parts of the JavaScript API of `typescript` that the type check of survivors
 * uses: a language service over the program of a `tsconfig.json`.
 */
export type TypescriptApi = Pick<
  typeof TypeScript,
  | 'getParsedCommandLineOfConfigFile'
  | 'getConfigFileParsingDiagnostics'
  | 'flattenDiagnosticMessageText'
  | 'createDocumentRegistry'
  | 'createLanguageService'
  | 'getDefaultLibFilePath'
  | 'DiagnosticCategory'
  | 'ScriptSnapshot'
  | 'sys'
>
