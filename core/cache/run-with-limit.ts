/**
 * Runs a task for each item, at most `limit` at once: the next item, in the
 * order given, starts as soon as a running task ends. Tasks handle their own
 * errors.
 *
 * @param items - Items in order.
 * @param limit - Most tasks that run at once.
 * @param task - Task for one item.
 * @returns Resolves when every task is done.
 */
export async function runWithLimit<Item>(
  items: readonly Item[],
  limit: number,
  task: (item: Item) => Promise<void>,
): Promise<void> {
  let waiting = items.values()
  /**
   * Runs waiting items one after another until none waits.
   */
  async function runWaiting(): Promise<void> {
    for (let item of waiting) {
      // eslint-disable-next-line no-await-in-loop -- The next item has to wait, and a recursive call would keep a promise per item.
      await task(item)
    }
  }
  await Promise.all(Array.from({ length: limit }, () => runWaiting()))
}
