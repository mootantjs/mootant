/**
 * Request of the page to the server of `mootant run --ui`.
 */
interface LiveRequest {
  /**
   * Route of the request.
   */
  path: '/stop' | '/run'

  /**
   * Secret of the session, from the page.
   */
  token: string

  /**
   * What the request asks for.
   */
  body: object
}

/**
 * Sends a request that starts or stops a run, with the token of the session and
 * a JSON body.
 *
 * @param window - Window of the page.
 * @param request - Route, token and body.
 * @returns Null when the server took the request, else why it did not: the
 *   message of the server, such as that a run goes, or that it could not be
 *   reached.
 */
export async function postLive(
  window: typeof globalThis,
  request: LiveRequest,
): Promise<string | null> {
  let response: Response
  try {
    response = await window.fetch(request.path, {
      headers: {
        'content-type': 'application/json',
        'x-mootant-token': request.token,
      },
      body: JSON.stringify(request.body),
      method: 'POST',
    })
  } catch {
    return 'mootant could not be reached: the command may have ended.'
  }
  if (response.ok) {
    return null
  }
  let message: unknown = null
  try {
    ;({ message } = JSON.parse(await response.text()) as {
      message?: unknown
    })
  } catch {
    /* The status says what happened. */
  }
  return typeof message === 'string' ? message : (
      `mootant refused the request (${response.status}).`
    )
}
