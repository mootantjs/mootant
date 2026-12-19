import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { strict as assert } from 'node:assert'
import { join } from 'node:path'

interface Row {
  file: string
  start: number
  end: number
  original: string
  replacement: string
  mutator: string
  id: string
  status: string
  cause: string | null
  killedIn: string | null
  killedBy?: { file: string; name: string; line: number } | null
}

/** Disambiguate null and missing killedBy, even when the status is unchanged. */
function projectResult(row: Row) {
  let change = [row.file, row.start, row.end, row.original, row.replacement, row.mutator]
  let reason = [row.status, row.cause, row.killedIn, Object.hasOwn(row, 'killedBy'),
    row.killedBy?.file, row.killedBy?.name, row.killedBy?.line]
  return { id: row.id, change, reason }
}

let [, , root, cells] = process.argv
let sources = JSON.parse(readFileSync(cells!, 'utf8'))
let names = new Set(sources.map((entry: { stem: string }) => entry.stem))
let results = []
for (let { project, point, stem } of sources) {
  if (!point.startsWith('m-')) {
    continue
  }
  let control = point === 'm-since'
    ? stem.replace('.m-since.', '.m-edit-inc.')
    : project + '.m-cold.1'
  if (point === 'm-edit-inc') {
    control = project + '.m-edit-inc.1'
  }
  if (!names.has(control)) {
    continue
  }
  let subset = ['m-one', 'm-since'].includes(point)
  let run = JSON.parse(readFileSync(join(root!, stem + '.json'), 'utf8'))
  let reference = JSON.parse(readFileSync(join(root!, control + '.json'), 'utf8'))
  let before = new Map<string, ReturnType<typeof projectResult>>()
  let cached = new Set<string>()
  for (let row of reference.mutants) {
    if (row.cached) cached.add(row.id)
    assert.ok(!before.has(row.id))
    before.set(row.id, projectResult(row))
  }
  let candidates = (run.mutants as Row[]).map(projectResult)
  let seen = new Set<string>()
  let changed = []
  for (let item of candidates) {
    assert.ok(!seen.has(item.id))
    seen.add(item.id)
    let prior = before.get(item.id)
    if (JSON.stringify(prior) !== JSON.stringify(item)) {
      changed.push([prior ?? null, item])
    }
  }
  if (!subset) {
    for (let [id, item] of before) {
      if (!seen.has(id)) changed.push([item, null])
    }
  }
  candidates.sort((a, b) => a.id.localeCompare(b.id, 'en'))
  let fingerprint = createHash('sha256').update(JSON.stringify(candidates)).digest('hex')
  let cachedInControl = subset ? [...seen].filter(id => cached.has(id)) : undefined
  results.push({ stem, control, subset, total: seen.size, cachedInControl, fingerprint, changed })
}
console.log(JSON.stringify(results, null, 2))
