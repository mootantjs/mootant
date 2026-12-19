/**
 * In-process microbenchmarks of built kernels. Run at the pristine checkout.
 * Arguments are base=., then any of walk=..., id=..., raw=... and combo=...
 * Use --expose-gc. No measurements include importing the build or validation.
 */
import { deepStrictEqual, strictEqual } from 'node:assert'
import { readdirSync, readFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

let variants = new Map()
for (let pair of process.argv.slice(2)) {
  let [name, dir] = pair.split('=')
  let get = path => import(pathToFileURL(resolve(dir, 'dist/core', path)))
  let { parseFile } = await get('parser/parse-file.js')
  let { walkTree } = await get('tree/walk-tree.js')
  let { assignMutantIds } = await get('identity/assign-mutant-ids.js')
  variants.set(name, { parseFile, walkTree, assignMutantIds })
}
let base = variants.get('base')
let core = readdirSync('core', { recursive: true })
  .filter(file => file.endsWith('.ts') && !file.endsWith('.d.ts'))
  .sort()
  .map(file => [file, readFileSync(resolve('core', file), 'utf8')])
let trees = core.map(([file, text]) => {
  let result = base.parseFile(file, text)
  strictEqual(result.kind, 'parsed')
  return result.parsed.program
})
let extra = [
  ['cjs.js', 'if (require.main === module) return\n'],
  ['invalid.ts', 'const !invalid = /a/g'],
  ['literal.jsx', '\uFEFF#!/usr/bin/env node\r\nconst x = <a>{"💚"}</a>'],
  ['value.ts', '/* test */ const re = /\\w+/gu, n = 2n ** 64n']
]
let source = "💚\r\n0n + 'a'\r\nx * x\ra / b"
let candidates = Array.from({ length: 20_000 }, (_, i) => ({
  registered: { id: ['boolean', 'custom/first'][i % 2] },
  scope: i % 11 === 0 ? null : 'outer.fn' + (i % 13),
  start: [0, 4, 9][i % 3],
  end: [12, 16, source.length][i % 3],
  text: ['\n', '\r\n', '', '💚', '() => 0'][i % 5]
}))

function ids(build) {
  return build.assignMutantIds(candidates, 'scope/💚.ts', source)
}

function trace(build, program, prune) {
  let seen = []
  build.walkTree(program, (node, slot) => {
    seen.push(node.type, node.start, node.end, slot.parent?.start, slot.key, slot.index)
    return !prune || node.type !== 'BlockStatement'
  })
  return seen
}

function validate(build, phase) {
  if (phase === 'walk') {
    for (let tree of trees) {
      for (let prune of [true, false]) {
        deepStrictEqual(trace(build, tree, prune), trace(base, tree, prune))
      }
    }
  } else if (phase === 'raw') {
    let failures = []
    for (let [file, text] of [...core, ...extra]) {
      if (!isDeepStrictEqual(build.parseFile(file, text), base.parseFile(file, text))) {
        failures.push(file)
      }
    }
    console.log(JSON.stringify({
      total: core.length + extra.length, mismatches: failures.length, examples: failures.slice(0, 5)
    }))
    if (failures.length) process.exitCode = 1
  } else {
    deepStrictEqual([...ids(build).values()], [...ids(base).values()])
  }
}

function exercise(build, phase) {
  let total = 0
  if (phase === 'raw') {
    for (let [file, text] of core) {
      let result = build.parseFile(file, text)
      total += result.parsed.program.body.length
    }
  } else if (phase === 'walk') {
    for (let tree of trees) {
      build.walkTree(tree, () => {
        total++
        return true
      })
    }
  } else {
    total = ids(build).size
  }
  return total
}

for (let phase of ['walk', 'id', 'raw']) {
  let variant = variants.has(phase) ? phase : 'combo'
  if (!variants.has(variant)) continue
  let names = ['base', variant]
  validate(variants.get(variant), phase)
  for (let name of names) {
    exercise(variants.get(name), phase)
    exercise(variants.get(name), phase)
  }
  for (let iteration = 1; iteration <= 8; iteration++) {
    for (let name of names) {
      global.gc()
      let start = new Date()
      let usage = process.cpuUsage()
      let t = performance.now()
      let total = exercise(variants.get(name), phase)
      let wallMs = performance.now() - t
      let { user, system } = process.cpuUsage(usage)
      console.log(JSON.stringify({
        phase, iteration, name, start, end: new Date(), files: core.length,
        total, wallMs: +wallMs.toFixed(3), cpuMs: (user + system) / 1000
      }))
    }
    names.reverse()
  }
}
