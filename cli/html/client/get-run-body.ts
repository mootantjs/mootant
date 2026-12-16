/**
 * What a button of the page of `mootant run --ui` asks the server to run: the
 * folder or the file of its row, the mutant of the panel, or, for Run of the
 * header, the command of the session.
 *
 * @param button - Button that starts a run.
 * @returns Body of the request.
 */
export function getRunBody(button: HTMLElement): {
  mutantIds?: string[]
  paths?: string[]
} {
  let { liveMutant, livePath } = button.dataset
  if (livePath !== undefined) {
    return { paths: [livePath] }
  }
  if (liveMutant !== undefined) {
    return { mutantIds: [liveMutant] }
  }
  return {}
}
