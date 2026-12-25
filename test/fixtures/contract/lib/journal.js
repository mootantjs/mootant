import { closeSync, openSync, readFileSync, unlinkSync } from 'node:fs'

let journal = new URL('../data/journal', import.meta.url)

// Reads a file as code that keeps a journal does, which makes a missing one,
// and takes away one that is empty.
export function readJournal() {
  let descriptor = openSync(journal, 'a+')
  let text = readFileSync(descriptor, 'utf8')
  closeSync(descriptor)
  if (text === '') {
    unlinkSync(journal)
  }
  return text
}
