import { hash } from 'node:crypto'

/**
 * Texts that identify a mutant within a run.
 */
interface MutantIdentity {
  /**
   * Text written in place of `original`, with line breaks normalized to LF.
   */
  replacement: string

  /**
   * Number of earlier mutants of the file with the same scope, mutator,
   * original and replacement.
   */
  occurrence: number

  /**
   * Text the change replaces, with line breaks normalized to LF: the focus of
   * the mutant when it has one, else its whole range (see `assignMutantIds`).
   */
  original: string

  /**
   * Full id of the mutator.
   */
  mutator: string

  /**
   * Dotted names of the declarations around the mutant, empty at the top level.
   */
  scope: string

  /**
   * Display path of the file.
   */
  path: string
}

/**
 * Version tag hashed into every id. It changes only when an id that an earlier
 * version gave could name another mutant. Ids whose inputs change, such as
 * those of mutants with a focus or of removals narrowed to the removed element,
 * change by themselves.
 */
const IDENTITY_TAG = 'mootant:mutant-id:v1'

/**
 * Digits and lowercase letters without i, l, o and u, in value order.
 */
// spell-checker: disable-next-line
const BASE32_ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz'

/**
 * Builds the stable id of a mutant: the SHA-256 of the identity inputs encoded
 * as an array in JSON, of which the first 60 bits become 12 base32 characters.
 * The id contains no offsets, lines or columns, so edits elsewhere in the file
 * keep it.
 *
 * @param identity - Path, scope, mutator, texts and occurrence of the mutant.
 * @returns Id of 12 characters from the digits and the lowercase letters
 *   without i, l, o and u.
 */
export function createMutantId(identity: MutantIdentity): string {
  let { replacement, occurrence, original, mutator, scope, path } = identity
  let input = JSON.stringify([
    IDENTITY_TAG,
    path,
    scope,
    mutator,
    original,
    replacement,
    occurrence,
  ])
  return encodeBase32(hash('sha256', input, 'binary'), 12)
}

/**
 * Encodes the leading bits of a digest in base32, most significant bit first, 5
 * bits per character.
 *
 * @param digest - Digest with more bits than the characters need, as a string
 *   in Node's `binary` encoding: one character per byte, whose code from 0 to
 *   255 is the value of the byte.
 * @param length - Number of characters to produce.
 * @returns The first characters of the encoding.
 */
function encodeBase32(digest: string, length: number): string {
  let characters = ''
  for (let index = 0; index < length; index++) {
    let bit = index * 5
    let byteIndex = bit >>> 3
    let pair =
      digest.charCodeAt(byteIndex) * 256 + digest.charCodeAt(byteIndex + 1)
    let value = (pair >>> (11 - (bit % 8))) & 31
    characters += BASE32_ALPHABET[value]
  }
  return characters
}
