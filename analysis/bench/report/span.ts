/** Format the median and full range, retaining ties. */
export function span(input: number[], digits = 2): string {
  let values = input.filter(Number.isFinite).toSorted((left, right) => left - right)
  if (!values.length) {
    return '—'
  }
  let left = values[Math.floor((values.length - 1) / 2)]!
  let right = values[Math.floor(values.length / 2)]!
  let low = values.at(0)!.toFixed(digits)
  let high = values.at(-1)!.toFixed(digits)
  let mid = ((left + right) / 2).toFixed(digits)
  return low === high ? mid : mid + ' [' + low + '–' + high + ']'
}
