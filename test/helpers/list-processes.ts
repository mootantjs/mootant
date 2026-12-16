import { spawnSync } from 'node:child_process'

/**
 * Spaces between two columns of a row of `ps`.
 */
const COLUMN_GAP = /\s+/u

/**
 * Lists every process of the system with its parent and state, through `ps`,
 * which macOS and Linux both have; the `ps` itself is left out, so that each
 * call does not add a process of its own.
 *
 * @returns Id, parent id and state of each process.
 */
export function listProcesses(): { stat: string; ppid: number; pid: number }[] {
  let { stdout, error, pid } = spawnSync(
    'ps',
    ['-A', '-o', 'pid=,ppid=,stat='],
    { encoding: 'utf8' },
  )
  if (error) {
    throw error
  }
  return stdout
    .trim()
    .split('\n')
    .map(line => {
      let [id, ppid, stat] = line.trim().split(COLUMN_GAP, 3)
      return { ppid: Number(ppid), pid: Number(id), stat: stat! }
    })
    .filter(row => row.pid !== pid)
}
