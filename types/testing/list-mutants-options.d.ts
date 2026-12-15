import type { MutatorSetting } from '../mutator/mutator-setting'
import type { PresetSettings } from '../config/preset-settings'
import type { Plugin } from '../config/plugin'

/**
 * Snippet to list and how to list it: the keys of a configuration file that
 * decide the mutators, with the same meaning, except that `extends` names no
 * preset when omitted.
 */
export interface ListMutantsOptions {
  /**
   * Mutator settings over those of the presets, keyed by mutator id: `'on'`,
   * `'off'` or `['on', options]`, as in a configuration file.
   */
  mutators?: Record<string, MutatorSetting>

  /**
   * Preset settings over those of the presets, as in a configuration file. With
   * `templates` off, the template of a component is not mutated, but the
   * compiler of the component still checks that the mutants can be hosted, as
   * in `mootant run`.
   */
  settings?: Partial<PresetSettings>

  /**
   * Plugins keyed by namespace, as in a configuration file.
   */
  plugins?: Record<string, Plugin>

  /**
   * Ids of the presets to extend, such as `recommended` or a preset of a
   * plugin. When omitted, no preset: only the mutators that `mutators` turns on
   * run, and every preset setting keeps its default, so `loggers` is empty and
   * a mutator also changes the message of a call like `console.log('saved')`,
   * which a project that extends `recommended` leaves alone. A configuration
   * file extends `recommended` when it omits `extends`. Options without
   * `extends` and `mutators` are rejected, as no mutator is on; with either, a
   * listing where every mutator is off is empty.
   */
  extends?: string[]

  /**
   * Whether the result lists the candidates that were considered and not
   * emitted, as `mootant list --skipped` does; false when omitted.
   */
  skipped?: boolean

  /**
   * Name of the snippet, whose extension selects the language or the framework
   * as for a file of a project: `.js`, `.jsx`, `.mjs`, `.cjs`, `.ts`, `.tsx`,
   * `.mts`, `.cts`, `.vue`, `.svelte` or `.astro`, and not a declaration file;
   * `example.ts` when omitted. Every JavaScript extension parses JSX, and of
   * the TypeScript ones only `.tsx` does. The name is also part of the ids of
   * the mutants, which match those of `mootant list` when the name is the path
   * that it prints for the file: relative to the root of the project, with `/`
   * separators, in Unicode normalization form C. The root is the directory of
   * the configuration file that `mootant list` finds from its working directory
   * up or takes from `--config`, or else that working directory, so in a
   * monorepo with the file at its root a name may be `packages/app/src/a.ts`.
   * The name is normalized without the file system: `./` is dropped, and so is
   * each name that a later `..` undoes, with that `..`; the Windows separator
   * becomes `/`; and an absolute path, or a leading `..`, is resolved against
   * the working directory of the process as `process.cwd()` spells it. So
   * `src/a.ts`, `./src/a.ts`, `src/b/../a.ts` and, on Windows, the `src\a.ts`
   * that `path.join('src', 'a.ts')` gives all list the mutants of `src/a.ts`
   * from any working directory. The absolute path of the file does too when the
   * working directory is the root, unless it goes through a symbolic link, such
   * as `os.tmpdir()` on macOS, or spells a directory name in another letter
   * case or Unicode form: the CLI reads those from the file system.
   */
  filename?: string

  /**
   * Text of the snippet.
   */
  code: string
}
