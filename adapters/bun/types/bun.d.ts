/**
 * Module `bun` of Bun, as far as the child code uses it.
 */
declare module 'bun' {
  /**
   * The object that Bun also keeps as the global `Bun`.
   */
  export interface BunApi {
    /**
     * Class of parsers, each for one language.
     */
    Transpiler: new (options: {
      /**
       * Language of the texts.
       */
      loader: ModuleText['loader']

      /**
       * Whether imports that the text does not use, but in types, are left out.
       */
      trimUnusedImports: boolean
    }) => {
      /**
       * Lists what the text of a module exports and imports.
       *
       * @throws When the text has a syntax error.
       */
      scan(text: string): {
        imports: Pick<ResolveRequest, 'kind'>[]
        exports: string[]
      }
    }

    /**
     * Finds the file that an import loads, or gives the name itself for a
     * module of Bun.
     *
     * @param name - What the import names.
     * @param directory - Absolute path of the directory of the importing file.
     * @param esm - Whether `import` asks, as it does by default, or `require`,
     *   to which a package may give another file.
     * @returns Absolute path of the file.
     * @throws When there is no such file.
     */
    resolveSync(name: string, directory: string, esm?: boolean): string

    /**
     * Opens a file, which is read by the methods of the result.
     */
    file(path: unknown, options?: object): { text(): Promise<string> }

    /**
     * Starts a process, from its words and options or from options that hold
     * the words.
     */
    spawnSync(...parameters: unknown[]): unknown

    /**
     * Does the same without waiting for its end.
     */
    spawn(...parameters: unknown[]): unknown

    /**
     * Parser of JSON with comments and trailing commas.
     */
    JSONC: { parse(text: string): unknown }

    /**
     * Parser of TOML.
     */
    TOML: { parse(text: string): unknown }

    /**
     * Class of glob patterns, whose methods list the files that match one.
     */
    Glob: { prototype: object }

    /**
     * Registers a plugin of the module loader, whose setup runs at once.
     */
    plugin: PluginRegister

    /**
     * Commit that this Bun was built from.
     */
    revision: string

    /**
     * Version, such as `1.5.0`.
     */
    version: string

    /**
     * Absolute path of the main module: under `bun test`, of the test file that
     * runs.
     */
    main: string
  }

  /**
   * What the setup of a plugin registers its hooks with.
   */
  export interface PluginBuilder {
    /**
     * Adds a hook that may tell the id of the module that an import or another
     * way to resolve a name asks for, or undefined to pass the name on.
     */
    onResolve(
      constraints: { filter: RegExp },
      resolve: (
        request: ResolveRequest,
      ) => { namespace?: string; path: string } | undefined,
    ): void

    /**
     * Adds a hook that may give the text of a module, or undefined to pass it
     * on to the next hook. It gets the id of the module: for a file its
     * absolute path, with the query of the import if there is one.
     */
    onLoad(
      constraints: { namespace?: string; filter: RegExp },
      load: (module: { path: string }) => ModuleText | undefined,
    ): void

    /**
     * Gives the text of the module with an id, which Bun then keeps as it is
     * and asks no hook about.
     */
    module(id: string, load: () => ModuleText): void
  }

  /**
   * Name that Bun looks up.
   */
  export interface ResolveRequest {
    /**
     * What asks for it. `import()`, `import.meta.resolve()` and
     * `Bun.resolveSync()` are all a `dynamic-import`.
     */
    kind:
      'import-statement' | 'require-resolve' | 'dynamic-import' | 'require-call'

    /**
     * Absolute path of the folder that a relative name starts from; none for
     * the test file.
     */
    resolveDir?: string

    /**
     * The name, or the absolute path for a `file:` URL.
     */
    path: string
  }

  /**
   * Text of a module, with the language it is in.
   */
  export interface ModuleText {
    /**
     * Language that Bun compiles the text from.
     */
    loader: 'jsx' | 'tsx' | 'js' | 'ts'

    /**
     * The text itself.
     */
    contents: string
  }

  /**
   * Function that registers plugins.
   */
  export interface PluginRegister {
    (plugin: { setup(build: PluginBuilder): void; name: string }): void

    /**
     * Removes every plugin of the process.
     */
    clearAll(): void
  }

  let bun: BunApi
  export default bun
}
