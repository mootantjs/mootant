import { writeFileSync } from 'node:fs'
import path from 'node:path'

import { askNode } from './ask-node'

/**
 * Script that writes to the file its argument names the version of Node.
 */
const VERSION_PROBE =
  'require("fs").writeFileSync(process.argv[1], JSON.stringify(process.version))'

/**
 * Script that writes to the file its second argument names whether Node strips
 * TypeScript types without flags, and whether it compiles CommonJS modules
 * through `Module.prototype._compile` once a synchronous module hook is
 * registered: it patches `_compile`, registers a `load` hook that changes
 * nothing and imports the empty CommonJS file its first argument names, by its
 * real path, which is the one `_compile` gets. Without `registerHooks` the test
 * processes register no synchronous hook, so `_compile` sees every CommonJS
 * module and nothing is imported. A failed import ends the script with an
 * error.
 */
const DEFAULTS_PROBE = `
let api = require('module')
let fs = require('fs')
let probe = fs.realpathSync(process.argv[1])
let answer = compiles => {
  let typescript = typeof process.features.typescript === 'string'
  fs.writeFileSync(process.argv[2], JSON.stringify([typescript, compiles]))
}
if (typeof api.registerHooks !== 'function') {
  answer(true)
} else {
  let compiles = false
  let compile = api.Module.prototype._compile
  api.Module.prototype._compile = function (content, filename, ...rest) {
    if (filename === probe) {
      compiles = true
    }
    return compile.call(this, content, filename, ...rest)
  }
  api.registerHooks({ load: (url, context, next) => next(url, context) })
  import(require('url').pathToFileURL(probe).href).then(() => answer(compiles))
}
`

/**
 * Asks a Node binary for its version, whether it strips TypeScript types by
 * default (`process.features.typescript`, Node 22.18 and later), and whether it
 * compiles CommonJS modules through `Module.prototype._compile` once a
 * synchronous module hook is registered, which some versions do not do, such as
 * Node 22.15 to 22.22.2 and 24.0 to 24.11.0. The last two questions go to the
 * binary itself, without `NODE_OPTIONS`: the test processes may get others, and
 * loaders could make the import of its empty CommonJS file fail or change. That
 * file goes to the work directory, and so do the answers (`askNode`). The error
 * of a binary that cannot answer names the question and gives what the binary
 * printed to its standard error, else how it ended or why it did not start; one
 * that ends without an answer is told so, with the modules its `NODE_OPTIONS`
 * loads, which can end it first, and what it printed.
 *
 * @param node - Path or name of the Node binary.
 * @param directory - Work directory of the run.
 * @returns Version, such as `v22.12.0`, whether types are stripped without
 *   flags, and whether `_compile` compiles CommonJS modules.
 * @throws {Error} When the binary cannot run or answer.
 */
export async function readNodeRuntime(
  node: string,
  directory: string,
): Promise<{ typescript: boolean; compiles: boolean; version: string }> {
  let version = (await askNode(node, {
    failure: `mootant cannot run Node at ${node}`,
    answer: path.join(directory, 'version.json'),
    flags: ['-e', VERSION_PROBE],
    env: process.env,
  })) as string
  let probe = path.join(directory, 'probe.cjs')
  writeFileSync(probe, '')
  let environment = { ...process.env }
  delete environment['NODE_OPTIONS']
  let [typescript, compiles] = (await askNode(node, {
    failure: `mootant cannot ask Node at ${node} whether it compiles CommonJS modules through Module.prototype._compile`,
    answer: path.join(directory, 'defaults.json'),
    flags: ['-e', DEFAULTS_PROBE, probe],
    env: environment,
  })) as [boolean, boolean]
  return { typescript, compiles, version }
}
