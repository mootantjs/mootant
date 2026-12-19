import { readFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import path from 'node:path'

let root = path.resolve(process.argv[2]!)
let trials = readdirSync(root).filter(name => name.endsWith('.partial'))
let references = new Map<string, string>()
let contracts = new Map<string, string>()
if (!trials.length) throw new Error('No timing data')
for (let trial of trials.toSorted()) {
  let name = trial.slice(0, -'.partial'.length)
  let prefix = path.join(root, name)
  let timing = JSON.parse(readFileSync(prefix + '.partial', 'utf8'))
  let { mutants, summary, runner, diagnostics } = JSON.parse(
    readFileSync(prefix + '.json', 'utf8'),
  )
  let strict = JSON.parse(readFileSync(prefix + '.strict', 'utf8'))
  let tests = summary.totalTests
  let lines = readFileSync(prefix + '.err', 'utf8').split('\n')
  let rounds = lines
    .filter(line => line.startsWith('PLAN '))
    .map(line => JSON.parse(line.slice(5)) as unknown[][])
  let plan = JSON.stringify(rounds).replaceAll(path.join(root, 'fast-json-stringify') + '/', '')
  let key = name.replace(/-\d+-(?:baseline|variant)$/u, '')
  if (!references.has(key)) references.set(key, plan)
  let contract = JSON.stringify([runner, tests, summary.runs, summary.score, diagnostics])
  if (!contracts.has(key)) contracts.set(key, contract)
  let verdicts = mutants.map((mutant: Record<string, unknown>) =>
    [mutant.id, mutant.status, mutant.killedIn, mutant.killedBy, mutant.cause],
  )
  console.log(JSON.stringify({
    name,
    start: timing.start,
    end: timing.end,
    wall: timing.ms,
    exit: timing.exit,
    duration: summary.duration,
    runner,
    tests,
    runs: summary.runs,
    score: summary.score,
    diagnostics: diagnostics.length,
    status: strict.summary.proto.statuses,
    identicalContext: contracts.get(key) === contract,
    strictDifferences: strict.summary.differences,
    verdicts,
    ...(rounds.length && {
      requestCount: rounds.map(units => units.length),
      requestDigest: createHash('sha256').update(plan).digest('hex'),
      identicalRequests: references.get(key) === plan,
    }),
  }))
  if (contracts.get(key) !== contract || timing.exit !== 0 || !strict.summary.equivalent || !mutants.length ||
      references.get(key) !== plan || (key === 'fast-json-stringify' &&
      (rounds.length === 0 || mutants.length !== 16))) process.exitCode = 1
}
