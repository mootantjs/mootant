/**
 * What the code of a test process or worker reads while the tracking runs
 * (`trackInputs`).
 */
export interface InputTracking {
  /**
   * Returns what the code read so far, as `stop` does, and goes on recording:
   * from then on, each variable the code reads for the first time, `*`
   * included, and each file it reads for the first time that counts go to
   * `receive` as they are read, one per call; a listing of the variables holds
   * back no read (`trackEnvironment`'s `late`), since the process may end
   * before the listing does.
   *
   * @param receive - Receives the name of a variable in `environment`, or the
   *   path of a file in `files`.
   * @returns What `stop` returns.
   */
  follow(
    receive: (read: { environment: string[]; files: string[] }) => void,
  ): ReturnType<InputTracking['stop']>

  /**
   * Stops recording what the code reads.
   *
   * @returns Each sorted: the names of the environment variables read, `*` when
   *   the code listed them all, `LISTED_NAMES` when it listed their names
   *   alone, the files read that the code changed itself, and the files read;
   *   and what `writes` tells.
   */
  stop(): {
    environment: string[]
    modified: string[]
    files: string[]
    writes: boolean
  }

  /**
   * Tells whether an absolute path lies in a directory that `mkdtemp` made for
   * the code, where nothing is but what the code makes.
   */
  temporary(file: string): boolean

  /**
   * Tells whether the code wrote a path itself (`trackFileInputs`), such as a
   * module it makes and then loads.
   */
  owns(file: string): boolean

  /**
   * Files and directories read so far that count as inputs
   * (`createInputFilter`), a missing one included, that the code had not
   * written before; the set stays live until `stop`.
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

  /**
   * `process.env` as Node made it, which reports nothing.
   */
  real: NodeJS.ProcessEnv

  /**
   * Names of the variables whose reads go unrecorded while they are in it; the
   * test runner adds and removes them around code of its own that reads them
   * where no code of the project runs.
   */
  skipped: Set<string>

  /**
   * Tells whether the code may have changed a path that counts so far, where
   * another run of it finds what is left (`UnitEndRecord.writes`).
   */
  writes(): boolean
}
