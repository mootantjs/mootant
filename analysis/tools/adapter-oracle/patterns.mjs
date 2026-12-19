import { execFileSync } from 'node:child_process'
import { mkdtemp, writeFile, mkdir } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import path from 'node:path'

let { listNodeTestFiles } = await import(
  pathToFileURL(path.resolve('dist/adapters/node-test/list-node-test-files.js')).href
)
let root = await mkdtemp(path.resolve('patterns-'))
let names = ['x1', 'x2', 'y', 'odd', '.x1']
let prefixes = ['spec', 'spec/sub', 'spec/.generated']
let sources = [
  'control.js',
  ...prefixes.flatMap(prefix => names.map(name => `${prefix}/${name}.js`)),
]
for (let file of sources) {
  await mkdir(path.dirname(path.join(root, file)), { recursive: true })
  await writeFile(
    path.join(root, file),
    `import { test } from 'node:test'\ntest('${file}', () => {})\n`,
  )
}
await writeFile(path.join(root, 'package.json'), '{"type":"module"}\n')
let forms = [
  'x1', 'x?', 'x*', '[xy]*', 'x[1-3]', 'x[!2]', '{x1,y}',
  'x{1..3}', '@(x1|y)', '?(x1|y)', '+(x1|y)', '!(odd)', '.x*', '.*',
]
let rows = []
for (let prefix of ['spec', 'spec/sub', 'spec/**', 'spec/.generated']) {
  for (let form of forms) {
    let pattern = `${prefix}/${form}.js`
    let files = ['control.js', pattern]
    let tap = execFileSync(process.execPath, [
      '--test', '--test-reporter=tap', '--test-concurrency=1', ...files,
    ], { cwd: root, encoding: 'utf8' })
    let expected = [...tap.matchAll(/^# Subtest: (.+)$/gmu)]
      .map(match => match[1])
      .toSorted()
    if (!expected.includes('control.js')) throw new Error('Missing control')
    let selected = (await listNodeTestFiles(root, files, []))
      .map(file => path.relative(root, file))
      .toSorted()
    rows.push({
      pattern,
      matches: expected.length - 1,
      missed: expected.filter(file => !selected.includes(file)),
      added: selected.filter(file => !expected.includes(file)),
    })
  }
}
process.stdout.write(`${JSON.stringify({ node: process.version, rows }, null, 2)}\n`)
