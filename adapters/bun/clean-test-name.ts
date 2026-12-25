/* Cspell:words FFFE */

/**
 * Characters that XML does not have, so the report leaves them out of a name.
 */
const LOST_CHARACTERS = /[^\P{Cc}\t\n\r\u{7F}-\u{9F}]|[\u{FFFE}\u{FFFF}]/gu

/**
 * Makes the name of a test comparable with those of Bun's report, which has
 * neither the characters that XML does not know nor the suites without a
 * title.
 *
 * @param name - Full name of a test.
 * @returns The name as the report has it.
 */
export function cleanTestName(name: string): string {
  return name
    .toWellFormed()
    .replaceAll(LOST_CHARACTERS, '')
    .replace(/^(?: > )+/u, '')
    .replaceAll(/ > (?: > )+/gu, ' > ')
}
