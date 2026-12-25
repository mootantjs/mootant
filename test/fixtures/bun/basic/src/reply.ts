export function reply(message: string, callback: (text: string) => void): void {
  if (message.length > 0) {
    setTimeout(() => {
      callback(message.toUpperCase())
    }, 1)
  }
}
