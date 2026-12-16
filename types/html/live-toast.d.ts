/**
 * Notification of the page of `mootant run --ui` about what just happened.
 */
export interface LiveToast {
  /**
   * What happened: a run ended with its report, Stop ended it, or a run or a
   * request failed.
   */
  kind: 'stopped' | 'error' | 'done'

  /**
   * Why, as the server tells it, or null.
   */
  text: string | null

  /**
   * What happened, with the command line of the run.
   */
  title: string
}
