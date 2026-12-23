/**
 * Static description of a mutator.
 */
export interface MutatorMeta<Options extends object> {
  /**
   * Checks the options of the mutator, which users write, so any key may hold
   * any value: returns what is wrong with them, such as `"rounds" is not an
   * option`, or null when nothing is. Mootant calls it once per run for a
   * mutator that is on, also when it is on without options, and never for one
   * that is off. The options are those that `create` gets: the options of the
   * configuration or of the preset that turns the mutator on, merged over
   * `defaultOptions` and frozen. A returned text stops the run, or the call of
   * `listMutants` from `mootant/testing`, before any file is mutated, with an
   * error that names the mutator and where it is turned on; so does an
   * exception. The function must be synchronous and must not change the
   * options. When omitted, options are not checked.
   *
   * Adding it to a published mutator is a breaking change: options that were
   * silently ignored or misread now stop the run. Release it as one, and name
   * in the release notes the options that are now rejected and what to write
   * instead.
   *
   * @example
   *
   * ```ts
   * defaultOptions: { round: false },
   * validateOptions({ round, ...others }) {
   *   let unknown = Object.keys(others).at(0)
   *   if (unknown !== undefined) {
   *     return `"${unknown}" is not an option, use "round"`
   *   }
   *   return typeof round === 'boolean' ? null : '"round" is not true or false'
   * },
   * ```
   */
  // eslint-disable-next-line typescript/method-signature-style -- TypeScript lets a method declare a narrower parameter, such as Options.
  validateOptions?: (
    options: Readonly<
      Partial<Record<keyof Options & string, unknown>> & Record<string, unknown>
    >,
  ) => string | null

  /**
   * Whether mutants of this mutator count for the solitary rule, which drops a
   * coarse mutant, such as a statement removal, when a counted mutant lies
   * inside it. The rule guesses that a test which kills a counted mutant also
   * kills the coarse one, as a test does that checks a result only the code
   * around the mutant produces. The guess fails for a test that checks only
   * that something did not happen, is gone or is back to its first value: it
   * also passes when that code never runs. Set it to false when such a test may
   * be the only one that kills the mutants: a removed `?.` is killed by
   * expecting no error for a nullish value, and `[a, b]` → `[]` in
   * `useEffect(sync, [a, b])`, where `sync` runs `flag = a` on a `flag` that
   * starts false, by a test that renders with `a` true, then false, and expects
   * `flag` to be false, which passes with the whole call removed. A replacement
   * overrides it for its own mutant (see `Replacement.countsForSolitary`). True
   * when omitted.
   */
  countsForSolitary?: boolean

  /**
   * Options used when a preset turns the mutator on without options. Preset
   * options are merged over them, key by key.
   */
  defaultOptions?: Options

  /**
   * One sentence naming the fault the mutator models. Reports print it next to
   * every mutant.
   */
  description: string

  /**
   * Address of the page that documents the mutator, such as
   * `https://mootant.org/mutators/array-element`: an absolute URL that starts
   * with `http://` or `https://` and a host, with no spaces or backslashes,
   * else the plugin is invalid. The HTML report links the mutator to it, and
   * the full JSON reports give it in `mutators`.
   */
  url?: string
}
