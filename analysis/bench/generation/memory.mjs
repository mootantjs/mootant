/** Linux only. Probe reserved address space apart from resident pages. */
import { spawnSync } from 'node:child_process'
import { strictEqual } from 'node:assert'
import { readFileSync } from 'node:fs'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

function memory() {
  let status = readFileSync('/proc/self/status', 'utf8')
  return Object.fromEntries(['VmSize', 'VmPeak', 'VmRSS', 'VmHWM'].map(key => {
    let row = status.split('\n').find(line => line.startsWith(key + ':'))
    return [key, Number(row.split(/\s+/)[1])]
  }))
}

if (process.argv[2] === '--one') {
  let [name, root] = process.argv[3].split('=')
  let get = path => import(pathToFileURL(resolve(root, 'dist/core', path)))
  let { parseFile } = await get('parser/parse-file.js')
  let { parseStatement } = await get('text/parse-statement.js')
  function parse() {
    strictEqual(parseFile('case.ts', 'export const price = 3').kind, 'parsed')
    strictEqual(parseStatement('(price + 4)', 'ts').type, 'ExpressionStatement')
  }
  let start = new Date()
  let before = memory()
  parse()
  let first = memory()
  for (let iteration = 1; iteration < 1000; iteration++) parse()
  console.log(JSON.stringify({ name, start, before, first, final: memory(), end: new Date() }))
} else {
  let names = process.argv.slice(2)
  for (let i = 0; i < 4; i++) {
    for (let arg of names) {
      let result = spawnSync(process.execPath, [fileURLToPath(import.meta.url), '--one', arg],
        { stdio: 'inherit' })
      strictEqual(result.status, 0)
    }
    names.push(names.shift())
  }
}
