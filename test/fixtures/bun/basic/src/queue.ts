let running = 0

export async function work(delay: number): Promise<number> {
  running += 1
  await Bun.sleep(delay)
  let most = running
  running -= 1
  return most
}

export function isIdle(): boolean {
  return running === 0
}
