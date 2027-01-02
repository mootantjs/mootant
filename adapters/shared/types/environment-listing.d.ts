/**
 * Listing of the names of an environment proxy in the current synchronous run,
 * and how far it got (`createEnvironmentProxy`).
 */
export interface EnvironmentListing {
  /**
   * Last read of the listing, while no other read came after it: the name and
   * whether its value was read rather than its descriptor; or null.
   */
  last: { value: boolean; name: string } | null

  /**
   * Keys the listing returned that are not enumerable, as Bun's `process.env`
   * has some: a copy asks for their descriptor and never reads their value.
   */
  hidden: ReadonlySet<string | symbol>

  /**
   * Names whose value a listing that reads the values after all descriptors, in
   * any order, as `JSON.stringify` and Node passing them to a child process do,
   * has yet to read; or null before it reads one.
   */
  unread: Set<string> | null

  /**
   * Name the listing reads at the moment through another proxy, which then
   * reads it from its own target, as Vitest's `import.meta.env` reads
   * `process.env`, or null.
   */
  nested: string | null

  /**
   * Names reported at the end of the synchronous run unless the listing reads
   * every name first: variables counted by name only that it read so far, or,
   * while it is not `whole`, every variable read since, with `LISTED_NAMES`
   * once `Object.keys` asked for every descriptor and `*` before.
   */
  deferred: Set<string>

  /**
   * Whether one of the values read after names alone came out of their order or
   * after another read, so that the variables counted by name only may be read
   * for themselves and are reported even when the listing goes through every
   * name.
   */
  interrupted: boolean

  /**
   * Names read by value right before the listing, which rest destructuring
   * leaves out of it; none for one of `Object.keys`.
   */
  taken: Set<string>

  /**
   * Number of descriptors the listing asked for.
   */
  described: number

  /**
   * Enumerable names the listing returned, in its order.
   */
  names: string[]

  /**
   * Number of values the listing read.
   */
  copied: number

  /**
   * Whether the listing is reported as `*`; false for the names `Object.keys`
   * lists, until code reads the value of each or a proxy between the two reads
   * any before `Object.keys` asked for every descriptor.
   */
  whole: boolean

  /**
   * Index in `names` after the last name the listing asked the descriptor of.
   */
  next: number
}
