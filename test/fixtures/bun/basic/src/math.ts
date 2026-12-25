export function add(left: number, right: number): number {
  return left + right
}

export function clamp(value: number, limit: number): number {
  if (value > limit) {
    return limit
  }
  return value < 0 ? 0 : value
}

export function unused(value: number): number {
  return value * 2
}
