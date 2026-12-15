export let ready = true

export function fail() {
  throw new Error('The schema has no fields.')
}
