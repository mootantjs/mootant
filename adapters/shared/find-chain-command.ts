import { ASSIGNMENT } from './assignment'

/**
 * Finds the first command that `read` takes in a chain: the simple commands of
 * a script, in the order the shell runs them. An `export` is no command of its
 * own: it hands each command after it its `NAME=value` words. Nor is a command
 * made only of `NAME=value` words: as the shell does, it hands each word on as
 * an `export` of its own when an `export` before it named the name, with or
 * without a value, or the environment of mootant or of the chain holds it, and
 * keeps any other to the shell.
 *
 * @param chain - Words of each simple command (`parseCommand`).
 * @param read - Reads one simple command from its words, the `NAME=value` words
 *   of each `export` before it and the commands before it, or gives null when
 *   it does not take the command.
 * @param inherited - `NAME=value` words of the environment that the shell of
 *   the chain gets, in groups as those of an `export`; none by default.
 * @returns What `read` gave for the first command it took, or null when it took
 *   none.
 */
export function findChainCommand<Command>(
  chain: readonly (readonly string[])[],
  read: (
    words: readonly string[],
    exported: readonly (readonly string[])[],
    before: readonly (readonly string[])[],
  ) => Command | null,
  inherited: readonly (readonly string[])[] = [],
): Command | null {
  let exported = [...inherited]
  let names = new Set(inherited.flat().map(getName))
  for (let [index, words] of chain.entries()) {
    if (words[0] === 'export') {
      exported.push(words.slice(1).filter(word => word.includes('=')))
      for (let word of words.slice(1)) {
        names.add(getName(word))
      }
    } else if (words.every(word => ASSIGNMENT.test(word))) {
      for (let word of words) {
        let name = getName(word)
        if (names.has(name) || Object.hasOwn(process.env, name)) {
          exported.push([word])
        }
      }
    } else {
      let resolved = read(words, exported, chain.slice(0, index))
      if (resolved !== null) {
        return resolved
      }
    }
  }
  return null
}

/**
 * Gives the name of the variable that a word sets or exports.
 *
 * @param word - Word such as `NAME=value` or `NAME`.
 * @returns The part before the `=`.
 */
function getName(word: string): string {
  return word.split('=', 1)[0]!
}
