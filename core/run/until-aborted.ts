/**
 * Waits for a task, but no longer than until the signal aborts. The task itself
 * goes on then, and an error of it is ignored.
 *
 * @param task - Task that runs.
 * @param signal - Signal that ends the wait.
 * @returns What the task gives.
 * @throws The reason of the signal once it aborted, or the error of the task.
 */
export async function untilAborted<Result>(
  task: Promise<Result>,
  signal: AbortSignal,
): Promise<Result> {
  let ended = new AbortController()
  let aborted = new Promise<never>((_resolve, reject) => {
    /**
     * Ends the wait.
     */
    function stop(): void {
      reject(signal.reason as Error)
    }
    signal.addEventListener('abort', stop, { signal: ended.signal })
    if (signal.aborted) {
      stop()
    }
  })
  try {
    return await Promise.race([aborted, task])
  } finally {
    ended.abort()
  }
}
