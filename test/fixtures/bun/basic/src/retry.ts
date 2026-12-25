export async function retry<T>(
  run: (attempt: number) => T,
  attempts: number,
): Promise<T> {
  let attempt = 1
  for (;;) {
    try {
      return run(attempt)
    } catch (error) {
      if (attempt >= attempts) {
        throw error
      }
    }
    attempt += 1
    await Promise.resolve()
  }
}
