import { readFileSync, unlinkSync, writeFileSync } from 'node:fs'

let settings = new URL('../data/settings', import.meta.url)

// Gives the settings as code with default ones does: it makes a missing file
// and takes it away again, and reads one only when it is there.
export function readSettings() {
  try {
    writeFileSync(settings, 'light', { flag: 'wx' })
    unlinkSync(settings)
    return 'light'
  } catch (error) {
    if (error.code !== 'EEXIST') {
      throw error
    }
    return readFileSync(settings, 'utf8')
  }
}
