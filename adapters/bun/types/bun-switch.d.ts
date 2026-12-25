/**
 * What the switch of a unit knows of the modules (`installBunSwitch`).
 */
export interface BunSwitch {
  /**
   * Lists the files the unit switches that ran past mootant so far: the
   * switched text of one never ran, as when a plugin of the project reads it as
   * bytes; or Bun loaded one under an id it asks no hook about.
   *
   * @param cached - Keys of Bun's cache of modules.
   * @returns Absolute paths, each once.
   */
  listPast(cached: readonly string[]): string[]

  /**
   * Tells whether the unit switches a file.
   */
  planned(file: string): boolean

  /**
   * Ids of the modules that mootant's hooks were asked about, with the queries
   * of the imports, but for those of CommonJS that a statement names, which
   * mootant leaves to Bun.
   */
  asked: ReadonlySet<string>
}
