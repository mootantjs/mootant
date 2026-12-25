/**
 * Finds for each job of a pool (`runInPool`) the next one with its key.
 *
 * @param jobs - Jobs in order, each with its key.
 * @returns Position of that job by the position of each job, `Infinity` for the
 *   last job of a key.
 */
export function findNextJobs(jobs: readonly { key: string }[]): number[] {
  let next = jobs.map(() => Infinity)
  let last = new Map<string, number>()
  for (let [index, { key }] of jobs.entries()) {
    let before = last.get(key)
    if (before !== undefined) {
      next[before] = index
    }
    last.set(key, index)
  }
  return next
}
