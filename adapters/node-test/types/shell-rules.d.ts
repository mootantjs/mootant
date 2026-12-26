/**
 * How the shell that runs the scripts reads the words of a command.
 */
export interface ShellRules {
  /**
   * What a glob without quotes becomes: the names it matches, with `**` as `*`
   * (`posix`), or with `**` at any depth and lists in braces as a part of the
   * glob (`deep`); or itself, as cmd.exe leaves globs to the command (`none`);
   * null for a shell that mootant does not know.
   */
  globs: 'posix' | 'deep' | 'none' | null

  /**
   * Whether a list in braces, such as `{a,b}`, gives a word for each member
   * before any glob is read, or null when mootant does not know.
   */
  braces: boolean | null
}
