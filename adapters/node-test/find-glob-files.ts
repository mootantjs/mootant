import { writeFile, mkdir } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { createRequire } from 'node:module'
import path from 'node:path'

import { getDisplayPath } from '../../core/run/get-display-path'
import { getDefaultPatterns } from './get-default-patterns'
import { findGlobPaths } from './find-glob-paths'
import { readPathKind } from './read-path-kind'
import { askNode } from '../shared/ask-node'

/**
 * The slashes at the end of a folder's path, which Node cuts off too before it
 * searches the folder.
 */
const TRAILING_SLASHES = /[/\\]+$/u

/**
 * Script that reads globs and their folder from the file its first argument
 * names and writes what they match, as `findGlobPaths` finds it, to the file
 * its second argument names.
 */
const GLOB_SCRIPT = `
let fs = require('fs')
let { globs, root } = JSON.parse(fs.readFileSync(process.argv[1], 'utf8'))
let exclude = name => name === 'node_modules'
let found = fs.globSync(globs, { cwd: root, exclude })
fs.writeFileSync(process.argv[2], JSON.stringify(found))
`

/**
 * Finds the files that `node --test` of Node 22 and later runs for its words,
 * each of which is a glob, also one that names a file, or without any for the
 * default globs. The Node that runs the tests reads the globs: this process
 * when it is the same binary (`findGlobPaths`), else a process of that one, so
 * each version finds what it runs. A folder that a word names is searched with
 * the default globs of Node by a version that does so (`searchesFolders`); any
 * other folder that a glob matches runs as a module, from its `package.json` or
 * its `index.js`.
 *
 * @param words - Words of the test command after its flags.
 * @param place - Where and with what the command runs.
 * @param place.directory - Work directory of the run.
 * @param place.version - Version of the Node binary, such as `v24.1.0`.
 * @param place.strips - Whether it strips TypeScript types.
 * @param place.tool - `node`, or `tsx` with default globs of its own.
 * @param place.node - Node binary that runs the tests.
 * @param place.root - Project root.
 * @returns Absolute paths of the files.
 * @throws {Error} When a path that Node runs holds no module that mootant
 *   finds.
 */
export async function findGlobFiles(
  words: readonly string[],
  place: {
    tool: 'node' | 'tsx'
    directory: string
    version: string
    strips: boolean
    node: string
    root: string
  },
): Promise<string[]> {
  let { directory, version, strips, node, root, tool } = place
  let globs =
    words.length === 0 ?
      getDefaultPatterns(tool, strips)
    : words.filter(word => word !== '')
  let folders = new Set(
    globs.filter(glob => readPathKind(path.resolve(root, glob)) === 'folder'),
  )
  if (folders.size > 0 && (await searchesFolders(node, directory))) {
    let inner = getDefaultPatterns('node', strips)
    globs = globs.flatMap(glob =>
      folders.has(glob) ?
        inner.map(name => `${glob.replace(TRAILING_SLASHES, '')}/${name}`)
      : [glob],
    )
  }
  let found =
    node === process.execPath ?
      findGlobPaths(root, globs)
    : await askGlobPaths(node, { directory, globs, root })
  let { resolve } = createRequire(path.join(root, 'package.json'))
  return found.map(file => {
    if (readPathKind(file) === 'file') {
      return file
    }
    try {
      return resolve(file)
    } catch {
      throw new Error(
        `The test command makes Node ${version} run ${getDisplayPath(file, root)}, which is no file and in which mootant finds no module; name only files in it or set nodeTestAdapter({ files }).`,
      )
    }
  })
}

/**
 * Asks a Node binary what globs match, without the modules of `NODE_OPTIONS`.
 *
 * @param node - Path or name of the Node binary.
 * @param question - What to ask.
 * @param question.directory - Work directory of the run, for the question and
 *   the answer.
 * @param question.globs - Globs, none of them empty.
 * @param question.root - Folder that relative globs start from.
 * @returns Absolute paths of files, folders and links.
 * @throws {Error} When the binary cannot run or answer.
 */
async function askGlobPaths(
  node: string,
  question: { directory: string; globs: string[]; root: string },
): Promise<string[]> {
  let { directory, globs, root } = question
  let file = path.join(directory, 'globs.json')
  await writeFile(file, JSON.stringify({ globs, root }))
  let found = (await askNode(node, {
    failure: `mootant cannot list the test files with Node at ${node}`,
    flags: ['--no-warnings', '-e', GLOB_SCRIPT, file],
    env: { ...process.env, NODE_OPTIONS: undefined },
    answer: path.join(directory, 'files.json'),
  })) as string[]
  return found.map(match => path.resolve(root, match))
}

/**
 * Asks a Node binary what `node --test` does with a folder: Node 26.8 and later
 * search it for test files, earlier versions run it as a module. It runs the
 * tests of an empty folder, which only a search ends without an error, from
 * where every question is asked, as the place can decide which binary a name
 * leads to.
 *
 * @param node - Path or name of the Node binary.
 * @param directory - Work directory of the run, where the empty folder goes.
 * @returns True when the binary searches folders.
 */
async function searchesFolders(
  node: string,
  directory: string,
): Promise<boolean> {
  let empty = path.join(directory, 'empty')
  await mkdir(empty, { recursive: true })
  return new Promise(resolve => {
    execFile(
      node,
      ['--test', empty],
      {
        env: {
          ...process.env,
          NODE_TEST_CONTEXT: undefined,
          NODE_OPTIONS: undefined,
        },
      },
      error => {
        resolve(error === null)
      },
    )
  })
}
