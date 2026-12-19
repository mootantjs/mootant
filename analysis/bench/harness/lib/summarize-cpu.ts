import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import path from 'node:path'

import type { Profiler } from 'node:inspector'

import { classifyFrame } from './classify-frame.ts'

/**
 * Summarizes V8 samples of a role or selected portions of a worker. Weight a
 * sample by the interval to the next one, as in the original classifier. Also
 * keep counts and shares by the preceding interval to expose the effects of
 * irregular sampling and timer jitter.
 *
 * @param files - CPU profiles of isolates in one role.
 * @param project - Prepared project name.
 * @returns Counts, inclusive markers, top frames and coverage of the sample.
 */
function summarize(files: string[], project: string) {
  let self: Record<string, number> = {}
  let stack = { compile: 0, transform: 0, testFile: 0, callback: 0 }
  let locations = { result: 0, quickSort: 0, resultQuickSort: 0 }
  let prefix = { profiles: 0, before: 0, coveredActive: 0 }
  let following = new Map<string, number>()
  let preceding = new Map<string, number>()
  let timedMethods = new Map<string, number>()
  let gaps = { negative: 0, short: 0, long: 0, quickSortShort: 0 }
  let top = new Map<string, number>()
  let active = 0
  let idle = 0
  let observedTotal = 0
  let beforeTotal = 0
  let processes = new Set<string>()
  for (let file of files) {
    processes.add(path.basename(file).split('.')[3]!)
    let profile: Profiler.Profile = JSON.parse(readFileSync(file, 'utf8'))
    let { nodes, samples, timeDeltas } = profile
    assert.ok(samples && timeDeltas && samples.length === timeDeltas.length)
    let byId = new Map(nodes.map(node => [node.id, node]))
    let frames = new Map<
      number,
      {
        location: boolean
        quickSort: boolean
        key: string
        self: string
        stack: Record<keyof typeof stack, boolean>
      }
    >()
    let pending = [
      {
        id: nodes[0]!.id,
        location: false,
        runner: false,
        transform: false,
        compile: false,
        testFile: false,
        callback: false,
      },
    ]
    while (pending.length) {
      let current = pending.pop()!
      let node = byId.get(current.id)!
      let frame = classifyFrame(node.callFrame, project)
      let markers = {
        testFile: current.testFile || frame.source,
        transform: current.transform || frame.transform,
        compile: current.compile || frame.compile,
        callback: current.callback || (current.runner && frame.source),
      }
      let location = current.location || frame.location
      frames.set(current.id, {
        location,
        quickSort: frame.quickSort,
        key: JSON.stringify(frame.label),
        self: frame.self,
        stack: markers,
      })
      for (let id of node.children ?? []) {
        pending.push({
          ...markers,
          id,
          location,
          runner: current.runner || frame.runner,
        })
      }
    }
    let previous = active
    let observed = false
    let inProfile = 0
    let before = 0
    for (let [index, id] of samples.entries()) {
      let frame = frames.get(id)!
      if (frame.self === 'idle') {
        idle++
        continue
      }
      if (!observed && frame.stack.testFile) {
        prefix.profiles++
        prefix.before += active - previous
        observed = true
      }
      active++
      if (frame.location) {
        locations.result++
      }
      if (frame.quickSort) {
        locations.quickSort++
        if (frame.location) {
          locations.resultQuickSort++
        }
      }
      let raw = timeDeltas[index + 1] ?? 0
      let delta = Math.max(0, raw)
      let prior = index === 0 ? 0 : Math.max(0, timeDeltas[index]!)
      if (raw < 0) {
        gaps.negative++
      }
      if (raw >= 0 && delta < 100 && index + 1 < samples.length) {
        gaps.short++
        if (frame.quickSort) {
          gaps.quickSortShort++
        }
      }
      if (delta > 10000) {
        gaps.long++
      }
      if (!observed) {
        before += delta
      }
      inProfile += delta
      timedMethods.set(frame.key, (timedMethods.get(frame.key) ?? 0) + delta)
      top.set(frame.key, (top.get(frame.key) ?? 0) + 1)
      self[frame.self] = (self[frame.self] ?? 0) + 1
      let names = ['active', 'self.' + frame.self]
      if (frame.location) {
        names.push('stack.makeSingleTestResult')
      }
      if (frame.location && frame.quickSort) {
        names.push('resultQuickSort')
      }
      if (frame.quickSort) {
        names.push('quickSort')
      }
      for (let key of [
        'compile',
        'transform',
        'testFile',
        'callback',
      ] as const) {
        if (frame.stack[key]) {
          stack[key]++
          names.push('stack.' + key)
        }
      }
      for (let name of names) {
        following.set(name, (following.get(name) ?? 0) + delta)
        preceding.set(name, (preceding.get(name) ?? 0) + prior)
      }
    }
    if (observed) {
      prefix.coveredActive += active - previous
      observedTotal += inProfile
      beforeTotal += before
    }
  }
  assert.ok(active > 0)
  assert.equal(
    Object.values(self).reduce((sum, value) => sum + value, 0),
    active,
  )
  return {
    processes: processes.size,
    profiles: files.length,
    active,
    idle,
    self,
    stack,
    prefix,
    locations,
    gaps,
    beforeFirstTestFramePercent:
      observedTotal > 0 ?
        Number(((100 * beforeTotal) / observedTotal).toFixed(2))
      : null,
    percent: Object.fromEntries(
      [...following.keys()]
        .filter(key => key !== 'active')
        .sort()
        .map(key => [
          key,
          [following, preceding].map(table => {
            let total = table.get('active') ?? 0
            return total > 0 ?
                Number(((100 * table.get(key)!) / total).toFixed(2))
              : null
          }),
        ]),
    ),
    topSelf: [...timedMethods]
      .toSorted(([a, x], [b, y]) => y - x || a.localeCompare(b))
      .slice(0, 12)
      .map(([key, weight]) => {
        let [method, file, line] = JSON.parse(key)
        return {
          percent: Number(
            ((100 * weight) / following.get('active')!).toFixed(2),
          ),
          count: top.get(key),
          method,
          file,
          line,
        }
      }),
  }
}

let [, , destination, ...projects] = process.argv
assert.ok(destination, 'Pass the output directory and optional project names.')
if (projects.length === 0) {
  projects.push('ms', 'sprintf', 'path-to-regexp', 'fast-json-stringify')
}
mkdirSync(destination, { recursive: true })
for (let project of projects) {
  let base = path.join('profiles', project)
  let report = JSON.parse(readFileSync(path.join(base, 'run.json'), 'utf8'))
  let listing = JSON.parse(
    readFileSync(path.join('runs', project + '.list.json'), 'utf8'),
  )
  let expected = listing.mutants
    .filter((mutant: { status: string }) => mutant.status === 'Pending')
    .slice(0, 3)
    .map((mutant: { id: string }) => mutant.id)
  let verdicts = Object.fromEntries(
    report.mutants.map((mutant: { id: string; status: string }) => [
      mutant.id,
      mutant.status,
    ]),
  )
  assert.deepEqual(Object.keys(verdicts).sort(), expected.sort())
  let cli = readdirSync(path.join(base, 'main')).filter(name =>
    name.endsWith('.cpuprofile'),
  )
  assert.equal(cli.length, 1)
  let pid = cli[0]!.split('.')[3]
  assert.equal(cli[0]!.split('.')[4], '0')
  let roles: Record<string, string[]> = {
    main: [path.join(base, 'main', cli[0]!)],
  }
  for (let name of readdirSync(path.join(base, 'workers')).sort()) {
    if (!name.endsWith('.cpuprofile')) {
      continue
    }
    let [, , , processId, threadId] = name.split('.')
    let role =
      processId === pid ? 'mainThreads'
      : threadId === '0' ? 'child'
      : 'childThreads'
    roles[role] ??= []
    roles[role].push(path.join(base, 'workers', name))
  }
  let probe = process.env['JEST_CPU_PROBE']
  let supplement
  if (project === 'ms' && probe) {
    let phase: Record<string, string[]> = { activeUnit: [], controlsAndDry: [] }
    let slices = readdirSync(probe)
      .filter(name => name.endsWith('.cpuprofile'))
      .sort()
      .map(name => path.join(probe, name))
    let counts = new Map<string, number>()
    for (let slice of slices) {
      let { mutant } = JSON.parse(readFileSync(slice, 'utf8'))
      if (mutant === null) {
        phase.controlsAndDry!.push(slice)
      } else {
        assert.ok(expected.includes(mutant))
        counts.set(mutant, (counts.get(mutant) ?? 0) + 1)
        phase.activeUnit!.push(slice)
      }
    }
    assert.deepEqual([...counts.keys()].sort(), expected.sort())
    supplement = {
      measuredUnitsById: Object.fromEntries(counts),
      first: summarize(
        slices.filter(file => file.endsWith('.0.1.cpuprofile')),
        project,
      ),
      reused: summarize(
        slices.filter(file => !file.endsWith('.0.1.cpuprofile')),
        project,
      ),
      all: summarize(slices, project),
      activeUnit: summarize(phase.activeUnit!, project),
      controlsAndDry: summarize(phase.controlsAndDry!, project),
    }
  }
  let result = {
    project,
    runner: report.runner,
    version: report.runnerVersion,
    runs: report.summary.runs,
    tests: report.summary.totalTests,
    diagnostics: report.diagnostics.map((item: { code: string }) => item.code),
    verdicts,
    supplement,
    groups: Object.fromEntries(
      Object.entries(roles).map(([role, files]) => [
        role,
        summarize(files, project),
      ]),
    ),
  }
  writeFileSync(
    path.join(destination, project + '.json'),
    JSON.stringify(result, null, 2) + '\n',
  )
}
