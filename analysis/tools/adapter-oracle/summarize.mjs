import { readFileSync, readdirSync, existsSync } from 'node:fs'
import path from 'node:path'

/**
 * Normalizes the reports of one disposable project without durations or paths
 * outside the fixture. An absent mutant is distinct from a passing test.
 *
 * @param {string} directory - Directory printed by the lab.
 * @returns {object} Results and evidence by mutant id.
 */
function summarize(directory) {
  let entries = readFileSync(path.join(directory, 'oracle.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map(line => JSON.parse(line))
  let reports = readdirSync(directory).filter(
    name => name !== 'list.json' && name.endsWith('.json'),
  )
  let project = path.join(directory, 'project/package.json')
  let command = JSON.parse(readFileSync(project, 'utf8')).scripts.test
  let plain = path.join(directory, 'plain.txt')
  let marker = path.join(directory, 'project/runs')
  let outages = process.env.OUTAGES === '1' && existsSync(marker)
  let testNames = existsSync(plain) ?
    readFileSync(plain, 'utf8').match(/(?<=^✔ )[^\n(]+/gmu)?.map(word => word.trim())
  : undefined
  return {
    command,
    testNames,
    loads: outages ? Number(readFileSync(marker, 'utf8')) : undefined,
    reference: entries.map(({ id, file, original, replacement, oracle, code }) => ({
      id, file, original, replacement, oracle, code,
    })),
    reports: Object.fromEntries(reports.map(name => {
      let text = readFileSync(path.join(directory, name), 'utf8')
      if (text.trim() === '') {
        let key = name.slice(0, -5)
        let file = path.join(directory, `${key}.stderr`)
        let error = readFileSync(file, 'utf8').split('\n')
          .findLast(line => line.startsWith('Error: '))
        if (!error) throw new Error(`Incomplete report in ${directory}`)
        return [key, { error }]
      }
      let report = JSON.parse(text)
      let { score, totalTests, totalCached, totalBatch } = report.summary
      return [name.slice(0, -5), {
        score,
        totalTests,
        totalCached,
        totalBatch,
        runs: outages ? report.summary.runs : undefined,
        totalStatic: outages ? report.summary.totalStatic : undefined,
        messages: outages ?
          report.mutants.map(({ message }) =>
            message?.replaceAll(path.resolve(directory, 'project') + '/', '') ?? null,
          )
        : undefined,
        diagnostics: report.diagnostics.map(entry => entry.code),
        verdicts: Object.fromEntries(report.mutants.map(mutant => [
          mutant.id,
          [mutant.status, mutant.cause, mutant.killedIn, mutant.path],
        ])),
      }]
    })),
  }
}

let summary = Object.fromEntries(process.argv.slice(2).map(directory => [
  path.basename(directory).replace(/-\w{6}$/u, ''),
  summarize(directory),
]))
process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`)
