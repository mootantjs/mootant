import type { IncomingMessage } from 'node:http'

/**
 * Most bytes of the body of a request.
 */
const BODY_LIMIT = 65_536

/**
 * Reads the body of a request as JSON, up to 64 KiB. A longer body is read to
 * its end without being kept, so that the refusal reaches the client.
 *
 * @param request - Request whose body to read.
 * @returns The value, or the status and the message of the refusal: 413 for a
 *   body over the limit, 400 for text that is not JSON.
 * @throws Error - When the client goes away before the body ends.
 */
export async function readJsonBody(
  request: IncomingMessage,
): Promise<{ message: string; status: number } | { value: unknown }> {
  let chunks: Buffer[] = []
  let size = 0
  for await (let chunk of request) {
    let data = chunk as Buffer
    size += data.length
    if (size <= BODY_LIMIT) {
      chunks.push(data)
    }
  }
  if (size > BODY_LIMIT) {
    return { message: 'The request is too large.', status: 413 }
  }
  try {
    return { value: JSON.parse(Buffer.concat(chunks).toString('utf8')) }
  } catch {
    return { message: 'The request is not JSON.', status: 400 }
  }
}
