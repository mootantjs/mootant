/**
 * Compiler in a process of its own.
 */
export interface NativeCompiler {
  /**
   * Creates the first snapshot, with a program in it.
   *
   * @param changes - Programs to create.
   * @returns The snapshot, with the created programs.
   */
  createSnapshot(changes: {
    createPrograms: [
      {
        options: { projectReferences: unknown[] | undefined }
        compilerOptions: Record<string, unknown>
        rootFiles: string[]
      },
    ]
  }): { operation: { createdPrograms: [NativeProgram] } } & NativeSnapshot

  /**
   * Reads a `tsconfig.json` with the configurations it extends.
   *
   * @param name - Path of the file.
   * @returns Its files, options, references and errors, without the syntax
   *   errors of the file itself.
   */
  parseConfigFile(name: string): {
    projectReferences?: unknown[] | undefined
    options: Record<string, unknown>
    errors: NativeDiagnostic[]
    fileNames: string[]
  }

  /**
   * Reads a `tsconfig.json` without the configurations it extends.
   *
   * @param name - Path of the file.
   * @returns The first syntax error of the file, if it has one.
   */
  readConfigFile(name: string): { error?: NativeDiagnostic | undefined }

  /**
   * Ends the process.
   */
  close(): void
}

/**
 * Program of a snapshot.
 */
export interface NativeProgram {
  /**
   * Finds what keeps the declaration file of a file from being built.
   *
   * @param name - Name of the file in the program.
   * @returns Its diagnostics.
   */
  getDeclarationDiagnostics(name: string): readonly NativeDiagnostic[]

  /**
   * Finds the syntax errors of a file.
   *
   * @param name - Name of the file in the program.
   * @returns Its diagnostics.
   */
  getSyntacticDiagnostics(name: string): readonly NativeDiagnostic[]

  /**
   * Checks the types of a file.
   *
   * @param name - Name of the file in the program.
   * @returns Its diagnostics.
   */
  getSemanticDiagnostics(name: string): readonly NativeDiagnostic[]

  /**
   * Lists the files of the program, those of the library of TypeScript and
   * declaration files among them.
   *
   * @returns Their names.
   */
  getSourceFileNames(): readonly string[]

  /**
   * Id of the program, the same in each snapshot made from the first one.
   */
  id: string
}

/**
 * Parts of the API of TypeScript 7.1 and later that the type check of survivors
 * uses, from the exports `typescript/sync` and `typescript/fs`. Its compiler is
 * a process of its own, and a method that asks it for something blocks this
 * process until the answer. The types are written by hand, as the `typescript`
 * mootant is built with has no such exports.
 */
export interface NativeTypescriptApi {
  /**
   * Puts texts in place of files for a snapshot, in memory only.
   *
   * @param files - Names of the files and their texts.
   * @returns File system to give to a snapshot.
   */
  createFileSystemLayer(files: [name: string, text: string][]): unknown

  /**
   * Starts a compiler.
   */
  API: new (options: { cwd: string }) => NativeCompiler

  /**
   * Numbers of the categories of diagnostics.
   */
  DiagnosticCategory: { Error: number }
}

/**
 * Diagnostic of a file or of a configuration.
 */
export interface NativeDiagnostic {
  /**
   * Category, one of `DiagnosticCategory`.
   */
  category: number

  /**
   * First message of the chain.
   */
  text: string

  /**
   * Number of the diagnostic, without `TS`.
   */
  code: number

  /**
   * Offset where its code starts, in UTF-16 units.
   */
  pos: number

  /**
   * Offset where its code ends, in UTF-16 units.
   */
  end: number
}

/**
 * State of the compiler that never changes: files and the programs over them.
 */
interface NativeSnapshot {
  /**
   * Creates a snapshot that differs from this one, which stays as it is.
   *
   * @param changes - Texts in place of files, and ids of the programs to bring
   *   up to date with them.
   * @returns Snapshot with the changes.
   */
  update(changes: {
    ensurePrograms: string[]
    fileSystem: unknown
  }): NativeSnapshot

  /**
   * Gives a program of the snapshot.
   *
   * @param id - What `id` of the program is in any snapshot.
   * @returns The program, or undefined when the snapshot has none with the id.
   */
  getProgram(id: string): NativeProgram | undefined

  /**
   * Lets the compiler free the snapshot.
   */
  dispose(): void
}
