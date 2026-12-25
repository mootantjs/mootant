export interface Session {
  items: string[]
  isOpen: boolean
}

export let openings: string[] = []

export function open(url: string): Session {
  if (!url.startsWith('memory:')) {
    throw new Error(`Cannot connect to ${url}`)
  }
  openings.push(url)
  return { isOpen: true, items: [] }
}

export function put(session: Session, item: string): number {
  if (session.isOpen) {
    session.items.push(item)
  }
  return session.items.length
}

export function close(session: Session): void {
  if (!session.isOpen) {
    throw new Error('The session is closed already')
  }
  session.isOpen = false
}
