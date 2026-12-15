export function pickDelay(fast, short, long) {
  return fast ? short : long
}
