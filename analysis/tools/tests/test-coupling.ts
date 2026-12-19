import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import path from 'node:path'

import type * as Parser from 'oxc-parser'

/**
 * December update of the November mirror survey. Run inside the tested checkout
 * after installing its locked dependencies. Files come from git so neither
 * generated bundles nor test caches can influence the graph.
 */
let { parseSync } = createRequire(path.resolve('package.json'))(
  'oxc-parser',
) as typeof Parser
let files = execFileSync(
  'git',
  ['ls-files', 'adapters', 'core', 'cli', 'test'],
  {
    encoding: 'utf8',
  },
)
  .split('\n')
  .filter(
    file =>
      file.endsWith('.ts') &&
      !file.endsWith('.d.ts') &&
      !file.startsWith('test/fixtures/'),
  )
let sources = new Set(files.filter(file => !file.startsWith('test/')))
let config = readFileSync('vite.config.ts', 'utf8')
let entries = new Set(
  [
    ...config
      .split('entry: [')[1]!
      .split(']')[0]!
      .matchAll(/'([^']+\.ts)'/gu),
  ].map(match => match[1]!),
)
let importers = new Map(
  [...sources].map(file => [file, new Set<string>()] as const),
)
let imports = new Map<string, string[]>()
let lines = new Map<string, number>()
let mocks = new Map<string, string[]>()
let body = new Map<string, string>()
for (let file of files) {
  let text = readFileSync(file, 'utf8')
  body.set(file, text)
  lines.set(file, text.split('\n').length)
  let parsed = parseSync(file, text)
  if (parsed.errors.length > 0) {
    throw new Error(file)
  }
  let names = parsed.module.staticImports
    .filter(
      item => !item.entries.length || item.entries.some(entry => !entry.isType),
    )
    .map(item => item.moduleRequest.value)
  for (let statement of parsed.module.staticExports) {
    for (let entry of statement.entries) {
      if (!entry.isType && entry.moduleRequest) {
        names.push(entry.moduleRequest.value)
      }
    }
  }
  for (let { moduleRequest } of parsed.module.dynamicImports) {
    let value = text.slice(moduleRequest.start, moduleRequest.end)
    if (/^['"][^'"]+['"]$/u.test(value)) {
      names.push(value.slice(1, -1))
    }
  }
  let calls = [
    ...text.matchAll(
      /vi\.(?:mock|doMock)\(\s*(?:import\(\s*)?['"](\.[^'"]+)['"]/gu,
    ),
  ]
  let targets = new Set<string>()
  let mocked: string[] = []
  for (let spec of new Set([...names, ...calls.map(call => call[1]!)])) {
    if (!spec.startsWith('.')) {
      continue
    }
    let basename = path.join(path.dirname(file), spec.split('?')[0]!)
    let target = [
      basename,
      basename.replace(/\.js$/u, '.ts'),
      basename + '.ts',
      basename + '/index.ts',
    ].find(candidate => sources.has(candidate))
    if (target) {
      targets.add(target)
      if (sources.has(file)) {
        importers.get(target)!.add(file)
      }
      if (calls.some(call => call[1] === spec)) {
        mocked.push(target)
      }
    }
  }
  imports.set(file, [...targets])
  mocks.set(file, mocked)
}
let classes = new Map<string, string>()
for (let [file, others] of importers) {
  let directory = path.dirname(file) + '/'
  let outside = [...others].some(other => !other.startsWith(directory))
  let name = outside ? 'surface' : 'internal'
  if (others.size === 1) {
    name += '-single'
  }
  if (others.size === 0) {
    name = 'no-importer'
  }
  classes.set(file, entries.has(file) ? 'entry' : name)
}
let tests = files.filter(
  file => file.startsWith('test/') && file.endsWith('.test.ts'),
)
let rows = tests.map(file => {
  let mirror = file.slice(5).replace(/\.test\.ts$/u, '.ts')
  let subject =
    sources.has(mirror) ? mirror : mirror.replace(/\.[^/.]+\.ts$/u, '.ts')
  let targets = imports.get(file)!
  return {
    file,
    subject,
    group: classes.get(subject) ?? 'no-mirror',
    lines: lines.get(file)!,
    imports: targets,
    mocks: mocks.get(file)!,
    hitsMirror: targets.includes(subject),
    tables: [...body.get(file)!.matchAll(/\bit\.each\s*[(<`]/gu)].length,
  }
})
let classesSummary = []
for (let group of new Set([
  ...classes.values(),
  ...rows.map(row => row.group),
])) {
  let groupTests = rows.filter(row => row.group === group)
  classesSummary.push({
    group,
    sources: [...classes.values()].filter(value => value === group).length,
    tests: groupTests.length,
    lines: groupTests.reduce((sum, row) => sum + row.lines, 0),
    direct: groupTests.filter(row => row.hitsMirror).length,
    mocked: groupTests.filter(row => row.mocks.length).length,
  })
}
let changes = [
  'types/adapter/test-adapter',
  'types/adapter/adapter-session',
  'adapters/shared/create-spare-processes',
  'adapters/node-test/run-isolated',
  'adapters/mocha/run-isolated',
  'core/run/apply-isolated-result',
  'core/run-mutants',
  'cli/parse-arguments',
  'core/plugins/validate-plugin',
]
let affected = changes.map(name => ({
  name,
  tests: rows
    .filter(row => row.imports.includes(name + '.ts'))
    .map(row => row.file),
  pathReferences: files.filter(
    file =>
      file.startsWith('test/') && body.get(file)!.includes('/' + name + "'"),
  ),
  mocks: rows
    .filter(row => row.mocks.includes(name + '.ts'))
    .map(row => row.file),
}))
let table = rows.filter(row => row.tables > 0)
let summary = {
  classesSummary,
  tests: rows.length,
  direct: rows.filter(row => row.hitsMirror).length,
  justMirror: rows.filter(row => row.hitsMirror && row.imports.length === 1)
    .length,
  mockedFiles: rows.filter(row => row.mocks.length).length,
  tables: table.reduce((sum, row) => sum + row.tables, 0),
  filesWithTables: table.length,
  runBatch: files.filter(
    file => file.startsWith('test/') && /\brunBatch\b/u.test(body.get(file)!),
  ),
  affected,
  byFolder: [
    'adapters/jest',
    'adapters/mocha',
    'adapters/shared',
    'adapters/node-test',
    'adapters/vitest',
    'core',
    'cli',
  ].map(folder => {
    let subset = rows.filter(row => row.file.startsWith('test/' + folder + '/'))
    return {
      folder,
      files: subset.length,
      lines: subset.reduce((sum, row) => sum + row.lines, 0),
      withMocks: subset.filter(row => row.mocks.length > 0).length,
    }
  }),
  topFiles: rows
    .toSorted((left, right) => right.lines - left.lines)
    .slice(0, 10)
    .map(({ file, lines: size }) => ({ file, lines: size })),
  indirectMirrors: rows.filter(row => !row.hitsMirror).map(row => row.file),
  noImporter: [...classes]
    .filter(([, group]) => group === 'no-importer')
    .map(([name]) => name),
}
console.log(JSON.stringify(summary, null, 2))
