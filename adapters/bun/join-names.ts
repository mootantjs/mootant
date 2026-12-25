/**
 * Most names a sentence holds.
 */
const LIMIT = 5

/**
 * Joins names for a sentence, such as `a, b and c`: the first five, then how
 * many more there are.
 *
 * @param names - Names in the order to give them; at least one.
 * @returns Text for the middle of a sentence.
 */
export function joinNames(names: readonly string[]): string {
  let parts = names.slice(0, LIMIT)
  if (names.length > LIMIT) {
    parts.push(`${names.length - LIMIT} more`)
  }
  let last = parts.pop()!
  return parts.length === 0 ? last : `${parts.join(', ')} and ${last}`
}
