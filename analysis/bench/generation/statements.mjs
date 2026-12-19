/** Probe replacement parsing in cold programs. Run with --expose-gc. */
import { strictEqual } from 'node:assert'
import { isDeepStrictEqual } from 'node:util'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

let trees = new Map()
for (let pair of process.argv.slice(2)) {
  let [name, dir] = pair.split('=')
  let get = path => import(pathToFileURL(resolve(dir, 'dist/core', path)))
  let { readReplacementText } = await get('generate/read-replacement-text.js')
  let { parseFile } = await get('parser/parse-file.js')
  let { indexTree } = await get('tree/index-tree.js')
  trees.set(name, { readReplacementText, parseFile, indexTree })
}
let baseline = trees.get('base')

function load(file) {
  let source = [
    'const topValue = 7',
    'function f() { return 7 }',
    'function* g() { return 7 }',
    'async function a() { return 7 }',
    'async function* ag() { return 7 }',
    'const arrow = () => 7'
  ].join('\n')
  let { parsed } = baseline.parseFile(file, source)
  let tree = baseline.indexTree(parsed.program)
  let literals = tree.order.filter(node => node.type === 'Literal')
  let blocks = tree.order.filter(node => node.type === 'ReturnStatement')
  strictEqual(literals.length, 6)
  strictEqual(blocks.length, 4)
  return { literals, blocks, parsed, tree }
}

function validate() {
  let errors = []
  let total = 0
  for (let ext of ['ts', 'mts', 'cts', 'cjs', 'mjs', 'jsx', 'tsx']) {
    let file = load('context.' + ext)
    for (let node of [...file.literals, ...file.blocks]) {
      let cases = [
        'await task()', 'yield expression', 'yield await', 'import.meta.url',
        'await', 'yield', 'x as const', '0', "''", 'true', 'false', 'a) + (b',
        '/💚/gu', '4n', 'f(\n  1\n)', 'return 8', 'return 1; break',
        'if (a {', '<x />', 'x'.repeat(48), 'x'.repeat(49), '0x10', 'x + y'
      ]
      for (let text of [...cases, ...cases.toReversed()]) {
        let expected = baseline.readReplacementText(text, node, file)
        for (let [name, build] of trees) {
          if (name === 'base') continue
          total++
          let actual = build.readReplacementText(text, node, file)
          if (!isDeepStrictEqual(actual, expected)) {
            errors.push({ name, ext, text, position: node.start })
          }
        }
      }
    }
  }
  console.log(JSON.stringify({ total, mismatches: errors.length, examples: errors.slice(0, 3) }))
  if (errors.length) process.exitCode = 1
}

let { tree, parsed, literals } = load('sample.ts')
let common = ['true', 'false', '0', '1', "''", 'a && b', 'a?.b', 'x', 'await f()']
let unique = Array.from({ length: 160 }, (_, n) => 'x + ' + n)
function exercise(build, inputs) {
  let total = 0
  for (let count = 0; count < 50; count++) {
    let file = { tree, parsed: { ...parsed } }
    for (let i = 0; i < 160; i++) {
      let text = inputs[i % inputs.length]
      let result = build.readReplacementText(text, literals[i % literals.length], file)
      if (result) total++
    }
  }
  return total
}

validate()
for (let [phase, inputs] of [['repeated', common], ['unique', unique]]) {
  let names = [...trees.keys()]
  for (let name of names) exercise(trees.get(name), inputs)
  for (let iteration = 1; iteration <= 8; iteration++) {
    for (let name of names) {
      global.gc()
      let start = new Date()
      let usage = process.cpuUsage()
      let t = performance.now()
      let total = exercise(trees.get(name), inputs)
      let wallMs = performance.now() - t
      let { user, system } = process.cpuUsage(usage)
      console.log(JSON.stringify({
        phase, name, iteration, start, end: new Date(), total,
        wallMs: +wallMs.toFixed(3), cpuMs: (user + system) / 1000
      }))
    }
    names.push(names.shift())
  }
}
