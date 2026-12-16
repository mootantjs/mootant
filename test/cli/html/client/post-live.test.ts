// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'

import { postLive } from '../../../../cli/html/client/post-live'

/**
 * Makes `fetch` of the page answer with a response.
 *
 * @param response - What the server answers.
 * @returns The stub of `fetch`.
 */
function answer(response: Response): typeof fetch {
  let stub = vi.fn<typeof fetch>().mockResolvedValue(response)
  vi.stubGlobal('fetch', stub)
  return stub
}

describe('postLive', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('sends the body as JSON with the token to the route and takes an accepted request', async () => {
    let fetch = answer(new Response(null, { status: 202 }))

    await expect(
      postLive(globalThis, {
        body: { paths: ['src/cart.ts'] },
        token: 'secret',
        path: '/run',
      }),
    ).resolves.toBeNull()
    expect(fetch).toHaveBeenCalledExactlyOnceWith('/run', {
      headers: {
        'content-type': 'application/json',
        'x-mootant-token': 'secret',
      },
      body: '{"paths":["src/cart.ts"]}',
      method: 'POST',
    })
  })

  it('tells the message of a server that refused the request', async () => {
    let fetch = answer(
      new Response('{"message":"A run goes already."}', { status: 409 }),
    )

    await expect(
      postLive(globalThis, { token: 'secret', path: '/stop', body: {} }),
    ).resolves.toBe('A run goes already.')
    expect(fetch).toHaveBeenCalledExactlyOnceWith('/stop', {
      headers: {
        'content-type': 'application/json',
        'x-mootant-token': 'secret',
      },
      method: 'POST',
      body: '{}',
    })
  })

  it.each([
    { body: 'Not found', name: 'text' },
    { name: 'empty', body: '' },
    { name: 'a number message', body: '{"message":404}' },
    { name: 'no message', body: '{}' },
    { name: 'null', body: 'null' },
  ])(
    'names the status of a refusal whose body has $name instead of a message',
    async ({ body }) => {
      answer(new Response(body, { status: 404 }))

      await expect(
        postLive(globalThis, { token: 'secret', path: '/run', body: {} }),
      ).resolves.toBe('mootant refused the request (404).')
    },
  )

  it('names the status of a refusal whose body cannot be read', async () => {
    answer({
      text: vi
        .fn<() => Promise<string>>()
        .mockRejectedValue(new Error('reset')),
      status: 500,
      ok: false,
    } as never)

    await expect(
      postLive(globalThis, { token: 'secret', path: '/run', body: {} }),
    ).resolves.toBe('mootant refused the request (500).')
  })

  it('tells that mootant could not be reached when the request fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockRejectedValue(new TypeError('Failed to fetch')),
    )

    await expect(
      postLive(globalThis, { token: 'secret', path: '/stop', body: {} }),
    ).resolves.toBe('mootant could not be reached: the command may have ended.')
  })
})
