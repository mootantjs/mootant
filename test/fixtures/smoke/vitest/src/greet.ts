export function greet(user: { name: string } | undefined): string {
  return user?.name ?? 'nobody'
}
