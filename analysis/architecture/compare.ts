import { readFileSync, writeFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import path from 'node:path'

/** One local or external dependency as reported by dependency-cruiser. */
interface Dependency {
  dependencyTypes: string[]
  couldNotResolve: boolean
  resolved: string
  dynamic: boolean
  module: string
}

/** Source and direct imports as reported by dependency-cruiser. */
interface Module {
  dependencies: Dependency[]
  source: string
}

let directory = process.argv[2]!
let report: Record<string, object> = {}
let candidates = readFileSync(
  path.join(directory, 'november-grouping-map.tsv'),
  'utf8',
).trim().split('\n').slice(1).map(row => row.split('\t')[0]!)
for (let [revision, text] of [
  ['november', gunzipSync(readFileSync(
    path.join(directory, 'november-depcruise.json.gz'),
  )).toString()],
  ['december', readFileSync(path.join(directory, 'depcruise.json'), 'utf8')],
] as const) {
  let modules: Module[] = JSON.parse(text).modules
  let local = new Map(modules
    .filter(item => /^(adapters|cli|core|types)\//u.test(item.source))
    .map(item => [item.source, item.dependencies]))
  let inputs = new Map<string, Set<string>>()
  let assets: string[] = []
  let unresolved: string[] = []
  let typesBack: string[] = []
  let boundaries: string[] = []
  let adapterImports: string[] = []
  let runnerSizes: Record<string, number> = {}
  let dynamic: string[] = []
  for (let [file, dependencies] of local) {
    if (!file.endsWith('.ts')) {
      assets.push(file)
    }
    let [area, runner] = file.split('/')
    if (area === 'adapters' && !file.endsWith('.d.ts')) {
      runnerSizes[runner!] = (runnerSizes[runner!] ?? 0) + 1
    }
    for (let dependency of dependencies) {
      let target = dependency.resolved
      if (dependency.couldNotResolve) {
        unresolved.push(`${file} → ${dependency.module}`)
      }
      if (!local.has(target)) {
        continue
      }
      if (!inputs.has(target)) {
        inputs.set(target, new Set())
      }
      inputs.get(target)!.add(file)
      let [destination, other] = target.split('/')
      let type = dependency.dependencyTypes.includes('type-only')
      let edge = `${file} → ${target} (${type ? 'type' : 'value'})`
      if (dependency.dynamic) {
        dynamic.push(edge)
      }
      if (area === 'types' && destination !== 'types') {
        typesBack.push(edge)
      }
      if (area === 'adapters' && destination === 'core' && !type) {
        adapterImports.push(edge)
      }
      if (
        (area === 'core' && ['cli', 'adapters'].includes(destination!)) ||
        (area === 'adapters' && destination === 'cli') ||
        (area === 'adapters' && destination === 'adapters' &&
          other !== runner && other !== 'shared')
      ) {
        boundaries.push(edge)
      }
    }
  }
  let reach: Record<string, number> = {}
  for (let entry of ['cli/index.ts', 'cli/run-list.ts', 'cli/run-mutation.ts']) {
    let pending = [entry]
    let visited = new Set<string>()
    while (pending.length > 0) {
      let source = pending.pop()!
      if (visited.has(source)) {
        continue
      }
      visited.add(source)
      for (let dependency of local.get(source)!) {
        if (
          !dependency.dynamic &&
          !dependency.dependencyTypes.includes('type-only') &&
          local.has(dependency.resolved)
        ) {
          pending.push(dependency.resolved)
        }
      }
    }
    reach[entry] = visited.size
  }
  let absent = candidates.filter(file => !local.has(file))
  report[revision] = {
    typescriptWithOneImporter: [...inputs].filter(([file, sources]) =>
      file.endsWith('.ts') && !file.endsWith('.d.ts') && sources.size === 1,
    ).length,
    assets,
    runnerSizes,
    dynamic,
    staticValueReachIncludingEntry: reach,
    boundaries,
    typesBack,
    unresolved,
    adapterImports,
    absentGroupedPaths: absent,
    stillSeparateInShared: absent.filter(file =>
      local.has(file.replace('adapters/node-test/', 'adapters/shared/')),
    ),
  }
}
writeFileSync(
  path.join(directory, 'comparison.json'),
  JSON.stringify(report, null, 2) + '\n',
)
