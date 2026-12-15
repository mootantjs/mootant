import { stop } from '../lib/stop.js'

export function check(ok) {
  return ok || stop()
}
