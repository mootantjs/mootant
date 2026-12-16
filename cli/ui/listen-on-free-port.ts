import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'

/**
 * Starts a server on a port the system picks, on the loopback address
 * `127.0.0.1` only, so that no other machine can reach it.
 *
 * @param server - Server to start.
 * @returns Port of the server.
 * @throws Error - When the server cannot listen, such as on a system without a
 *   loopback address.
 */
export async function listenOnFreePort(server: Server): Promise<number> {
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject)
      resolve()
    })
  })
  return (server.address() as AddressInfo).port
}
