/**
 * Adds to a list of files, in place, every file one of them links to by a
 * reader, those it adds included, each file once.
 *
 * @param files - Absolute paths; extended here.
 * @param read - Lists the files a file links to.
 */
export function addLinkedFiles(
  files: string[],
  read: (file: string) => string[],
): void {
  for (let index = 0; index < files.length; index++) {
    let linkedFiles = read(files[index]!)
    for (let linked of linkedFiles) {
      if (!files.includes(linked)) {
        files.push(linked)
      }
    }
  }
}
