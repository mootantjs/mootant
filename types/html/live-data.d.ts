/**
 * What the page of `mootant run --ui` reads besides the report.
 */
export interface LiveData {
  /**
   * Command line of the session, which Run in the header runs again.
   */
  command: string

  /**
   * Number of the report the page holds: 0 for the files listed before the
   * first run that ends with a result, one more after each. The page loads
   * again when the server has another one.
   */
  report: number

  /**
   * Secret the server made when it started; the page sends it with every
   * request that starts or stops a run.
   */
  token: string
}
