export function origin(): string {
  return new URL(import.meta.url).search
}

export function isLocal(): boolean {
  return process.env['STAGE'] === 'local'
}
