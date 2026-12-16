/**
 * Static description of a mutator.
 */
export interface MutatorMeta<Options extends object> {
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
