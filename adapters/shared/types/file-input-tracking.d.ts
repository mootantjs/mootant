/**
 * What code reads while the tracking runs (`trackFileInputs`).
 */
export interface FileInputTracking {
  /**
   * Stops recording what the code reads.
   *
   * @returns Each sorted: the files counted that the code changed itself, and
   *   the files counted.
   */
  stop(): { modified: string[]; files: string[] }

  /**
   * Returns what the code read so far, as `stop` does, and goes on recording.
   *
   * @returns Each sorted: the files counted that the code changed itself, and
   *   the files counted.
   */
  list(): { modified: string[]; files: string[] }

  /**
   * Tells whether an absolute path lies in a directory that `mkdtemp` made for
   * the code, where nothing is but what the code makes.
   */
  temporary(file: string): boolean

  /**
   * Tells whether the code wrote a path itself, by the path it gave or by the
   * real path of its directory, also after `stop`.
   */
  owns(file: string): boolean

  /**
   * Files and directories read so far, a missing one included, that the filter
   * accepted and the code had not written before; the set stays live until
   * `stop`.
   */
  files: ReadonlySet<string>

  /**
   * Takes in the absolute path of a file or directory that the code is about to
   * change in another way than through `node:fs`, or opens in a way that lets
   * it change it later.
   */
  change(file: string): void

  /**
   * Takes in the absolute path of a file or directory at which nothing of what
   * was there could stay, once the code wrote or removed it in another way than
   * through `node:fs`.
   */
  write(file: string): void

  /**
   * Takes in the absolute path of a file or directory that the code reads in
   * another way than through `node:fs`, whether it exists or not.
   */
  read(file: string): void
}
