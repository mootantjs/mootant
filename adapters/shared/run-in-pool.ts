import { findNextJobs } from './find-next-jobs'

/**
 * Runs jobs with at most `limit` at once, never two with the same key at once,
 * such as two units of one test file: each time a slot is free, the first
 * waiting jobs whose keys are free start, in the order given, so other keys
 * keep the pool busy while one key waits. After a job fails no other job
 * starts.
 *
 * Each job is looked at once: those before `next` that still wait have a busy
 * key, and the end of a job starts the next one with its key.
 *
 * @param jobs - Jobs in order, each with its key.
 * @param limit - Most jobs at once, at least 1.
 * @returns Results in the order of the jobs.
 * @throws {Error} The first error of a job, once the running jobs ended.
 */
export function runInPool<Result>(
  jobs: readonly { run(): Promise<Result>; key: string }[],
  limit: number,
): Promise<Result[]> {
  let results: Result[] = Array.from({ length: jobs.length })
  let following = findNextJobs(jobs)
  let busy = new Set<string>()
  let errors: Error[] = []
  let running = 0
  let next = 0
  return new Promise((resolve, reject) => {
    /**
     * Starts the jobs from `next` on that may start, or settles once none runs.
     */
    function start(): void {
      while (running < limit && next < jobs.length && errors.length === 0) {
        let index = next
        let { key } = jobs[index]!
        next += 1
        if (!busy.has(key)) {
          busy.add(key)
          running += 1
          void run(index)
        }
      }
      if (running > 0) {
        return
      }
      if (errors.length > 0) {
        reject(errors[0]!)
      } else {
        resolve(results)
      }
    }
    /**
     * Runs one job, then starts what may start next.
     *
     * @param index - Position of the job.
     * @returns Resolves when the job ended.
     */
    async function run(index: number): Promise<void> {
      let job = jobs[index]!
      try {
        results[index] = await job.run()
      } catch (error) {
        errors.push(error as Error)
      }
      let after = following[index]!
      if (after < next && errors.length === 0) {
        void run(after)
        return
      }
      busy.delete(job.key)
      running -= 1
      start()
    }
    start()
  })
}
