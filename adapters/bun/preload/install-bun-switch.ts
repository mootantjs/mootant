import type { ModuleText, BunApi } from 'bun'

import { readFileSync } from 'node:fs'
import { extname } from 'node:path'

import type { BunRecord } from '../types/bun-record'
import type { BunSwitch } from '../types/bun-switch'
import type { BunUnit } from '../types/bun-unit'

import { installMarkerReceivers } from '../../shared/preload/install-marker-receivers'
import { createSourceSwitcher } from '../../shared/preload/create-source-switcher'
import { createFileRecorder } from '../../shared/preload/create-file-recorder'
import { stripByteOrderMark } from '../../../core/text/strip-byte-order-mark'
import { listModulePlaces } from '../../shared/list-module-places'
import { SERVED_KEY } from '../../shared/preload/served-key'
import { createModuleFinder } from './create-module-finder'
import { switchPluginReads } from './switch-plugin-reads'
import { findPlannedFile } from './find-planned-file'
import { LAST_PLUGIN_KEY } from '../last-plugin-key'
import { listPastFiles } from './list-past-files'
import { isUnseenId } from './is-unseen-id'
import { isEsModule } from './is-es-module'

/**
 * Language of a switched text by the extension of its file. Bun takes JSX in
 * every JavaScript file, and for an id with a query, or the original behind a
 * mock, it would read a text without a language as plain JavaScript.
 */
const LOADERS: Partial<Record<string, ModuleText['loader']>> = {
  '.tsx': 'tsx',
  '.cjs': 'jsx',
  '.jsx': 'jsx',
  '.mjs': 'jsx',
  '.cts': 'ts',
  '.mts': 'ts',
  '.js': 'jsx',
  '.ts': 'ts',
}

/**
 * Extensions that Bun tries after a name.
 */
const EXTENSIONS = [...Object.keys(LOADERS), '.json', '.node']

/**
 * End of a name for which Bun also looks for a TypeScript file in its place.
 */
const SCRIPT_END = /\.[cm]?jsx?$/u

/**
 * Components, which Bun loads only through a plugin of the project. Their text
 * cannot end with the call that reports a file as served, which would be
 * markup.
 */
const COMPONENT = /\.(?:svelte|vue)$/u

/**
 * Start of a CommonJS module that `bun build` made, which takes no line after
 * its function.
 */
const BUNDLED_COMMONJS = '// @bun @bun-cjs'

/**
 * `fs.readFileSync` as this module loads, which reports nothing.
 */
let readText = readFileSync

/**
 * `path.extname` as this module loads.
 */
let getExtension = extname

/**
 * Makes Bun load the switched texts of a unit, through a plugin whose hook Bun
 * asks about every module before any plugin of the project, since mootant's
 * preload runs first. It gives the switched text of a file with the text
 * mootant listed mutants from (`createSourceSwitcher`), and leaves every other
 * module to Bun.
 *
 * A module about which Bun asks no hook (`isUnseenId`) counts as soon as
 * something names it, and the plugin then gives Bun the switched text of one
 * under the same id, which `import.meta.url` shows. Bun takes such a text at
 * once, while it still reads the other modules of an `import` statement, and
 * runs CommonJS as soon as it has it, so a CommonJS module would run before
 * those that stand first. One that a statement names is left to Bun and ran
 * past mootant; `import()` and `require()` wait for theirs anyway.
 *
 * When the project has preloads, one of them may register a plugin that has to
 * compile a switched file itself. Then the first hook answers only until the
 * first preload of the project ran. After it Bun asks the plugins of the
 * project, whose reads of the file give the switched text until the module they
 * compile ran (`switchPluginReads`), and at the end mootant's last plugin,
 * which gives the switched text of a file that no plugin took. The module after
 * each preload of the project calls the function under `LAST_PLUGIN_KEY`, which
 * registers one more last plugin; an older one passes, so every plugin has its
 * turn before the newest. A module that Bun asks no plugin about stays out of
 * this.
 *
 * A component counts as served when its text is read. As nothing tells when it
 * ran, and a plugin may load it in parts (`./a.vue?type=script`), reads of it
 * give the switched text until the process ends.
 *
 * What only looks for a module, as `require.resolve()` does, reads the paths
 * that decide what it gets (`listModulePlaces`).
 *
 * `plugin.clearAll()` in the code of the project registers mootant's plugins
 * again. A module that Bun took from the first of them by then stays loaded,
 * and is not given anew, which would run it once more.
 *
 * @param bun - The object `Bun`.
 * @param unit - What to switch.
 * @param report - Receivers of what happens.
 * @param report.write - Writer of the records of served and mismatched files.
 * @param report.read - Receives the paths that decide what a name resolves to.
 * @param report.owns - Tells whether the code wrote a file itself.
 * @param report.load - Receives each module once as it loads: the path of a
 *   switched file, the id of another module.
 * @returns What the switch knows of the modules.
 */
export function installBunSwitch(
  bun: BunApi,
  unit: Pick<BunUnit, 'plugins' | 'only' | 'plan'>,
  report: {
    write(record: BunRecord): void
    owns(file: string): boolean
    load(module: string): void
    read(file: string): void
  },
): BunSwitch {
  let { only } = unit
  let { owns } = report
  let { Transpiler, plugin } = bun
  let finder = createModuleFinder(bun)
  let switcher = createSourceSwitcher({ write: report.write, plan: unit.plan })
  let record = createFileRecorder(report.write, 'served')
  let compiling = new Map<string, Set<string>>()
  let served = new Set<string>()
  let asked = new Set<string>()
  let taken = new Set<string>()
  let passed = new Set<string>()
  let newest = 0

  /**
   * Tells whether the unit switches a file.
   *
   * @param file - Absolute path.
   * @returns Whether it does.
   */
  function planned(file: string): boolean {
    return switcher.planned(file) && (only === null || only === file)
  }

  /**
   * Reports a file whose switched text runs.
   *
   * @param file - Its path.
   */
  function serve(file: string): void {
    served.add(file)
    record(file)
  }

  /**
   * Gives the switched text of a file.
   *
   * @param file - Path of a switched file.
   * @param code - Text on the disk.
   * @returns The switched text, or null for a text mootant did not list mutants
   *   from.
   */
  function getSwitched(file: string, code: string): string | null {
    let text = switcher.switch(file, stripByteOrderMark(code))
    if (text === null) {
      return null
    }
    if (!COMPONENT.test(file)) {
      return text
    }
    serve(file)
    return text.slice(
      0,
      text.lastIndexOf(`\n;globalThis[Symbol.for("${SERVED_KEY}`),
    )
  }

  /**
   * Answers Bun with the switched text of a file, which no plugin compiles.
   *
   * @param file - Path of a switched file.
   * @param id - What Bun asked about, the path with its query.
   * @returns The text, or undefined for a file that Bun has to load itself.
   */
  function getModule(file: string, id: string): ModuleText | undefined {
    compiling.get(file)?.delete(id)
    let loader = LOADERS[getExtension(file)]
    if (loader === undefined) {
      return undefined
    }
    let code = readText(file, 'utf8')
    let contents =
      code.startsWith(BUNDLED_COMMONJS) ? null : getSwitched(file, code)
    return contents === null ? undefined : { contents, loader }
  }

  /**
   * Reports a module as it loads for the first time.
   *
   * @param id - What Bun asked about, the path with its query.
   * @param module - What to report of it.
   */
  function note(id: string, module: string): void {
    if (!asked.has(id)) {
      asked.add(id)
      report.load(module)
    }
  }

  /**
   * Registers the plugin that Bun asks first.
   */
  function installFirst(): void {
    let given = new Set<string>()
    plugin({
      setup(build) {
        build.onResolve({ filter: /./u }, request => {
          let { path: id, kind } = request
          let directory = request.resolveDir ?? ''
          let looked = kind === 'require-resolve' || kind === 'dynamic-import'
          if (
            finder.busy ||
            (!looked && !isUnseenId(id) && !isUnseenId(directory))
          ) {
            return undefined
          }
          let [name = ''] = id.split('?', 1)
          let file = finder.find(name, directory, kind)
          if (looked) {
            let directories = [directory]
            let names = [name, name.replace(SCRIPT_END, '')]
            let places = new Set(
              names.flatMap(start =>
                listModulePlaces(
                  { extensions: EXTENSIONS, name: start, directories, owns },
                  file,
                ),
              ),
            )
            for (let place of places) {
              report.read(place)
            }
          }
          if (file === null) {
            return undefined
          }
          let own = `${file}${id.slice(name.length)}`
          if (!isUnseenId(own)) {
            return undefined
          }
          let switched = findPlannedFile(own, planned) !== null
          if (switched && [given, taken, passed].every(ids => !ids.has(own))) {
            given.add(own)
            let module = getModule(file, own)
            if (module !== undefined) {
              if (
                kind === 'import-statement' &&
                !isEsModule({ Transpiler }, module)
              ) {
                passed.add(own)
              } else {
                build.module(own, () => {
                  taken.add(own)
                  return module
                })
              }
            }
          }
          if (!passed.has(own)) {
            note(own, switched ? file : own)
          }
          return undefined
        })
        build.onLoad({ filter: /./u }, ({ path: id }) => {
          let file = findPlannedFile(id, planned)
          note(id, file ?? id)
          if (file === null) {
            return undefined
          }
          compiling.set(file, (compiling.get(file) ?? new Set()).add(id))
          return newest === 0 ? getModule(file, id) : undefined
        })
      },
      name: 'mootant',
    })
  }

  /**
   * Registers one more plugin that Bun asks last.
   */
  function installLast(): void {
    newest += 1
    let own = newest
    plugin({
      setup(build) {
        build.onLoad({ filter: /./u }, ({ path: id }) => {
          let file = own === newest ? findPlannedFile(id, planned) : null
          return file === null ? undefined : getModule(file, id)
        })
      },
      name: 'mootant-last',
    })
  }

  installMarkerReceivers({
    served: file => {
      /**
       * The call does not tell which module of the file ran, so the oldest one
       * goes.
       */
      let ids = compiling.get(file)
      ids?.delete([...ids][0]!)
      serve(file)
    },
  })
  if (unit.plugins) {
    switchPluginReads(
      bun,
      file => (compiling.get(file)?.size ?? 0) > 0,
      (file, code) => getSwitched(file, code) ?? code,
    )
    Reflect.set(globalThis, Symbol.for(LAST_PLUGIN_KEY), installLast)
  }
  installFirst()
  let clear = plugin.clearAll.bind(plugin)
  plugin.clearAll = () => {
    clear()
    installFirst()
    if (newest > 0) {
      installLast()
    }
  }
  return {
    listPast: cached => listPastFiles(cached, planned, { served, asked }),
    planned,
    asked,
  }
}
